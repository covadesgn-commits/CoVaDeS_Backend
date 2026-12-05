const mongoose = require('mongoose');
const Order = require('../models/Order.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const Payment = require('../models/Payment.model');
const { createNotification } = require('../utils/notifications');
const { isSimulationEnabled } = require('../utils/payment');

const ORDER_ALLOWED_TRANSITIONS = {
  confirmed: ['processing', 'shipped', 'delivered', 'cancelled'],
  processing: ['shipped', 'delivered', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: []
};

function computeEffectiveUnitPrice(product) {
  const rawPrice = Number(product.price) || 0;
  if (product.isOnPromo) {
    const promoPrice = Number(product.promoPrice) || 0;
    const promoDiscount = Number(product.promoDiscount) || 0;
    if (promoPrice > 0) return promoPrice;
    if (promoDiscount > 0) return Math.max(0, Math.round(rawPrice * (1 - promoDiscount / 100)));
  }
  return rawPrice;
}

async function rollbackReservedStock(reservedItems) {
  for (const reserved of reservedItems) {
    try {
      await FactoryProduct.findByIdAndUpdate(reserved.productId, {
        $inc: {
          stock: reserved.quantity,
          'sales.totalSold': -reserved.quantity,
          'sales.totalRevenue': -reserved.subtotal
        },
        $set: { isAvailable: true }
      });
    } catch (rollbackErr) {
      console.error('❌ [order.service] Erreur rollback stock:', rollbackErr.message);
    }
  }
}

/**
 * Crée une commande Marketplace avec décrémentation atomique du stock et rollback en cas de rupture.
 */
exports.createOrder = async (buyerId, payload = {}) => {
  const { items, shippingAddress, paymentMethod = 'orange_money', paymentReference = '' } = payload;

  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('Le panier est vide');
    err.statusCode = 400;
    throw err;
  }

  if (!shippingAddress || !shippingAddress.address || !shippingAddress.commune || !shippingAddress.phone) {
    const err = new Error('Adresse de livraison complète (address, commune, phone) requise');
    err.statusCode = 400;
    throw err;
  }

  // En production hors mode simulation, refuser les paiements en ligne si aucune passerelle n'est configurée
  const isOnlineMethod = !['cash_on_delivery', 'cash'].includes(paymentMethod);
  const hasOnlinePsp = Boolean(
    (paymentMethod === 'orange_money' && process.env.ORANGE_MONEY_API_URL && process.env.ORANGE_MONEY_MERCHANT_KEY) ||
    ((paymentMethod === 'mtn_momo' || paymentMethod === 'momo') && process.env.MTN_MOMO_API_URL && process.env.MTN_MOMO_SUBSCRIPTION_KEY)
  );
  if (isOnlineMethod && !isSimulationEnabled() && !hasOnlinePsp) {
    const err = new Error('Passerelle de paiement mobile non configurée en production');
    err.statusCode = 503;
    throw err;
  }

  const orderItems = [];
  const reservedForRollback = [];
  const factoryIdsSet = new Set();
  let totalAmount = 0;

  try {
    for (const rawItem of items) {
      const productId = rawItem.productId || rawItem.product;
      const quantity = parseInt(rawItem.quantity, 10);

      if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
        const err = new Error('Identifiant produit invalide dans le panier');
        err.statusCode = 400;
        throw err;
      }
      if (!quantity || quantity < 1) {
        const err = new Error('Quantité article invalide');
        err.statusCode = 400;
        throw err;
      }

      // Lecture préalable pour calculer le prix effectif côté serveur
      const existingProduct = await FactoryProduct.findById(productId);
      if (!existingProduct || !existingProduct.isPublished || !existingProduct.isAvailable) {
        const err = new Error(`Produit indisponible (${existingProduct?.name || productId})`);
        err.statusCode = 400;
        throw err;
      }

      const unitPrice = computeEffectiveUnitPrice(existingProduct);
      const subtotal = unitPrice * quantity;

      // Décrémentation atomique conditionnelle (empêche stock négatif en concurrence)
      const updatedProduct = await FactoryProduct.findOneAndUpdate(
        {
          _id: productId,
          isPublished: true,
          isAvailable: true,
          stock: { $gte: quantity }
        },
        {
          $inc: {
            stock: -quantity,
            'sales.totalSold': quantity,
            'sales.totalRevenue': subtotal
          }
        },
        { new: true }
      );

      if (!updatedProduct) {
        const err = new Error(`Stock insuffisant pour "${existingProduct.name}"`);
        err.statusCode = 400;
        throw err;
      }

      if (updatedProduct.stock <= 0 && updatedProduct.isAvailable) {
        updatedProduct.isAvailable = false;
        if (typeof updatedProduct.save === 'function') {
          await updatedProduct.save();
        }
      }

      reservedForRollback.push({ productId, quantity, subtotal });
      const factoryIdStr = updatedProduct.factory.toString();
      factoryIdsSet.add(factoryIdStr);

      orderItems.push({
        product: updatedProduct._id,
        factory: updatedProduct.factory,
        name: updatedProduct.name,
        quantity,
        price: unitPrice,
        subtotal,
        image: Array.isArray(updatedProduct.images) && updatedProduct.images.length > 0
          ? updatedProduct.images[0]
          : null
      });

      totalAmount += subtotal;
    }

    const generatedRef = paymentReference || `${paymentMethod === 'cash_on_delivery' ? 'COD' : 'ORD'}-${Date.now()}`;

    const order = await Order.create({
      buyer: buyerId,
      factories: Array.from(factoryIdsSet),
      items: orderItems,
      shippingAddress: {
        address: String(shippingAddress.address).trim(),
        city: String(shippingAddress.city || 'Conakry').trim(),
        commune: String(shippingAddress.commune).trim(),
        phone: String(shippingAddress.phone).trim()
      },
      paymentMethod,
      paymentReference: generatedRef,
      totalAmount,
      currency: 'GNF',
      orderStatus: 'confirmed'
    });

    // Tracer le paiement dans Payment
    if (typeof Payment.create === 'function') {
      const paymentType = paymentMethod === 'cash_on_delivery' ? 'cash'
        : (paymentMethod === 'momo' ? 'mtn_momo' : paymentMethod);
      const paymentStatus = isOnlineMethod ? 'completed' : 'pending';
      const paymentRecord = await Payment.create({
        user: buyerId,
        type: paymentType,
        amount: totalAmount,
        currency: 'GNF',
        status: paymentStatus,
        purpose: 'product_purchase',
        relatedEntity: { type: 'order', id: order._id },
        providerTransactionId: generatedRef,
        phoneNumber: shippingAddress.phone,
        transactionDate: new Date(),
        completedDate: paymentStatus === 'completed' ? new Date() : undefined,
        metadata: { simulated: isOnlineMethod && isSimulationEnabled() }
      });

      if (paymentRecord && typeof order.save === 'function') {
        order.payment = paymentRecord._id;
        await order.save();
      }
    }

    // Notifications acheteur & usines concernées
    await createNotification(
      buyerId,
      'product_order',
      'Commande confirmée',
      `Votre commande #${order._id.toString().slice(-6)} (${totalAmount} GNF) a été enregistrée.`,
      { type: 'order', id: order._id },
      'medium',
      '/citoyen/commandes'
    );

    for (const fId of factoryIdsSet) {
      await createNotification(
        fId,
        'product_order',
        'Nouvelle commande Marketplace reçue',
        `Un client a commandé vos produits recyclés pour un total de ${totalAmount} GNF.`,
        { type: 'order', id: order._id },
        'high',
        '/usine/commandes'
      );
    }

    return order;
  } catch (err) {
    if (reservedForRollback.length > 0) {
      await rollbackReservedStock(reservedForRollback);
    }
    throw err;
  }
};

/**
 * Liste les commandes du citoyen connecté
 */
exports.getMyOrders = async (buyerId) => {
  return await Order.find({ buyer: buyerId })
    .populate('factories', 'name phone factoryInfo')
    .sort({ createdAt: -1 });
};

/**
 * Liste les commandes reçues par une usine
 */
exports.getFactoryOrders = async (factoryId) => {
  return await Order.find({
    $or: [
      { factories: factoryId },
      { 'items.factory': factoryId }
    ]
  })
    .populate('buyer', 'name phone location')
    .sort({ createdAt: -1 });
};

/**
 * Met à jour le statut d'une commande côté Usine avec machine à états et restauration du stock si annulée.
 */
exports.updateOrderStatus = async (orderId, factoryId, status) => {
  const order = await Order.findById(orderId);
  if (!order) {
    const err = new Error('Commande introuvable');
    err.statusCode = 404;
    throw err;
  }

  const isLinkedFactory = (order.factories || []).some(f => f.toString() === factoryId.toString()) ||
    (order.items || []).some(it => it.factory && it.factory.toString() === factoryId.toString());

  if (!isLinkedFactory) {
    const err = new Error('Non autorisé à modifier cette commande');
    err.statusCode = 403;
    throw err;
  }

  const validStatuses = ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
  if (!validStatuses.includes(status)) {
    const err = new Error('Statut de commande invalide');
    err.statusCode = 400;
    throw err;
  }

  if (order.orderStatus === status) {
    return order;
  }

  const allowedNext = ORDER_ALLOWED_TRANSITIONS[order.orderStatus] || [];
  if (!allowedNext.includes(status)) {
    const err = new Error(`Transition de statut invalide : "${order.orderStatus}" -> "${status}"`);
    err.statusCode = 400;
    throw err;
  }

  order.orderStatus = status;
  if (status === 'processing') order.processingAt = new Date();
  if (status === 'shipped') order.shippedAt = new Date();
  if (status === 'delivered') order.deliveredAt = new Date();
  if (status === 'cancelled') {
    order.cancelledAt = new Date();
    await rollbackReservedStock(
      (order.items || []).map(it => ({
        productId: it.product,
        quantity: it.quantity,
        subtotal: it.subtotal
      }))
    );
  }

  await order.save();

  const statusLabels = {
    processing: 'en cours de préparation',
    shipped: 'en cours de livraison',
    delivered: 'livrée',
    cancelled: 'annulée'
  };

  await createNotification(
    order.buyer,
    'product_order',
    'Mise à jour de votre commande',
    `Votre commande #${order._id.toString().slice(-6)} est désormais ${statusLabels[status] || status}.`,
    { type: 'order', id: order._id },
    'high',
    '/citoyen/commandes'
  );

  return order;
};

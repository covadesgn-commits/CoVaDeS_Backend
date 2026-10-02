const Order = require('../models/Order.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const User = require('../models/User.model');
const { createNotification } = require('../utils/notifications');

exports.createOrder = async (buyerId, orderData) => {
  const { items, shippingAddress, paymentMethod, paymentReference } = orderData;

  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new Error('La commande doit contenir au moins un article');
  }

  const buyer = await User.findById(buyerId);
  if (!buyer) {
    throw new Error('Utilisateur acheteur introuvable');
  }

  let totalAmount = 0;
  const processedItems = [];
  const factoryMap = new Map(); // factoryId -> [productNames]

  for (const item of items) {
    const product = await FactoryProduct.findById(item.productId || item.product);
    if (!product) {
      throw new Error(`Produit introuvable (ID: ${item.productId || item.product})`);
    }

    const qty = parseInt(item.quantity) || 1;
    if (product.stock < qty) {
      throw new Error(`Stock insuffisant pour "${product.name}". Disponible : ${product.stock}, demandé : ${qty}`);
    }

    // Effective unit price
    const unitPrice = (product.isOnPromo && product.promoPrice > 0)
      ? product.promoPrice
      : ((product.isOnPromo && product.promoDiscount > 0)
          ? product.price * (1 - product.promoDiscount / 100)
          : product.price);

    const subtotal = Math.round(unitPrice * qty);
    totalAmount += subtotal;

    // Decrement stock
    product.stock -= qty;
    if (product.stock === 0) {
      product.isAvailable = false;
    }
    await product.save();

    const factoryIdStr = product.factory.toString();
    if (!factoryMap.has(factoryIdStr)) {
      factoryMap.set(factoryIdStr, []);
    }
    factoryMap.get(factoryIdStr).push(`${qty}x ${product.name}`);

    processedItems.push({
      product: product._id,
      factory: product.factory,
      name: product.name,
      price: unitPrice,
      quantity: qty,
      subtotal: subtotal,
      image: (product.images && product.images.length > 0) ? product.images[0] : ''
    });
  }

  const address = {
    address: shippingAddress?.address || buyer.location?.address || 'Adresse locale',
    city: shippingAddress?.city || buyer.location?.city || 'Conakry',
    commune: shippingAddress?.commune || buyer.location?.commune || 'Ratoma',
    phone: shippingAddress?.phone || buyer.phone || ''
  };

  const order = await Order.create({
    buyer: buyerId,
    items: processedItems,
    totalAmount,
    currency: 'GNF',
    shippingAddress: address,
    paymentStatus: 'successful', // Marked paid via Orange Money / Cash on delivery
    paymentMethod: paymentMethod || 'orange_money',
    paymentReference: paymentReference || `CMD-${Date.now()}`,
    orderStatus: 'confirmed'
  });

  // 1. Déclenchement de la notification réelle vers chaque Usine concernée
  for (const [factoryId, productList] of factoryMap.entries()) {
    try {
      const summary = productList.join(', ');
      await createNotification(
        factoryId,
        'new_order',
        'Nouvelle commande Marketplace !',
        `Le citoyen ${buyer.name} (${buyer.phone}) a commandé : ${summary}. Montant sous-total : ${totalAmount.toLocaleString('fr-FR')} GNF.`,
        { type: 'order', id: order._id },
        'high',
        '/usine/orders'
      );
    } catch (e) {
      console.error('Erreur notification usine:', e);
    }
  }

  // 2. Notification de confirmation à l'acheteur
  try {
    await createNotification(
      buyerId,
      'order_confirmed',
      'Commande confirmée !',
      `Votre commande de ${processedItems.length} article(s) d'un montant de ${totalAmount.toLocaleString('fr-FR')} GNF a bien été transmise aux unités de valorisation.`,
      { type: 'order', id: order._id },
      'normal',
      '/citoyen/commandes'
    );
  } catch (e) {
    console.error('Erreur notification citoyen:', e);
  }

  return order;
};

exports.getBuyerOrders = async (buyerId) => {
  return await Order.find({ buyer: buyerId })
    .populate('items.product', 'name images category')
    .sort({ createdAt: -1 });
};

exports.getFactoryOrders = async (factoryId) => {
  return await Order.find({ 'items.factory': factoryId })
    .populate('buyer', 'name phone email location')
    .populate('items.product', 'name images category')
    .sort({ createdAt: -1 });
};

exports.getOrderById = async (orderId, userId) => {
  const order = await Order.findById(orderId)
    .populate('buyer', 'name phone email location')
    .populate('items.product', 'name images category')
    .populate('items.factory', 'name phone factoryInfo');

  if (!order) {
    throw new Error('Commande introuvable');
  }

  return order;
};

exports.updateOrderStatus = async (orderId, factoryId, newStatus) => {
  const order = await Order.findById(orderId).populate('buyer', 'name phone email');
  if (!order) {
    throw new Error('Commande introuvable');
  }

  const hasItem = order.items.some(it => it.factory && it.factory.toString() === factoryId.toString());
  if (!hasItem) {
    throw new Error('Non autorisé pour cette commande');
  }

  order.orderStatus = newStatus;
  await order.save();

  try {
    const statusLabel = (newStatus === 'delivered' || newStatus === 'livrée')
      ? 'Livrée' 
      : ((newStatus === 'processing' || newStatus === 'validée') ? 'En cours de préparation' : newStatus);
    await createNotification(
      order.buyer._id,
      'order_status_update',
      'Statut de commande mis à jour',
      `Votre commande #${order._id.toString().slice(-6)} est désormais : ${statusLabel}.`,
      { type: 'order', id: order._id },
      'normal',
      '/citoyen/commandes'
    );
  } catch (e) {
    console.error('Erreur notification mise à jour commande:', e);
  }

  return order;
};

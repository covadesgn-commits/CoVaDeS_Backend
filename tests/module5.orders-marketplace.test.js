const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

function requestApp(app, method, path, { body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      const payload = body ? JSON.stringify(body) : null;
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method,
          headers: {
            'Content-Type': 'application/json',
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
            ...headers
          }
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => { data += chunk; });
          res.on('end', () => {
            server.close();
            try {
              resolve({ status: res.statusCode, body: JSON.parse(data) });
            } catch (_) {
              resolve({ status: res.statusCode, body: data });
            }
          });
        }
      );
      req.on('error', (err) => {
        server.close();
        reject(err);
      });
      if (payload) req.write(payload);
      req.end();
    });
  });
}

describe('Module 5 — Marketplace & Commandes', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV, JWT_SECRET: 'test_secret' };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  describe('POST /api/orders', () => {
    test('creates order with server-side promo pricing, decrements stock, creates Payment GNF, and notifies', async () => {
      const User = require('../models/User.model');
      const FactoryProduct = require('../models/FactoryProduct.model');
      const Order = require('../models/Order.model');
      const Payment = require('../models/Payment.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const orderRoutes = require('../routes/order.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const buyerId = new mongoose.Types.ObjectId();
      const factoryId = new mongoose.Types.ObjectId();
      const productId = new mongoose.Types.ObjectId();
      const orderId = new mongoose.Types.ObjectId();
      const payId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: buyerId.toString(), role: 'citizen' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: buyerId, role: 'citizen', isActive: true })
      });

      const productDoc = {
        _id: productId,
        factory: factoryId,
        name: 'Pavé Plastique',
        price: 50000,
        isOnPromo: true,
        promoDiscount: 20,
        promoPrice: 40000,
        stock: 10,
        images: ['https://img/pave.jpg'],
        isPublished: true,
        isAvailable: true
      };

      jest.spyOn(FactoryProduct, 'findById').mockResolvedValue(productDoc);
      jest.spyOn(FactoryProduct, 'findOneAndUpdate').mockResolvedValue({
        ...productDoc,
        stock: 8,
        save: jest.fn()
      });

      const mockOrder = {
        _id: orderId,
        buyer: buyerId,
        factories: [factoryId],
        totalAmount: 80000,
        currency: 'GNF',
        orderStatus: 'confirmed',
        save: jest.fn().mockResolvedValue(true)
      };
      const orderCreateSpy = jest.spyOn(Order, 'create').mockResolvedValue(mockOrder);
      const paymentCreateSpy = jest.spyOn(Payment, 'create').mockResolvedValue({ _id: payId });
      const notifSpy = jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const app = express();
      app.use(express.json());
      app.use('/api/orders', orderRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'POST', '/api/orders', {
        headers: { Authorization: `Bearer ${token}` },
        body: {
          items: [{ productId: productId.toString(), quantity: 2 }],
          shippingAddress: { address: 'Kipé', commune: 'Ratoma', phone: '622112233' },
          paymentMethod: 'orange_money'
        }
      });

      expect(res.status).toBe(201);
      expect(orderCreateSpy).toHaveBeenCalledWith(expect.objectContaining({
        totalAmount: 80000,
        currency: 'GNF',
        orderStatus: 'confirmed'
      }));
      expect(paymentCreateSpy).toHaveBeenCalledWith(expect.objectContaining({
        amount: 80000,
        currency: 'GNF',
        purpose: 'product_purchase'
      }));
      expect(notifSpy).toHaveBeenCalledTimes(2);
    });

    test('rolls back first item stock if second item has insufficient stock', async () => {
      const FactoryProduct = require('../models/FactoryProduct.model');
      const orderService = require('../services/order.service');

      const buyerId = new mongoose.Types.ObjectId();
      const factoryId = new mongoose.Types.ObjectId();
      const p1Id = new mongoose.Types.ObjectId();
      const p2Id = new mongoose.Types.ObjectId();

      jest.spyOn(FactoryProduct, 'findById')
        .mockResolvedValueOnce({
          _id: p1Id,
          factory: factoryId,
          name: 'Produit 1',
          price: 10000,
          stock: 5,
          isPublished: true,
          isAvailable: true
        })
        .mockResolvedValueOnce({
          _id: p2Id,
          factory: factoryId,
          name: 'Produit 2',
          price: 20000,
          stock: 1,
          isPublished: true,
          isAvailable: true
        });

      const updateSpy = jest.spyOn(FactoryProduct, 'findOneAndUpdate')
        .mockResolvedValueOnce({
          _id: p1Id,
          factory: factoryId,
          name: 'Produit 1',
          stock: 3,
          images: [],
          isAvailable: true,
          save: jest.fn()
        })
        .mockResolvedValueOnce(null); // p2 out of stock

      const rollbackSpy = jest.spyOn(FactoryProduct, 'findByIdAndUpdate').mockResolvedValue({});

      await expect(
        orderService.createOrder(buyerId, {
          items: [
            { productId: p1Id.toString(), quantity: 2 },
            { productId: p2Id.toString(), quantity: 3 }
          ],
          shippingAddress: { address: 'Kaloum', commune: 'Kaloum', phone: '622000000' }
        })
      ).rejects.toThrow('Stock insuffisant');

      expect(updateSpy).toHaveBeenCalledTimes(2);
      expect(rollbackSpy).toHaveBeenCalledWith(p1Id.toString(), expect.objectContaining({
        $inc: expect.objectContaining({ stock: 2 })
      }));
    });
  });

  describe('Factory Orders Routes (/api/factory/orders)', () => {
    test('updates order status confirmed -> processing -> cancelled (restoring stock) and blocks invalid transitions', async () => {
      const User = require('../models/User.model');
      const Order = require('../models/Order.model');
      const FactoryProduct = require('../models/FactoryProduct.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const factoryRoutes = require('../routes/factory.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const factoryId = new mongoose.Types.ObjectId();
      const buyerId = new mongoose.Types.ObjectId();
      const orderId = new mongoose.Types.ObjectId();
      const prodId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: factoryId.toString(), role: 'factory' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValue({
        select: () => Promise.resolve({ _id: factoryId, id: factoryId.toString(), role: 'factory', isActive: true })
      });

      const orderDoc = {
        _id: orderId,
        buyer: buyerId,
        factories: [factoryId],
        items: [{ product: prodId, factory: factoryId, quantity: 2, subtotal: 40000 }],
        orderStatus: 'confirmed',
        save: jest.fn().mockResolvedValue(true)
      };

      jest.spyOn(Order, 'findById').mockResolvedValue(orderDoc);
      const restoreSpy = jest.spyOn(FactoryProduct, 'findByIdAndUpdate').mockResolvedValue({});
      jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const app = express();
      app.use(express.json());
      app.use('/api/factory', factoryRoutes);
      app.use(errorHandler);

      // confirmed -> processing
      const resProc = await requestApp(app, 'PUT', `/api/factory/orders/${orderId}/status`, {
        headers: { Authorization: `Bearer ${token}` },
        body: { status: 'processing' }
      });
      expect(resProc.status).toBe(200);
      expect(orderDoc.orderStatus).toBe('processing');

      // processing -> cancelled (restores stock)
      const resCancel = await requestApp(app, 'PUT', `/api/factory/orders/${orderId}/status`, {
        headers: { Authorization: `Bearer ${token}` },
        body: { status: 'cancelled' }
      });
      expect(resCancel.status).toBe(200);
      expect(orderDoc.orderStatus).toBe('cancelled');
      expect(restoreSpy).toHaveBeenCalledWith(prodId, expect.objectContaining({
        $inc: expect.objectContaining({ stock: 2 })
      }));

      // cancelled -> delivered (invalid transition -> 400)
      const resBad = await requestApp(app, 'PUT', `/api/factory/orders/${orderId}/status`, {
        headers: { Authorization: `Bearer ${token}` },
        body: { status: 'delivered' }
      });
      expect(resBad.status).toBe(400);
    });
  });
});

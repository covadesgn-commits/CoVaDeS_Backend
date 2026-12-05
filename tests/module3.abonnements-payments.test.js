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

describe('Module 3 — Abonnements, Prestations & Paiements', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV, JWT_SECRET: 'test_secret' };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  describe('Models & Currency GNF', () => {
    test('Payment & Abonnement default to GNF and Payment has no fragile refPath', () => {
      const Payment = require('../models/Payment.model');
      const Abonnement = require('../models/Abonnement.model');

      expect(Payment.schema.path('relatedEntity.id').options.refPath).toBeUndefined();
      const p = new Payment({
        user: new mongoose.Types.ObjectId(),
        type: 'orange_money',
        amount: 30000,
        purpose: 'subscription'
      });
      expect(p.currency).toBe('GNF');

      const a = new Abonnement({
        citizen: new mongoose.Types.ObjectId(),
        pme: new mongoose.Types.ObjectId()
      });
      expect(a.currency).toBe('GNF');
    });
  });

  describe('Payment Service & Security', () => {
    test('verifyPayment rejects non-owner with 403 and fails in production without PSP config', async () => {
      const Payment = require('../models/Payment.model');
      const paymentService = require('../utils/payment');

      const ownerId = new mongoose.Types.ObjectId();
      const attackerId = new mongoose.Types.ObjectId();
      const paymentId = new mongoose.Types.ObjectId();

      jest.spyOn(Payment, 'findById').mockResolvedValue({
        _id: paymentId,
        user: ownerId,
        type: 'orange_money',
        status: 'pending',
        save: jest.fn()
      });

      await expect(
        paymentService.verifyPayment(paymentId, null, attackerId)
      ).rejects.toThrow('Non autorisé');

      // In production without PAYMENT_MODE=simulation and without PSP env vars, do not auto-complete
      process.env.NODE_ENV = 'production';
      delete process.env.PAYMENT_MODE;
      delete process.env.ORANGE_MONEY_API_URL;
      delete process.env.ORANGE_MONEY_MERCHANT_KEY;

      await expect(
        paymentService.verifyPayment(paymentId, null, ownerId)
      ).rejects.toThrow('fournisseur non configuré');
    });

    test('verifyPayment succeeds in simulation mode for owner', async () => {
      process.env.NODE_ENV = 'production';
      process.env.PAYMENT_MODE = 'simulation';

      const Payment = require('../models/Payment.model');
      const paymentService = require('../utils/payment');

      const ownerId = new mongoose.Types.ObjectId();
      const paymentId = new mongoose.Types.ObjectId();
      const mockPayment = {
        _id: paymentId,
        user: ownerId,
        type: 'orange_money',
        status: 'pending',
        save: jest.fn().mockResolvedValue(true)
      };

      jest.spyOn(Payment, 'findById').mockResolvedValue(mockPayment);

      const res = await paymentService.verifyPayment(paymentId, 'OM_123', ownerId);
      expect(res.success).toBe(true);
      expect(mockPayment.status).toBe('completed');
      expect(mockPayment.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('Abonnement Routes & Linked Payment', () => {
    test('non-citizen role is forbidden from citizen abonnement routes (403)', async () => {
      const User = require('../models/User.model');
      const abonnementRoutes = require('../routes/abonnement.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const pmeId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: pmeId.toString(), role: 'pme' }, 'test_secret');
      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: pmeId, role: 'pme', isActive: true })
      });

      const app = express();
      app.use(express.json());
      app.use('/api/abonnements', abonnementRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'POST', '/api/abonnements/pay', {
        headers: { Authorization: `Bearer ${token}` },
        body: { pmeId: new mongoose.Types.ObjectId().toString() }
      });
      expect(res.status).toBe(403);
    });

    test('processPayment expires overdue subs, creates linked Payment in GNF, and notifies both parties', async () => {
      const User = require('../models/User.model');
      const Abonnement = require('../models/Abonnement.model');
      const Payment = require('../models/Payment.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const abonnementService = require('../services/abonnement.service');

      const citizenId = new mongoose.Types.ObjectId();
      const pmeId = new mongoose.Types.ObjectId();
      const abId = new mongoose.Types.ObjectId();
      const payId = new mongoose.Types.ObjectId();

      const expireSpy = jest.spyOn(Abonnement, 'updateMany').mockResolvedValue({ modifiedCount: 1 });
      jest.spyOn(User, 'findById')
        .mockResolvedValueOnce({ _id: citizenId, name: 'Mariam', phone: '622000001', location: { commune: 'Ratoma' } })
        .mockResolvedValueOnce({ _id: pmeId, name: 'PME Propre', phone: '622000002', role: 'pme', isActive: true });

      jest.spyOn(Abonnement, 'findOne').mockResolvedValue(null);

      const mockSubDoc = {
        _id: abId,
        amount: 30000,
        currency: 'GNF',
        status: 'active',
        startDate: new Date(),
        endDate: new Date(Date.now() + 86400000),
        save: jest.fn().mockResolvedValue(true)
      };
      jest.spyOn(Abonnement, 'create').mockResolvedValue(mockSubDoc);

      const paymentCreateSpy = jest.spyOn(Payment, 'create').mockResolvedValue({
        _id: payId,
        amount: 30000,
        currency: 'GNF',
        status: 'completed'
      });

      const notifSpy = jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const result = await abonnementService.processPayment(citizenId, {
        pmeId,
        amount: 30000,
        paymentMethod: 'orange_money'
      });

      expect(expireSpy).toHaveBeenCalledTimes(1);
      expect(paymentCreateSpy).toHaveBeenCalledWith(expect.objectContaining({
        amount: 30000,
        currency: 'GNF',
        purpose: 'subscription',
        status: 'completed'
      }));
      expect(mockSubDoc.payment).toBe(payId);
      expect(result.paiementId).toBe(payId);
      expect(result.devise).toBe('GNF');
      expect(notifSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('PME Stats Balance & Expiration', () => {
    test('pmeService.getStats expires overdue subs and sets totalBalance = totalRevenue', async () => {
      const Abonnement = require('../models/Abonnement.model');
      const CitizenReport = require('../models/CitizenReport.model');
      const pmeService = require('../services/pme.service');

      const pmeId = new mongoose.Types.ObjectId();
      const expireSpy = jest.spyOn(Abonnement, 'updateMany').mockResolvedValue({ modifiedCount: 1 });
      jest.spyOn(Abonnement, 'find')
        .mockResolvedValueOnce([{ amount: 30000 }]) // activeAbonnements
        .mockResolvedValueOnce([{ amount: 30000 }, { amount: 30000, createdAt: new Date() }]); // allAbonnements
      jest.spyOn(Abonnement, 'countDocuments')
        .mockResolvedValueOnce(1) // newSubscribersThisMonth
        .mockResolvedValueOnce(1); // expiredSubscriptions
      jest.spyOn(CitizenReport, 'countDocuments').mockResolvedValue(4);

      const stats = await pmeService.getStats(pmeId);
      expect(expireSpy).toHaveBeenCalledTimes(1);
      expect(stats.activeClients).toBe(1);
      expect(stats.expiredSubscriptions).toBe(1);
      expect(stats.monthlyRevenue).toBe(30000);
      expect(stats.totalRevenue).toBe(60000);
      expect(stats.totalBalance).toBe(60000);
      expect(stats.totalCollections).toBe(4);
    });
  });
});

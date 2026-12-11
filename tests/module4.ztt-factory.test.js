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

describe('Module 4 — Chaîne ZTT & Usine', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV, JWT_SECRET: 'test_secret' };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  describe('ZTT Workflow & Flutter Contracts', () => {
    test('completeSorting saves report.status = disponible_matière and populates materialsAvailable', async () => {
      const ZTTEntry = require('../models/ZTTEntry.model');
      const CitizenReport = require('../models/CitizenReport.model');
      const MaterialAvailable = require('../models/MaterialAvailable.model');
      const User = require('../models/User.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const zttService = require('../services/ztt.service');

      const zttId = new mongoose.Types.ObjectId();
      const entryId = new mongoose.Types.ObjectId();
      const reportId = new mongoose.Types.ObjectId();
      const matId = new mongoose.Types.ObjectId();
      const factoryId = new mongoose.Types.ObjectId();

      const mockEntry = {
        _id: entryId,
        ztt: zttId,
        report: reportId,
        save: jest.fn().mockResolvedValue(true)
      };
      const mockReport = {
        _id: reportId,
        status: 'livrée_ztt',
        location: { type: 'Point', coordinates: [-13.67, 9.53] },
        save: jest.fn().mockResolvedValue(true)
      };

      jest.spyOn(ZTTEntry, 'findById').mockResolvedValue(mockEntry);
      jest.spyOn(CitizenReport, 'findById').mockResolvedValue(mockReport);
      jest.spyOn(MaterialAvailable, 'create').mockResolvedValue({ _id: matId, material: 'plastique', quantity: 25 });
      jest.spyOn(User, 'find').mockResolvedValue([{ _id: factoryId }]);
      jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const result = await zttService.completeSorting(entryId, zttId, [
        { material: 'plastique', quantity: 25, unit: 'kg', quality: 'bonne' }
      ]);

      expect(mockEntry.sortingCompleted).toBe(true);
      expect(mockEntry.materialsAvailable).toEqual([matId]);
      expect(mockEntry.save).toHaveBeenCalledTimes(1);
      expect(mockReport.status).toBe('disponible_matière');
      expect(mockReport.save).toHaveBeenCalledTimes(1);
      expect(result.materials).toHaveLength(1);
    });

    test('POST /api/ztt/sort normalizes Flutter waste labels and notifies target factory', async () => {
      const User = require('../models/User.model');
      const ZTTEntry = require('../models/ZTTEntry.model');
      const MaterialAvailable = require('../models/MaterialAvailable.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const zttRoutes = require('../routes/ztt.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const zttId = new mongoose.Types.ObjectId();
      const factoryId = new mongoose.Types.ObjectId();
      const entryId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: zttId.toString(), role: 'ztt' }, 'test_secret');

      jest.spyOn(User, 'findById')
        .mockReturnValueOnce({ select: () => Promise.resolve({ _id: zttId, role: 'ztt', isActive: true }) }) // protect()
        .mockReturnValueOnce({ select: () => Promise.resolve({ _id: zttId, location: { commune: 'Ratoma' } }) });

      jest.spyOn(User, 'findOne').mockResolvedValue({ _id: factoryId, role: 'factory', isActive: true });

      const mockEntry = { _id: entryId, save: jest.fn().mockResolvedValue(true) };
      const entryCreateSpy = jest.spyOn(ZTTEntry, 'create').mockResolvedValue(mockEntry);
      const matCreateSpy = jest.spyOn(MaterialAvailable, 'create').mockImplementation(async (doc) => ({
        _id: new mongoose.Types.ObjectId(),
        ...doc
      }));
      const notifSpy = jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const app = express();
      app.use(express.json());
      app.use('/api/ztt', zttRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'POST', '/api/ztt/sort', {
        headers: { Authorization: `Bearer ${token}` },
        body: {
          factoryId: factoryId.toString(),
          locationName: 'Ratoma',
          selections: [
            { type: 'Plastique', weight: 15.5 },
            { type: 'Fer / Métal', weight: 4.5 }
          ]
        }
      });

      expect(res.status).toBe(201);
      expect(entryCreateSpy).toHaveBeenCalledWith(expect.objectContaining({
        receivedWeight: 20,
        targetFactory: factoryId
      }));
      expect(matCreateSpy).toHaveBeenNthCalledWith(1, expect.objectContaining({ material: 'plastique', quantity: 15.5 }));
      expect(matCreateSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({ material: 'métal', quantity: 4.5 }));
      expect(notifSpy).toHaveBeenCalledTimes(1);
    });

    test('GET /api/ztt/factories returns active factories list', async () => {
      const User = require('../models/User.model');
      const zttRoutes = require('../routes/ztt.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const zttId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: zttId.toString(), role: 'ztt' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: zttId, role: 'ztt', isActive: true })
      });
      jest.spyOn(User, 'find').mockReturnValueOnce({
        select: () => ({
          sort: () => Promise.resolve([{ _id: new mongoose.Types.ObjectId(), name: 'Usine Plastique', role: 'factory' }])
        })
      });

      const app = express();
      app.use(express.json());
      app.use('/api/ztt', zttRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'GET', '/api/ztt/factories', {
        headers: { Authorization: `Bearer ${token}` }
      });

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(1);
      expect(res.body.data[0].name).toBe('Usine Plastique');
    });
  });

  describe('Factory Material Recovery & Product Publishing', () => {
    test('markRecovered guards unreserved material cleanly with 400 error', async () => {
      const MaterialAvailable = require('../models/MaterialAvailable.model');
      const factoryService = require('../services/factory.service');

      const matId = new mongoose.Types.ObjectId();
      const factoryId = new mongoose.Types.ObjectId();

      jest.spyOn(MaterialAvailable, 'findById').mockResolvedValue({
        _id: matId,
        status: 'disponible',
        reservedBy: { factory: null }
      });

      await expect(
        factoryService.markRecovered(matId, factoryId)
      ).rejects.toThrow('d\'abord être réservée');
    });

    test('getReservedMaterials returns only lots reserved by this factory', async () => {
      const MaterialAvailable = require('../models/MaterialAvailable.model');
      const factoryService = require('../services/factory.service');

      const factoryId = new mongoose.Types.ObjectId();
      const reservedMat = { _id: new mongoose.Types.ObjectId(), status: 'réservé', reservedBy: { factory: factoryId } };

      const sortMock = jest.fn().mockResolvedValue([reservedMat]);
      const chainable = { sort: sortMock };
      const populateMock = jest.fn().mockReturnValue(chainable);
      chainable.populate = populateMock;
      const findSpy = jest.spyOn(MaterialAvailable, 'find').mockReturnValue(chainable);

      const result = await factoryService.getReservedMaterials(factoryId);

      expect(findSpy).toHaveBeenCalledWith({ status: 'réservé', 'reservedBy.factory': factoryId });
      expect(result).toEqual([reservedMat]);
    });

    test('POST /api/factory/products supports GNF, briques/meubles, and computes promoPrice', async () => {
      const User = require('../models/User.model');
      const FactoryProduct = require('../models/FactoryProduct.model');
      const factoryRoutes = require('../routes/factory.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const factoryId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: factoryId.toString(), role: 'factory' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: factoryId, role: 'factory', isActive: true })
      });

      const createSpy = jest.spyOn(FactoryProduct, 'create').mockImplementation(async (doc) => ({
        _id: new mongoose.Types.ObjectId(),
        ...doc
      }));

      const app = express();
      app.use(express.json());
      app.use('/api/factory', factoryRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'POST', '/api/factory/products', {
        headers: { Authorization: `Bearer ${token}` },
        body: {
          name: 'Pavés écologiques',
          description: 'Pavés haute résistance',
          price: 50000,
          stock: 120,
          category: 'briques',
          currency: 'GNF',
          isOnPromo: true,
          promoDiscount: 20
        }
      });

      expect(res.status).toBe(201);
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
        currency: 'GNF',
        category: 'briques',
        isOnPromo: true,
        promoDiscount: 20,
        promoPrice: 40000
      }));
    });
  });
});

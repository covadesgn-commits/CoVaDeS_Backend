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

describe('Module 6 — Mairie & Supervision Territoriale', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV, JWT_SECRET: 'test_secret' };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  describe('PME / ZTT Validation compatibility (Web isValidated & Mobile approved)', () => {
    test('PUT /api/mairie/pmes/:id/validate approves PME when Web sends { isValidated: true }', async () => {
      const User = require('../models/User.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const mairieRoutes = require('../routes/mairie.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const mairieId = new mongoose.Types.ObjectId();
      const pmeId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: mairieId.toString(), role: 'mairie' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({
          _id: mairieId,
          id: mairieId.toString(),
          role: 'mairie',
          isActive: true,
          mairieInfo: { commune: 'Kaloum' }
        })
      });

      const pmeDoc = {
        _id: pmeId,
        role: 'pme',
        isActive: false,
        validationStatus: 'pending',
        location: { commune: 'Kaloum' },
        pmeInfo: { validationStatus: 'pending' },
        save: jest.fn().mockResolvedValue(true)
      };

      jest.spyOn(User, 'findOne').mockResolvedValueOnce(pmeDoc);
      jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const app = express();
      app.use(express.json());
      app.use('/api/mairie', mairieRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'PUT', `/api/mairie/pmes/${pmeId}/validate`, {
        headers: { Authorization: `Bearer ${token}` },
        body: { isValidated: true, validationNotes: 'Agréé par la Mairie' }
      });

      expect(res.status).toBe(200);
      expect(pmeDoc.validationStatus).toBe('approved');
      expect(pmeDoc.isActive).toBe(true);
      expect(pmeDoc.pmeInfo.validationStatus).toBe('approved');
    });

    test('PUT /api/mairie/ztts/:id/validate rejects empty body with 400 and enforces commune scope (403)', async () => {
      const User = require('../models/User.model');
      const mairieRoutes = require('../routes/mairie.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const mairieId = new mongoose.Types.ObjectId();
      const zttId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: mairieId.toString(), role: 'mairie' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValue({
        select: () => Promise.resolve({
          _id: mairieId,
          id: mairieId.toString(),
          role: 'mairie',
          isActive: true,
          mairieInfo: { commune: 'Kaloum' }
        })
      });

      jest.spyOn(User, 'findOne').mockResolvedValue({
        _id: zttId,
        role: 'ztt',
        location: { commune: 'Ratoma' }
      });

      const app = express();
      app.use(express.json());
      app.use('/api/mairie', mairieRoutes);
      app.use(errorHandler);

      const res400 = await requestApp(app, 'PUT', `/api/mairie/ztts/${zttId}/validate`, {
        headers: { Authorization: `Bearer ${token}` },
        body: {}
      });
      expect(res400.status).toBe(400);

      const res403 = await requestApp(app, 'PUT', `/api/mairie/ztts/${zttId}/validate`, {
        headers: { Authorization: `Bearer ${token}` },
        body: { approved: true }
      });
      expect(res403.status).toBe(403);
    });
  });

  describe('Map Markers & Zone Assignment Scoping', () => {
    test('GET /api/mairie/map-markers returns normalized markers for Flutter', async () => {
      const User = require('../models/User.model');
      const CitizenReport = require('../models/CitizenReport.model');
      const Zone = require('../models/Zone.model');
      const mairieRoutes = require('../routes/mairie.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const mairieId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: mairieId.toString(), role: 'mairie' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({
          _id: mairieId,
          role: 'mairie',
          isActive: true,
          mairieInfo: { commune: 'Dixinn' }
        })
      });

      jest.spyOn(CitizenReport, 'find').mockReturnValueOnce({
        populate: () => ({
          populate: () => ({
            select: () => Promise.resolve([{
              _id: new mongoose.Types.ObjectId(),
              category: 'plastique',
              priority: 'haute',
              status: 'reçu',
              location: { address: 'Belle-Vue', coordinates: [-13.68, 9.54] }
            }])
          })
        })
      });

      jest.spyOn(Zone, 'find').mockReturnValueOnce({
        populate: () => Promise.resolve([])
      });

      jest.spyOn(User, 'find')
        .mockReturnValueOnce({
          select: () => Promise.resolve([{
            _id: new mongoose.Types.ObjectId(),
            name: 'PME Dixinn',
            isActive: true,
            pmeInfo: { businessName: 'PME Dixinn SARL' },
            location: { address: 'Dixinn', coordinates: [-13.681, 9.541] }
          }])
        })
        .mockReturnValueOnce({
          select: () => Promise.resolve([{
            _id: new mongoose.Types.ObjectId(),
            name: 'ZTT Dixinn',
            isActive: true,
            zttInfo: { centerName: 'Centre Tri Dixinn' },
            location: { address: 'Camayenne', coordinates: [-13.682, 9.542] }
          }])
        });

      const app = express();
      app.use(express.json());
      app.use('/api/mairie', mairieRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'GET', '/api/mairie/map-markers', {
        headers: { Authorization: `Bearer ${token}` }
      });

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(3);
      expect(res.body.data.map(m => m.marker_type)).toEqual(['report', 'pme', 'ztt']);
      expect(res.body.data[0].location_coordinates_lat).toBe(9.54);
      expect(res.body.data[1].pme_info.businessname).toBe('PME Dixinn SARL');
      expect(res.body.data[2].ztt_info.centername).toBe('Centre Tri Dixinn');
    });

    test('assignZoneToPme rejects unapproved PME and cross-commune zone', async () => {
      const User = require('../models/User.model');
      const Zone = require('../models/Zone.model');
      const mairieService = require('../services/mairie.service');

      const pmeId = new mongoose.Types.ObjectId();
      const zoneId = new mongoose.Types.ObjectId();
      const mairieUser = { role: 'mairie', mairieInfo: { commune: 'Kaloum' } };

      jest.spyOn(User, 'findOne').mockResolvedValueOnce({
        _id: pmeId,
        role: 'pme',
        isActive: false,
        validationStatus: 'pending'
      });

      await expect(
        mairieService.assignZoneToPme(pmeId, zoneId, mairieUser)
      ).rejects.toThrow('validée et active');

      jest.spyOn(User, 'findOne').mockResolvedValueOnce({
        _id: pmeId,
        role: 'pme',
        isActive: true,
        validationStatus: 'approved',
        location: { commune: 'Kaloum' }
      });
      jest.spyOn(Zone, 'findById').mockResolvedValueOnce({
        _id: zoneId,
        commune: 'Matoto'
      });

      await expect(
        mairieService.assignZoneToPme(pmeId, zoneId, mairieUser)
      ).rejects.toThrow('Matoto');
    });
  });
});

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
              resolve({ status: res.statusCode, body: JSON.parse(data), headers: res.headers });
            } catch (_) {
              resolve({ status: res.statusCode, body: data, headers: res.headers });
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

describe('Module 2 — Signalements, Collecte PME & Médias', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV, JWT_SECRET: 'test_secret' };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  describe('Validation & Media storage', () => {
    test('reportValidation normalizes electronique, metal, tres_grand and rejects invalid values', async () => {
      const { reportValidation, validate } = require('../utils/validation');
      const app = express();
      app.use(express.json());
      app.post('/test-report', reportValidation, validate, (req, res) => {
        res.status(200).json({ success: true, body: req.body });
      });

      const okRes = await requestApp(app, 'POST', '/test-report', {
        body: {
          category: 'electronique',
          size: 'tres_grand',
          priority: 'Haute',
          latitude: 9.537,
          longitude: -13.677,
          commune: 'Ratoma'
        }
      });
      expect(okRes.status).toBe(200);
      expect(okRes.body.body.category).toBe('électronique');
      expect(okRes.body.body.size).toBe('très_grand');
      expect(okRes.body.body.priority).toBe('haute');

      const badRes = await requestApp(app, 'POST', '/test-report', {
        body: { category: 'inconnue' }
      });
      expect(badRes.status).toBe(400);
    });

    test('createReport builds full /uploads URLs when Cloudinary is not configured', async () => {
      delete process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_API_KEY;
      delete process.env.CLOUDINARY_API_SECRET;

      const CitizenReport = require('../models/CitizenReport.model');
      const User = require('../models/User.model');
      const Zone = require('../models/Zone.model');
      const reportService = require('../services/report.service');

      const citizenId = new mongoose.Types.ObjectId();
      jest.spyOn(User, 'find').mockResolvedValue([]);
      jest.spyOn(Zone, 'findOne').mockResolvedValue(null);
      const createSpy = jest.spyOn(CitizenReport, 'create').mockImplementation(async (doc) => ({
        _id: new mongoose.Types.ObjectId(),
        ...doc
      }));

      const report = await reportService.createReport(
        {
          citizen: citizenId,
          category: 'plastique',
          location: { coordinates: [-13.67, 9.53], commune: 'Kaloum' },
          baseUrl: 'https://api.covades.gn'
        },
        [
          { fieldname: 'photos', mimetype: 'image/jpeg', filename: 'photos-123.jpg', path: '/tmp/photos-123.jpg' },
          { fieldname: 'audio', mimetype: 'audio/mp4', filename: 'audio-456.m4a', path: '/tmp/audio-456.m4a' }
        ]
      );

      expect(report.photos).toEqual(['https://api.covades.gn/uploads/photos-123.jpg']);
      expect(report.audioUrl).toBe('https://api.covades.gn/uploads/audio-456.m4a');
      expect(createSpy).toHaveBeenCalledTimes(1);
    });

    test('upload middleware rejects disallowed octet-stream extensions and accepts valid ones', () => {
      const upload = require('../middleware/upload.middleware');
      const filter = upload.fileFilter;

      const cbBad = jest.fn();
      filter({}, { mimetype: 'application/octet-stream', originalname: 'malware.exe' }, cbBad);
      expect(cbBad.mock.calls[0][0]).toBeInstanceOf(Error);
      expect(cbBad.mock.calls[0][1]).toBe(false);

      const cbGood = jest.fn();
      filter({}, { mimetype: 'application/octet-stream', originalname: 'note.m4a' }, cbGood);
      expect(cbGood).toHaveBeenCalledWith(null, true);
    });
  });

  describe('Report State Machine & Collector Assignment', () => {
    test('updateReportStatus enforces allowed transitions and notifies ZTT on livrée_ztt', async () => {
      const CitizenReport = require('../models/CitizenReport.model');
      const User = require('../models/User.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const reportService = require('../services/report.service');

      const pmeId = new mongoose.Types.ObjectId();
      const citizenId = new mongoose.Types.ObjectId();
      const zttId = new mongoose.Types.ObjectId();
      const reportId = new mongoose.Types.ObjectId();

      const mockReport = {
        _id: reportId,
        citizen: citizenId,
        assignedPME: pmeId,
        category: 'plastique',
        location: { commune: 'Dixinn', address: 'Belle-Vue' },
        status: 'collectée',
        save: jest.fn().mockResolvedValue(true)
      };

      jest.spyOn(CitizenReport, 'findById').mockResolvedValue(mockReport);
      const notifSpy = jest.spyOn(Notification, 'create').mockImplementation(async (doc) => ({
        _id: new mongoose.Types.ObjectId(),
        ...doc
      }));
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });
      jest.spyOn(User, 'find').mockReturnValue({
        select: () => Promise.resolve([{ _id: zttId }])
      });

      // Invalid backward transition collectée -> reçu
      await expect(
        reportService.updateReportStatus(reportId, pmeId, 'reçu')
      ).rejects.toThrow('Transition de statut invalide');

      // Valid transition collectée -> livrée_ztt
      const updated = await reportService.updateReportStatus(reportId, pmeId, 'livrée_ztt');
      expect(updated.status).toBe('livrée_ztt');
      expect(updated.deliveredToZTTDate).toBeInstanceOf(Date);
      // 1 notif citizen + 1 notif ZTT
      expect(notifSpy).toHaveBeenCalledTimes(2);
    });

    test('assignCollector rejects non-member collector and completed report', async () => {
      const CitizenReport = require('../models/CitizenReport.model');
      const User = require('../models/User.model');
      const reportService = require('../services/report.service');

      const pmeId = new mongoose.Types.ObjectId();
      const collectorId = new mongoose.Types.ObjectId();
      const otherCollectorId = new mongoose.Types.ObjectId();
      const reportId = new mongoose.Types.ObjectId();

      jest.spyOn(CitizenReport, 'findById').mockResolvedValue({
        _id: reportId,
        assignedPME: pmeId,
        status: 'collectée',
        save: jest.fn()
      });
      jest.spyOn(User, 'findById').mockResolvedValue({
        _id: pmeId,
        pmeInfo: { collectors: [collectorId] }
      });

      await expect(
        reportService.assignCollector(reportId, pmeId, otherCollectorId)
      ).rejects.toThrow('n\'appartient pas à cette PME');

      await expect(
        reportService.assignCollector(reportId, pmeId, collectorId)
      ).rejects.toThrow('Impossible d\'assigner un collecteur');
    });
  });

  describe('PME Collectors API (POST /api/pme/collectors)', () => {
    test('accepts { name, phone } from Web and creates a collector user', async () => {
      const User = require('../models/User.model');
      const pmeRoutes = require('../routes/pme.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const pmeId = new mongoose.Types.ObjectId();
      const collectorId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: pmeId.toString(), role: 'pme' }, 'test_secret');

      const pmeDoc = {
        _id: pmeId,
        role: 'pme',
        isActive: true,
        location: { commune: 'Kaloum' },
        pmeInfo: { collectors: [] },
        save: jest.fn().mockResolvedValue(true)
      };

      const createdCollector = {
        _id: collectorId,
        name: 'Mamadou Diallo',
        phone: '+224621000000',
        role: 'collector'
      };

      jest.spyOn(User, 'findById')
        .mockReturnValueOnce({ select: () => Promise.resolve(pmeDoc) }) // protect()
        .mockResolvedValueOnce(pmeDoc) // pmeService.addCollector
        .mockReturnValueOnce({ populate: () => Promise.resolve({ pmeInfo: { collectors: [createdCollector] } }) });

      jest.spyOn(User, 'findOne').mockResolvedValueOnce(null);
      const createSpy = jest.spyOn(User, 'create').mockResolvedValueOnce(createdCollector);

      const app = express();
      app.use(express.json());
      app.use('/api/pme', pmeRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'POST', '/api/pme/collectors', {
        headers: { Authorization: `Bearer ${token}` },
        body: { name: 'Mamadou Diallo', phone: '+224621000000' }
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Mamadou Diallo',
        role: 'collector'
      }));
    });

    test('rejects empty payload on POST /api/pme/collectors with 400', async () => {
      const User = require('../models/User.model');
      const pmeRoutes = require('../routes/pme.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const pmeId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: pmeId.toString(), role: 'pme' }, 'test_secret');
      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: pmeId, role: 'pme', isActive: true })
      });

      const app = express();
      app.use(express.json());
      app.use('/api/pme', pmeRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'POST', '/api/pme/collectors', {
        headers: { Authorization: `Bearer ${token}` },
        body: {}
      });
      expect(res.status).toBe(400);
    });
  });
});

const express = require('express');
const http = require('http');
const mongoose = require('mongoose');

// Helper to invoke an Express app on an ephemeral port without extra dependencies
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

describe('Module 1 — Auth, Security, Admin & Notifications', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  describe('JWT secret & Auth middleware', () => {
    test('User.generateToken throws in production if JWT_SECRET is missing', () => {
      delete process.env.JWT_SECRET;
      process.env.NODE_ENV = 'production';
      const User = require('../models/User.model');
      const user = new User({ name: 'Test', phone: '620000001', role: 'citizen' });
      expect(() => user.generateToken()).toThrow('JWT_SECRET must be defined in production');
    });

    test('auth.middleware.protect rejects in production when JWT_SECRET is missing', async () => {
      delete process.env.JWT_SECRET;
      process.env.NODE_ENV = 'production';
      const { protect } = require('../middleware/auth.middleware');

      const req = { headers: { authorization: 'Bearer fake.jwt.token' } };
      const res = {
        statusCode: null,
        payload: null,
        status(code) { this.statusCode = code; return this; },
        json(data) { this.payload = data; return this; }
      };
      const next = jest.fn();

      await protect(req, res, next);
      expect(res.statusCode).toBe(401);
      expect(next).not.toHaveBeenCalled();
    });

    test('auth.middleware.authorize guards missing req.user and normalizes usine->factory', () => {
      const { authorize } = require('../middleware/auth.middleware');
      const mw = authorize('factory');

      const res401 = { statusCode: null, status(c) { this.statusCode = c; return this; }, json() { return this; } };
      const next1 = jest.fn();
      mw({}, res401, next1);
      expect(res401.statusCode).toBe(401);
      expect(next1).not.toHaveBeenCalled();

      const resOk = { statusCode: null, status(c) { this.statusCode = c; return this; }, json() { return this; } };
      const next2 = jest.fn();
      mw({ user: { role: 'usine' } }, resOk, next2);
      expect(next2).toHaveBeenCalledTimes(1);

      const res403 = { statusCode: null, status(c) { this.statusCode = c; return this; }, json() { return this; } };
      const next3 = jest.fn();
      mw({ user: { role: 'citizen' } }, res403, next3);
      expect(res403.statusCode).toBe(403);
      expect(next3).not.toHaveBeenCalled();
    });
  });

  describe('Registration validation & authService', () => {
    test('POST /api/auth/register rejects role=admin via express-validator', async () => {
      const authRoutes = require('../routes/auth.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');
      const app = express();
      app.use(express.json());
      app.use('/api/auth', authRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'POST', '/api/auth/register', {
        body: {
          name: 'Rogue Admin',
          phone: '+224620000099',
          role: 'admin',
          password: 'password123'
        }
      });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    test('authService.register blocks admin directly, checks phone variants, and normalizes flat GPS', async () => {
      const User = require('../models/User.model');
      const authService = require('../services/auth.service');

      await expect(authService.register({
        name: 'Rogue Admin',
        phone: '620000099',
        role: 'admin',
        password: 'password123'
      })).rejects.toThrow('Rôle non autorisé');

      // Mock User.findOne & User.create
      const findOneSpy = jest.spyOn(User, 'findOne')
        .mockResolvedValueOnce(null) // phone check
        .mockResolvedValueOnce(null); // email check

      const createdUser = {
        _id: new mongoose.Types.ObjectId(),
        name: 'Usine Test',
        phone: '+224621112233',
        role: 'factory',
        validationStatus: 'approved',
        isActive: true,
        isPhoneVerified: true,
        generateToken: jest.fn().mockReturnValue('factory-token')
      };
      const createSpy = jest.spyOn(User, 'create').mockResolvedValueOnce(createdUser);

      const res = await authService.register({
        name: 'Usine Test',
        phone: '+224621112233',
        email: 'Usine@Test.GN ',
        role: 'usine',
        password: 'password123',
        location_coordinates_lat: 9.537,
        location_coordinates_lng: -13.677
      });

      expect(res.user.role).toBe('factory');
      // Sans OTP : token immédiat pour un compte actif, numéro vérifié.
      expect(res.token).toBe('factory-token');
      expect(res.pendingValidation).toBe(false);
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
        role: 'factory',
        email: 'usine@test.gn',
        isPhoneVerified: true,
        location: expect.objectContaining({
          type: 'Point',
          coordinates: [-13.677, 9.537]
        })
      }));
      expect(createSpy.mock.calls[0][0].otp).toBeUndefined();

      findOneSpy.mockRestore();
      createSpy.mockRestore();
    });

    test('authService.register does not issue JWT for PME pending mairie validation', async () => {
      const User = require('../models/User.model');
      const authService = require('../services/auth.service');

      const findOneSpy = jest.spyOn(User, 'findOne')
        .mockResolvedValueOnce(null) // phone check
        .mockResolvedValueOnce(null); // email check

      const pendingPme = {
        _id: new mongoose.Types.ObjectId(),
        name: 'PME Attente',
        phone: '622000111',
        role: 'pme',
        isActive: false,
        validationStatus: 'pending',
        isPhoneVerified: true,
        save: jest.fn().mockResolvedValue(true),
        generateToken: jest.fn().mockReturnValue('SHOULD_NOT_BE_CALLED')
      };
      const createSpy = jest.spyOn(User, 'create').mockResolvedValueOnce(pendingPme);
      // Routage mairie : aucune mairie, aucun admin à notifier.
      const findSpy = jest.spyOn(User, 'find').mockResolvedValue([]);

      const res = await authService.register({
        name: 'PME Attente',
        phone: '622000111',
        email: 'pme-attente@test.gn',
        role: 'pme',
        password: 'secret123',
        location: { commune: 'Labé Centre' }
      });

      expect(res.token).toBeNull();
      expect(res.pendingValidation).toBe(true);
      expect(res.message).toContain('en attente de validation par la Mairie');
      expect(pendingPme.generateToken).not.toHaveBeenCalled();
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
        role: 'pme',
        isActive: false,
        validationStatus: 'pending',
        isPhoneVerified: true
      }));

      findOneSpy.mockRestore();
      createSpy.mockRestore();
      findSpy.mockRestore();
    });

    test('authService.login accepts legacy unverified account and marks it verified', async () => {
      const User = require('../models/User.model');
      const authService = require('../services/auth.service');

      const legacyUser = {
        _id: new mongoose.Types.ObjectId(),
        name: 'Citoyen Legacy',
        phone: '622000222',
        role: 'citizen',
        isActive: true,
        validationStatus: 'approved',
        isPhoneVerified: false,
        password: 'hashed',
        comparePassword: jest.fn().mockResolvedValue(true),
        save: jest.fn().mockResolvedValue(true),
        generateToken: jest.fn().mockReturnValue('legacy-token')
      };
      const spy = jest.spyOn(User, 'findOne').mockReturnValueOnce({
        select: jest.fn().mockResolvedValue(legacyUser)
      });

      const res = await authService.login('622000222', 'secret123');

      expect(res.token).toBe('legacy-token');
      expect(res.user.isPhoneVerified).toBe(true);
      expect(legacyUser.isPhoneVerified).toBe(true);
      expect(legacyUser.save).toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  describe('Admin updateUser hardening', () => {
    test('adminService.updateUser whitelists fields, syncs validationStatus, and saves via document', async () => {
      const User = require('../models/User.model');
      const adminService = require('../services/admin.service');

      const userId = new mongoose.Types.ObjectId();
      const mockDoc = {
        _id: userId,
        name: 'Old PME',
        role: 'pme',
        isActive: false,
        validationStatus: 'pending',
        pmeInfo: { validationStatus: 'pending' },
        isPhoneVerified: false,
        save: jest.fn().mockResolvedValue(true)
      };

      const findByIdSpy = jest.spyOn(User, 'findById')
        .mockResolvedValueOnce(mockDoc)
        .mockReturnValueOnce({
          select: jest.fn().mockResolvedValue({ ...mockDoc, name: 'New PME', validationStatus: 'approved' })
        });

      await adminService.updateUser(userId, {
        name: 'New PME',
        validationStatus: 'approved',
        isActive: true,
        isPhoneVerified: true, // non-whitelisted
        __v: 99 // non-whitelisted
      });

      expect(mockDoc.name).toBe('New PME');
      expect(mockDoc.validationStatus).toBe('approved');
      expect(mockDoc.pmeInfo.validationStatus).toBe('approved');
      expect(mockDoc.isPhoneVerified).toBe(false);
      expect(mockDoc.__v).toBeUndefined();
      expect(mockDoc.save).toHaveBeenCalledTimes(1);

      findByIdSpy.mockRestore();
    });
  });

  describe('Notifications refPath fix & DELETE routes', () => {
    test('Notification model does not define invalid refPath and getUserNotifications hydrates safely', async () => {
      const Notification = require('../models/Notification.model');
      const User = require('../models/User.model');
      const { getUserNotifications } = require('../utils/notifications');

      expect(Notification.schema.path('relatedEntity.id').options.refPath).toBeUndefined();

      const targetUserId = new mongoose.Types.ObjectId();
      const fakeNotifs = [
        {
          _id: new mongoose.Types.ObjectId(),
          user: targetUserId,
          type: 'pme_registration',
          title: 'Nouvelle PME',
          message: 'Test',
          relatedEntity: { type: 'user', id: targetUserId }
        },
        {
          _id: new mongoose.Types.ObjectId(),
          user: targetUserId,
          type: 'other',
          title: 'Autre',
          message: 'Sans entité',
          relatedEntity: { type: 'other', id: new mongoose.Types.ObjectId() }
        }
      ];

      const findNotifSpy = jest.spyOn(Notification, 'find').mockReturnValue({
        sort: () => ({
          limit: () => ({
            lean: () => Promise.resolve(fakeNotifs)
          })
        })
      });

      const findUserSpy = jest.spyOn(User, 'find').mockReturnValue({
        select: () => ({
          lean: () => Promise.resolve([{ _id: targetUserId, name: 'PME Hydrated', role: 'pme' }])
        })
      });

      const results = await getUserNotifications(targetUserId, 20, false);
      expect(results).toHaveLength(2);
      expect(results[0].relatedEntity.id.name).toBe('PME Hydrated');
      expect(results[1].title).toBe('Autre');

      findNotifSpy.mockRestore();
      findUserSpy.mockRestore();
    });

    test('DELETE /api/users/notifications/:id and DELETE /api/users/notifications work', async () => {
      process.env.JWT_SECRET = 'test_secret';
      const jwt = require('jsonwebtoken');
      const User = require('../models/User.model');
      const Notification = require('../models/Notification.model');
      const userRoutes = require('../routes/user.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const userId = new mongoose.Types.ObjectId();
      const notifId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: userId.toString(), role: 'citizen' }, 'test_secret');

      const userFindSpy = jest.spyOn(User, 'findById').mockReturnValue({
        select: () => Promise.resolve({ _id: userId, role: 'citizen', isActive: true })
      });
      const delOneSpy = jest.spyOn(Notification, 'findOneAndDelete')
        .mockResolvedValueOnce({ _id: notifId })
        .mockResolvedValueOnce(null);
      const delManySpy = jest.spyOn(Notification, 'deleteMany')
        .mockResolvedValueOnce({ deletedCount: 3 });

      const app = express();
      app.use(express.json());
      app.use('/api/users', userRoutes);
      app.use(errorHandler);

      const res1 = await requestApp(app, 'DELETE', `/api/users/notifications/${notifId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(res1.status).toBe(200);
      expect(res1.body.success).toBe(true);

      const res404 = await requestApp(app, 'DELETE', `/api/users/notifications/${notifId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(res404.status).toBe(404);

      const resAll = await requestApp(app, 'DELETE', '/api/users/notifications', {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(resAll.status).toBe(200);
      expect(resAll.body.success).toBe(true);

      userFindSpy.mockRestore();
      delOneSpy.mockRestore();
      delManySpy.mockRestore();
    });
  });
});

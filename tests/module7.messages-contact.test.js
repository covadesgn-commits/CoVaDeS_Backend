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

describe('Module 7 — Messagerie & Contact Public', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV, JWT_SECRET: 'test_secret' };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  describe('Messaging API (/api/messages)', () => {
    test('GET /api/messages/contacts returns active partners for ZTT', async () => {
      const User = require('../models/User.model');
      const messageRoutes = require('../routes/message.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const zttId = new mongoose.Types.ObjectId();
      const factoryId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: zttId.toString(), role: 'ztt' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: zttId, id: zttId.toString(), role: 'ztt', isActive: true })
      });
      jest.spyOn(User, 'find').mockReturnValueOnce({
        select: () => ({
          sort: () => ({
            lean: () => Promise.resolve([{ _id: factoryId, name: 'Usine Éco', role: 'factory' }])
          })
        })
      });

      const app = express();
      app.use(express.json());
      app.use('/api/messages', messageRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'GET', '/api/messages/contacts', {
        headers: { Authorization: `Bearer ${token}` }
      });

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(1);
      expect(res.body.data[0].name).toBe('Usine Éco');
    });

    test('GET /api/messages/conversations aggregates lastMessage and unreadCount', async () => {
      const User = require('../models/User.model');
      const Message = require('../models/Message.model');
      const messageRoutes = require('../routes/message.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const userId = new mongoose.Types.ObjectId();
      const partnerId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: userId.toString(), role: 'pme' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: userId, id: userId.toString(), role: 'pme', isActive: true })
      });

      jest.spyOn(Message, 'find').mockReturnValueOnce({
        populate: () => ({
          populate: () => ({
            sort: () => ({
              lean: () => Promise.resolve([
                {
                  _id: new mongoose.Types.ObjectId(),
                  sender: { _id: partnerId, name: 'ZTT Kaloum', role: 'ztt' },
                  receiver: { _id: userId, name: 'PME Pro', role: 'pme' },
                  content: 'Lot prêt',
                  isRead: false,
                  createdAt: new Date('2026-11-25T10:05:00Z')
                },
                {
                  _id: new mongoose.Types.ObjectId(),
                  sender: { _id: partnerId, name: 'ZTT Kaloum', role: 'ztt' },
                  receiver: { _id: userId, name: 'PME Pro', role: 'pme' },
                  content: 'Bonjour',
                  isRead: false,
                  createdAt: new Date('2026-11-25T10:00:00Z')
                }
              ])
            })
          })
        })
      });

      const app = express();
      app.use(express.json());
      app.use('/api/messages', messageRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'GET', '/api/messages/conversations', {
        headers: { Authorization: `Bearer ${token}` }
      });

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].contact.name).toBe('ZTT Kaloum');
      expect(res.body.data[0].lastMessage.content).toBe('Lot prêt');
      expect(res.body.data[0].unreadCount).toBe(2);
    });

    test('POST /api/messages sends message, notifies receiver, and rejects self-message', async () => {
      const User = require('../models/User.model');
      const Message = require('../models/Message.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const messageRoutes = require('../routes/message.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const senderId = new mongoose.Types.ObjectId();
      const receiverId = new mongoose.Types.ObjectId();
      const msgId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: senderId.toString(), role: 'ztt' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValue({
        select: () => Promise.resolve({ _id: senderId, id: senderId.toString(), role: 'ztt', isActive: true })
      });
      jest.spyOn(User, 'findOne').mockReturnValue({
        select: () => Promise.resolve({ _id: receiverId, name: 'Usine Plastique', role: 'factory' })
      });

      jest.spyOn(Message, 'create').mockResolvedValue({
        _id: msgId,
        sender: senderId,
        receiver: receiverId,
        content: 'Bonjour usine'
      });
      jest.spyOn(Message, 'findById').mockReturnValueOnce({
        populate: () => ({
          populate: () => Promise.resolve({
            _id: msgId,
            sender: { _id: senderId, name: 'ZTT Ratoma', role: 'ztt' },
            receiver: { _id: receiverId, name: 'Usine Plastique', role: 'factory' },
            content: 'Bonjour usine',
            isRead: false
          })
        })
      });

      const notifSpy = jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const app = express();
      app.use(express.json());
      app.use('/api/messages', messageRoutes);
      app.use(errorHandler);

      // Self message rejected (400)
      const selfRes = await requestApp(app, 'POST', '/api/messages', {
        headers: { Authorization: `Bearer ${token}` },
        body: { receiverId: senderId.toString(), content: 'Hello me' }
      });
      expect(selfRes.status).toBe(400);

      // Valid message (201)
      const okRes = await requestApp(app, 'POST', '/api/messages', {
        headers: { Authorization: `Bearer ${token}` },
        body: { receiverId: receiverId.toString(), content: 'Bonjour usine' }
      });
      expect(okRes.status).toBe(201);
      expect(okRes.body.data.content).toBe('Bonjour usine');
      expect(notifSpy).toHaveBeenCalledTimes(1);
    });

    test('GET /api/messages/:contactId marks incoming messages read and returns thread', async () => {
      const User = require('../models/User.model');
      const Message = require('../models/Message.model');
      const messageRoutes = require('../routes/message.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const userId = new mongoose.Types.ObjectId();
      const contactId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: userId.toString(), role: 'ztt' }, 'test_secret');

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: userId, id: userId.toString(), role: 'ztt', isActive: true })
      });
      const readSpy = jest.spyOn(Message, 'updateMany').mockResolvedValue({ modifiedCount: 1 });
      jest.spyOn(Message, 'find').mockReturnValueOnce({
        populate: () => ({
          populate: () => ({
            sort: () => Promise.resolve([{ _id: new mongoose.Types.ObjectId(), content: 'Salut' }])
          })
        })
      });

      const app = express();
      app.use(express.json());
      app.use('/api/messages', messageRoutes);
      app.use(errorHandler);

      const res = await requestApp(app, 'GET', `/api/messages/${contactId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      expect(res.status).toBe(200);
      expect(readSpy).toHaveBeenCalledTimes(1);
      expect(res.body.count).toBe(1);
    });
  });

  describe('Public Contact API (/api/contact)', () => {
    test('POST /api/contact stores request and notifies admins; GET /api/contact requires admin role', async () => {
      const User = require('../models/User.model');
      const ContactRequest = require('../models/ContactRequest.model');
      const Notification = require('../models/Notification.model');
      const pushService = require('../utils/pushNotification.service');
      const contactRoutes = require('../routes/contact.routes');
      const { errorHandler } = require('../middleware/errorHandler.middleware');

      const adminId = new mongoose.Types.ObjectId();
      const citizenId = new mongoose.Types.ObjectId();
      const adminToken = jwt.sign({ id: adminId.toString(), role: 'admin' }, 'test_secret');
      const citizenToken = jwt.sign({ id: citizenId.toString(), role: 'citizen' }, 'test_secret');

      jest.spyOn(ContactRequest, 'create').mockResolvedValue({
        _id: new mongoose.Types.ObjectId(),
        name: 'PME Salubrité',
        phone: '+224620000000',
        entityType: 'pme',
        commune: 'Kaloum',
        message: 'Demande agrément'
      });
      jest.spyOn(User, 'find').mockReturnValueOnce({
        select: () => Promise.resolve([{ _id: adminId }])
      });
      const notifSpy = jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
      jest.spyOn(pushService, 'sendPushToUser').mockResolvedValue({ success: false });

      const app = express();
      app.use(express.json());
      app.use('/api/contact', contactRoutes);
      app.use(errorHandler);

      // Missing message -> 400
      const badRes = await requestApp(app, 'POST', '/api/contact', {
        body: { name: 'Test', phone: '620000000' }
      });
      expect(badRes.status).toBe(400);

      // Valid submission -> 201
      const okRes = await requestApp(app, 'POST', '/api/contact', {
        body: {
          name: 'PME Salubrité',
          phone: '+224620000000',
          entityType: 'pme',
          commune: 'Kaloum',
          message: 'Demande agrément'
        }
      });
      expect(okRes.status).toBe(201);
      expect(notifSpy).toHaveBeenCalledTimes(1);

      // Citizen cannot list contact requests (403)
      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: citizenId, role: 'citizen', isActive: true })
      });
      const forbiddenRes = await requestApp(app, 'GET', '/api/contact', {
        headers: { Authorization: `Bearer ${citizenToken}` }
      });
      expect(forbiddenRes.status).toBe(403);

      // Admin can list contact requests (200)
      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: () => Promise.resolve({ _id: adminId, role: 'admin', isActive: true })
      });
      jest.spyOn(ContactRequest, 'find').mockReturnValueOnce({
        sort: () => Promise.resolve([{ name: 'PME Salubrité', status: 'new' }])
      });
      const adminRes = await requestApp(app, 'GET', '/api/contact', {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.count).toBe(1);
    });
  });
});

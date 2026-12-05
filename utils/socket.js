const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User.model');
const Notification = require('../models/Notification.model');

let ioInstance = null;

function getJwtSecret() {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be defined in production');
  }
  throw new Error('JWT_SECRET must be defined in environment variables (.env).');
}

function extractSocketToken(socket) {
  const authToken = socket.handshake?.auth?.token;
  const headerToken = socket.handshake?.headers?.authorization;
  const queryToken = socket.handshake?.query?.token;
  const raw = authToken || headerToken || queryToken || '';
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.toLowerCase().startsWith('bearer ')) {
    return trimmed.slice(7).trim();
  }
  return trimmed;
}

function normalizeCommuneRoom(commune) {
  if (!commune || typeof commune !== 'string') return null;
  const normalized = commune.trim().toLowerCase();
  return normalized ? `zone:${normalized}` : null;
}

function initSocket(httpServer, corsOriginHandler = true) {
  if (ioInstance) {
    return ioInstance;
  }

  const io = new Server(httpServer, {
    cors: {
      origin: corsOriginHandler,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true
    },
    transports: ['websocket', 'polling']
  });

  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket);
      if (!token) {
        return next(new Error('UNAUTHORIZED: missing token'));
      }

      const decoded = jwt.verify(token, getJwtSecret());
      const user = await User.findById(decoded.id).select('_id name role isActive location');
      if (!user || !user.isActive) {
        return next(new Error('UNAUTHORIZED: invalid or inactive user'));
      }

      socket.user = {
        id: user._id.toString(),
        role: user.role,
        name: user.name,
        commune: user.location?.commune || null
      };
      return next();
    } catch (err) {
      return next(new Error('UNAUTHORIZED: invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    const { id, role, commune } = socket.user;
    socket.join(`user:${id}`);

    const normalizedRole = role === 'usine' ? 'factory' : role;
    if (normalizedRole) {
      socket.join(`role:${normalizedRole}`);
    }
    if (role && role !== normalizedRole) {
      socket.join(`role:${role}`);
    }

    const zoneRoom = normalizeCommuneRoom(commune);
    if (zoneRoom) {
      socket.join(zoneRoom);
    }

    const sendUnreadCount = async () => {
      try {
        if (typeof Notification.countDocuments === 'function') {
          const unreadCount = await Notification.countDocuments({ user: id, isRead: false });
          socket.emit('notification:unread_count', { unreadCount });
        }
      } catch (_) {
        // Non-blocking
      }
    };

    await sendUnreadCount();

    socket.on('notifications:sync', async () => {
      await sendUnreadCount();
    });
  });

  ioInstance = io;
  return ioInstance;
}

function getIO() {
  return ioInstance;
}

function emitToUser(userId, event, payload) {
  if (!ioInstance || !userId || !event) return false;
  ioInstance.to(`user:${userId.toString()}`).emit(event, payload);
  return true;
}

function emitToUsers(userIds, event, payload) {
  if (!ioInstance || !Array.isArray(userIds) || userIds.length === 0) return false;
  for (const userId of userIds) {
    emitToUser(userId, event, payload);
  }
  return true;
}

function emitToRole(role, event, payload) {
  if (!ioInstance || !role || !event) return false;
  const normalizedRole = role === 'usine' ? 'factory' : role;
  ioInstance.to(`role:${normalizedRole}`).emit(event, payload);
  return true;
}

function emitToZone(commune, event, payload) {
  if (!ioInstance || !commune || !event) return false;
  const room = normalizeCommuneRoom(commune);
  if (!room) return false;
  ioInstance.to(room).emit(event, payload);
  return true;
}

function closeSocket() {
  if (ioInstance) {
    ioInstance.close();
    ioInstance = null;
  }
}

module.exports = {
  initSocket,
  getIO,
  emitToUser,
  emitToUsers,
  emitToRole,
  emitToZone,
  closeSocket
};

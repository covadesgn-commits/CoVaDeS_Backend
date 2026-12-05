const mongoose = require('mongoose');
const Notification = require('../models/Notification.model');
const { sendNotification } = require('./sms');
const pushNotificationService = require('./pushNotification.service');

const ENTITY_MODEL_MAP = {
  report: 'CitizenReport',
  material: 'MaterialAvailable',
  product: 'FactoryProduct',
  payment: 'Payment',
  user: 'User',
  subscription: 'Abonnement',
  prestation: 'Prestation',
  order: 'Order'
};

// Create notification
exports.createNotification = async (userId, type, title, message, relatedEntity = null, priority = 'medium', actionUrl = null, metadata = null) => {
  try {
    const notification = await Notification.create({
      user: userId,
      type,
      title,
      message,
      relatedEntity,
      priority,
      actionUrl,
      metadata,
      pushStatus: 'pending'
    });

    // Envoi de la notification push en arrière-plan (sans bloquer ni crasher)
    pushNotificationService.sendPushToUser(userId, {
      title,
      body: message,
      data: {
        type,
        actionUrl: actionUrl || '',
        entityType: relatedEntity?.type || '',
        entityId: relatedEntity?.id ? relatedEntity.id.toString() : '',
        ...(metadata || {})
      },
      notificationId: notification._id
    }).catch(pushErr => {
      console.warn('⚠️ [notifications.js] Erreur non-bloquante lors du push :', pushErr.message);
    });

    return notification;
  } catch (error) {
    console.error('Error creating notification:', error);
    return null;
  }
};

// Mark notification as read
exports.markAsRead = async (notificationId, userId) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(notificationId)) {
      return null;
    }

    const notification = await Notification.findOne({
      _id: notificationId,
      user: userId
    });

    if (notification) {
      notification.isRead = true;
      notification.readAt = new Date();
      await notification.save();
    }

    return notification;
  } catch (error) {
    console.error('Error marking notification as read:', error);
    return null;
  }
};

// Get user notifications (with safe entity hydration avoiding refPath crashes)
exports.getUserNotifications = async (userId, limit = 20, unreadOnly = false) => {
  try {
    const query = { user: userId };
    if (unreadOnly) {
      query.isRead = false;
    }

    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    // Hydrate relatedEntity.id safely per registered Mongoose model
    const idsByModel = {};
    for (const notif of notifications) {
      const entityType = notif.relatedEntity?.type;
      const entityId = notif.relatedEntity?.id;
      const modelName = ENTITY_MODEL_MAP[entityType];
      if (modelName && entityId && mongoose.Types.ObjectId.isValid(entityId)) {
        if (!idsByModel[modelName]) idsByModel[modelName] = new Set();
        idsByModel[modelName].add(entityId.toString());
      }
    }

    const entityDocsByKey = {};
    await Promise.all(
      Object.entries(idsByModel).map(async ([modelName, idSet]) => {
        try {
          const Model = mongoose.model(modelName);
          const projection = modelName === 'User' ? '-password -otp' : undefined;
          const docs = await Model.find({ _id: { $in: Array.from(idSet) } })
            .select(projection)
            .lean();
          for (const doc of docs) {
            entityDocsByKey[`${modelName}:${doc._id.toString()}`] = doc;
          }
        } catch (popErr) {
          console.warn(`⚠️ [notifications.js] Populate ignoré pour ${modelName}:`, popErr.message);
        }
      })
    );

    return notifications.map((notif) => {
      const entityType = notif.relatedEntity?.type;
      const entityId = notif.relatedEntity?.id;
      const modelName = ENTITY_MODEL_MAP[entityType];
      if (modelName && entityId) {
        const hydrated = entityDocsByKey[`${modelName}:${entityId.toString()}`];
        if (hydrated) {
          notif.relatedEntity = {
            ...notif.relatedEntity,
            id: hydrated
          };
        }
      }
      return notif;
    });
  } catch (error) {
    console.error('Error fetching notifications:', error);
    return [];
  }
};

// Delete a single notification owned by user
exports.deleteNotification = async (notificationId, userId) => {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) {
    return null;
  }
  return await Notification.findOneAndDelete({
    _id: notificationId,
    user: userId
  });
};

// Delete all notifications for a user
exports.deleteAllNotifications = async (userId) => {
  return await Notification.deleteMany({ user: userId });
};

// Send notification to multiple users
exports.broadcastNotification = async (userIds, type, title, message, relatedEntity = null, actionUrl = null, metadata = null) => {
  try {
    if (!userIds || userIds.length === 0) return true;

    for (const userId of userIds) {
      await exports.createNotification(userId, type, title, message, relatedEntity, 'medium', actionUrl, metadata);
    }
    return true;
  } catch (error) {
    console.error('Error broadcasting notification:', error);
    return false;
  }
};


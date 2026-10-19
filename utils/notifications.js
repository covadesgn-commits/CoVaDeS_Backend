const Notification = require('../models/Notification.model');
const { sendNotification } = require('./sms');
const pushNotificationService = require('./pushNotification.service');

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

// Get user notifications
exports.getUserNotifications = async (userId, limit = 20, unreadOnly = false) => {
  try {
    const query = { user: userId };
    if (unreadOnly) {
      query.isRead = false;
    }

    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('relatedEntity.id');

    return notifications;
  } catch (error) {
    console.error('Error fetching notifications:', error);
    return [];
  }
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


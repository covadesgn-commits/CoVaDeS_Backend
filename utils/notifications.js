const Notification = require('../models/Notification.model');
const { sendNotification } = require('./sms');

// Create notification
exports.createNotification = async (userId, type, title, message, relatedEntity = null, priority = 'medium', actionUrl = null) => {
  try {
    const notification = await Notification.create({
      user: userId,
      type,
      title,
      message,
      relatedEntity,
      priority,
      actionUrl
    });

    // Optionally send SMS notification
    // You can add logic here to send SMS for urgent notifications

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
exports.broadcastNotification = async (userIds, type, title, message, relatedEntity = null) => {
  try {
    const notifications = userIds.map(userId => ({
      user: userId,
      type,
      title,
      message,
      relatedEntity,
      priority: 'medium'
    }));

    await Notification.insertMany(notifications);
    return true;
  } catch (error) {
    console.error('Error broadcasting notification:', error);
    return false;
  }
};


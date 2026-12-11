const User = require('../models/User.model');
const Notification = require('../models/Notification.model');
const {
  getUserNotifications,
  markAsRead,
  deleteNotification,
  deleteAllNotifications
} = require('../utils/notifications');

// @desc    Get user profile
// @route   GET /api/users/profile
// @access  Private
exports.getProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id)
      .populate('pmeInfo.zone')
      .populate('pmeInfo.collectors')
      .select('-password');

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
exports.updateProfile = async (req, res, next) => {
  try {
    const allowedUpdates = ['name', 'email', 'location', 'avatar'];
    const updates = {};

    Object.keys(req.body).forEach(key => {
      if (allowedUpdates.includes(key)) {
        updates[key] = req.body[key];
      }
    });

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: updates },
      { new: true, runValidators: true }
    ).select('-password');

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get notifications
// @route   GET /api/users/notifications
// @access  Private
exports.getNotifications = async (req, res, next) => {
  try {
    const notifications = await getUserNotifications(
      req.user.id,
      parseInt(req.query.limit) || 20,
      req.query.unreadOnly === 'true'
    );

    res.status(200).json({
      success: true,
      count: notifications.length,
      data: notifications
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Mark notification as read
// @route   PUT /api/users/notifications/:id/read
// @access  Private
exports.markNotificationRead = async (req, res, next) => {
  try {
    const notification = await markAsRead(req.params.id, req.user.id);
    
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification introuvable.'
      });
    }

    res.status(200).json({
      success: true,
      data: notification
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Mark all notifications as read
// @route   PUT /api/users/notifications/read-all
// @access  Private
exports.markAllNotificationsRead = async (req, res, next) => {
  try {
    await Notification.updateMany(
      { user: req.user.id, isRead: false },
      { isRead: true, readAt: new Date() }
    );

    res.status(200).json({
      success: true,
      message: 'Toutes les notifications ont été marquées comme lues.'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete a single notification
// @route   DELETE /api/users/notifications/:id
// @access  Private
exports.deleteNotification = async (req, res, next) => {
  try {
    const deleted = await deleteNotification(req.params.id, req.user.id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Notification introuvable'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Notification supprimée'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete all user notifications
// @route   DELETE /api/users/notifications
// @access  Private
exports.deleteAllNotifications = async (req, res, next) => {
  try {
    await deleteAllNotifications(req.user.id);

    res.status(200).json({
      success: true,
      message: 'Toutes les notifications ont été supprimées'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Register / Update FCM device token
// @route   POST /api/users/fcm-token
// @access  Private
exports.registerFcmToken = async (req, res, next) => {
  try {
    const { token, deviceType } = req.body;
    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'Jeton FCM requis'
      });
    }

    // Retirer le jeton s'il existe déjà pour éviter les doublons
    await User.findByIdAndUpdate(req.user.id, {
      $pull: { fcmTokens: { token } }
    });

    // Ajouter le jeton avec timestamp à jour
    await User.findByIdAndUpdate(
      req.user.id,
      {
        $push: {
          fcmTokens: {
            token,
            deviceType: deviceType || 'android',
            lastUpdated: new Date()
          }
        }
      },
      { new: true }
    );

    res.status(200).json({
      success: true,
      message: 'Jeton FCM enregistré avec succès'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Remove FCM device token (logout)
// @route   DELETE /api/users/fcm-token
// @access  Private
exports.removeFcmToken = async (req, res, next) => {
  try {
    const { token } = req.body;
    if (token) {
      await User.findByIdAndUpdate(req.user.id, {
        $pull: { fcmTokens: { token } }
      });
    }

    res.status(200).json({
      success: true,
      message: 'Jeton FCM révoqué avec succès'
    });
  } catch (error) {
    next(error);
  }
};


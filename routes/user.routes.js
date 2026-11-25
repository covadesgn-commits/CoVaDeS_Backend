const express = require('express');
const router = express.Router();
const userController = require('../controllers/user.controller');
const { protect } = require('../middleware/auth.middleware');

// All routes are protected
router.use(protect);

router.get('/profile', userController.getProfile);
router.put('/profile', userController.updateProfile);
router.get('/notifications', userController.getNotifications);
router.put('/notifications/read-all', userController.markAllNotificationsRead);
router.put('/notifications/:id/read', userController.markNotificationRead);
router.delete('/notifications', userController.deleteAllNotifications);
router.delete('/notifications/:id', userController.deleteNotification);
router.post('/fcm-token', userController.registerFcmToken);
router.delete('/fcm-token', userController.removeFcmToken);

module.exports = router;


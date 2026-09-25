const express = require('express');
const router = express.Router();
const messageController = require('../controllers/message.controller');
const { protect } = require('../middleware/auth.middleware');

router.use(protect);

router.post('/', messageController.sendMessage);
router.get('/conversations', messageController.getConversations);
router.get('/contacts', messageController.getAvailableContacts);
router.get('/:contactId', messageController.getMessagesWithContact);

module.exports = router;

const express = require('express');
const router = express.Router();
const messageController = require('../controllers/message.controller');
const { protect } = require('../middleware/auth.middleware');
const { sendMessageValidation, validate } = require('../utils/validation');

router.use(protect);

// Routes nommées avant la route paramétrée /:contactId
router.get('/conversations', messageController.getConversations);
router.get('/contacts', messageController.getContacts);
router.post('/', sendMessageValidation, validate, messageController.sendMessage);
router.get('/:contactId', messageController.getMessagesWithContact);

module.exports = router;

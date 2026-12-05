const messageService = require('../services/message.service');

// @desc    Get recent conversations
// @route   GET /api/messages/conversations
// @access  Private
exports.getConversations = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const conversations = await messageService.getConversations(userId);
    res.status(200).json({
      success: true,
      count: conversations.length,
      data: conversations
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get available contacts
// @route   GET /api/messages/contacts
// @access  Private
exports.getContacts = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const contacts = await messageService.getAvailableContacts(userId, req.user.role);
    res.status(200).json({
      success: true,
      count: contacts.length,
      data: contacts
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get messages with a specific contact
// @route   GET /api/messages/:contactId
// @access  Private
exports.getMessagesWithContact = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const messages = await messageService.getConversationMessages(userId, req.params.contactId);
    res.status(200).json({
      success: true,
      count: messages.length,
      data: messages
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Send a direct message
// @route   POST /api/messages
// @access  Private
exports.sendMessage = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const message = await messageService.sendMessage(userId, req.body);
    res.status(201).json({
      success: true,
      data: message
    });
  } catch (error) {
    next(error);
  }
};

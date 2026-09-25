const Message = require('../models/Message.model');
const User = require('../models/User.model');
const { createNotification } = require('../utils/notifications');

// @desc    Send a message
// @route   POST /api/messages
// @access  Private
exports.sendMessage = async (req, res, next) => {
  try {
    const { receiverId, receiver, content, relatedEntity } = req.body;
    const targetReceiverId = receiverId || receiver;

    if (!targetReceiverId) {
      return res.status(400).json({
        success: false,
        message: 'Le destinataire est requis'
      });
    }

    if (!content || !content.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Le contenu du message ne peut pas être vide'
      });
    }

    const message = await Message.create({
      sender: req.user.id,
      receiver: targetReceiverId,
      content: content.trim(),
      relatedEntity: relatedEntity || undefined
    });

    await message.populate('sender', 'name phone role factoryInfo zttInfo');
    await message.populate('receiver', 'name phone role factoryInfo zttInfo');

    // Notify recipient
    const senderName = req.user.name || (req.user.role === 'ztt' ? 'Centre ZTT' : 'Usine Partenaire');
    const preview = content.trim().length > 60 ? content.trim().substring(0, 57) + '...' : content.trim();

    await createNotification(
      targetReceiverId,
      'new_message',
      `Message de ${senderName}`,
      preview,
      { type: 'user', id: req.user.id },
      'medium',
      `/chat?contactId=${req.user.id}`
    );

    res.status(201).json({
      success: true,
      data: message
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get message history with a contact
// @route   GET /api/messages/:contactId
// @access  Private
exports.getMessagesWithContact = async (req, res, next) => {
  try {
    const { contactId } = req.params;

    // Mark unread messages sent by this contact to current user as read
    await Message.updateMany(
      { sender: contactId, receiver: req.user.id, read: false },
      { read: true, readAt: new Date() }
    );

    const messages = await Message.find({
      $or: [
        { sender: req.user.id, receiver: contactId },
        { sender: contactId, receiver: req.user.id }
      ]
    })
      .sort({ createdAt: 1 })
      .populate('sender', 'name phone role factoryInfo zttInfo')
      .populate('receiver', 'name phone role factoryInfo zttInfo');

    res.status(200).json({
      success: true,
      count: messages.length,
      data: messages
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all conversations for current user
// @route   GET /api/messages/conversations
// @access  Private
exports.getConversations = async (req, res, next) => {
  try {
    const userId = req.user.id;

    // Find all messages involving current user
    const messages = await Message.find({
      $or: [{ sender: userId }, { receiver: userId }]
    })
      .sort({ createdAt: -1 })
      .populate('sender', 'name phone role factoryInfo zttInfo')
      .populate('receiver', 'name phone role factoryInfo zttInfo');

    const conversationMap = new Map();

    for (const msg of messages) {
      const isSender = msg.sender._id.toString() === userId.toString();
      const partner = isSender ? msg.receiver : msg.sender;
      if (!partner) continue;
      const partnerId = partner._id.toString();

      if (!conversationMap.has(partnerId)) {
        conversationMap.set(partnerId, {
          contact: partner,
          lastMessage: msg,
          unreadCount: 0
        });
      }

      if (!isSender && !msg.read) {
        const conv = conversationMap.get(partnerId);
        conv.unreadCount += 1;
      }
    }

    res.status(200).json({
      success: true,
      data: Array.from(conversationMap.values())
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get suggested partners to chat with (Factories for ZTT, ZTTs for Factory)
// @route   GET /api/messages/contacts
// @access  Private
exports.getAvailableContacts = async (req, res, next) => {
  try {
    let query = {};
    if (req.user.role === 'ztt') {
      query = { role: { $in: ['factory', 'usine'] }, isActive: true };
    } else if (req.user.role === 'factory' || req.user.role === 'usine') {
      query = { role: 'ztt', isActive: true };
    } else {
      query = { role: { $in: ['ztt', 'factory', 'usine', 'mairie'] }, isActive: true };
    }

    const contacts = await User.find(query)
      .select('name phone role location factoryInfo zttInfo')
      .limit(30);

    res.status(200).json({
      success: true,
      data: contacts
    });
  } catch (error) {
    next(error);
  }
};

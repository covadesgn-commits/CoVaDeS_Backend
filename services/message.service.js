const mongoose = require('mongoose');
const Message = require('../models/Message.model');
const User = require('../models/User.model');
const { createNotification } = require('../utils/notifications');

/**
 * Liste les partenaires disponibles pour la messagerie (hors utilisateur courant).
 */
exports.getAvailableContacts = async (currentUserId, currentUserRole) => {
  let targetRoles = ['pme', 'ztt', 'factory', 'mairie'];
  if (currentUserRole === 'ztt') {
    targetRoles = ['factory', 'pme', 'mairie'];
  } else if (currentUserRole === 'factory') {
    targetRoles = ['ztt', 'pme', 'mairie'];
  } else if (currentUserRole === 'pme') {
    targetRoles = ['ztt', 'mairie', 'factory'];
  } else if (currentUserRole === 'citizen') {
    targetRoles = ['pme', 'factory', 'mairie'];
  }

  return await User.find({
    _id: { $ne: currentUserId },
    role: { $in: targetRoles },
    isActive: true
  })
    .select('name phone role location pmeInfo zttInfo factoryInfo mairieInfo')
    .sort({ name: 1 })
    .lean();
};

/**
 * Retourne la liste des conversations récentes de l'utilisateur avec dernier message et compteur non-lus.
 */
exports.getConversations = async (currentUserId) => {
  const userIdStr = currentUserId.toString();

  const messages = await Message.find({
    $or: [{ sender: currentUserId }, { receiver: currentUserId }]
  })
    .populate('sender', 'name role phone')
    .populate('receiver', 'name role phone')
    .sort({ createdAt: -1 })
    .lean();

  const convMap = new Map();

  for (const msg of messages) {
    const senderObj = msg.sender || {};
    const receiverObj = msg.receiver || {};
    const senderId = (senderObj._id || senderObj).toString();
    const receiverId = (receiverObj._id || receiverObj).toString();

    const isOutgoing = senderId === userIdStr;
    const contactObj = isOutgoing ? receiverObj : senderObj;
    const contactId = isOutgoing ? receiverId : senderId;

    if (!contactId) continue;

    if (!convMap.has(contactId)) {
      convMap.set(contactId, {
        contact: typeof contactObj === 'object'
          ? contactObj
          : { _id: contactId, id: contactId, name: 'Partenaire', role: '' },
        lastMessage: {
          _id: msg._id,
          content: msg.content,
          createdAt: msg.createdAt,
          sender: senderId,
          receiver: receiverId
        },
        unreadCount: 0
      });
    }

    if (!isOutgoing && !msg.isRead) {
      convMap.get(contactId).unreadCount += 1;
    }
  }

  return Array.from(convMap.values());
};

/**
 * Récupère l'historique d'une conversation avec un contact donné et marque ses messages reçus comme lus.
 */
exports.getConversationMessages = async (currentUserId, contactId) => {
  if (!mongoose.Types.ObjectId.isValid(contactId)) {
    const err = new Error('Identifiant contact invalide');
    err.statusCode = 400;
    throw err;
  }

  if (typeof Message.updateMany === 'function') {
    await Message.updateMany(
      { sender: contactId, receiver: currentUserId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
  }

  return await Message.find({
    $or: [
      { sender: currentUserId, receiver: contactId },
      { sender: contactId, receiver: currentUserId }
    ]
  })
    .populate('sender', 'name role phone')
    .populate('receiver', 'name role phone')
    .sort({ createdAt: 1 });
};

/**
 * Envoie un message direct à un autre utilisateur actif.
 */
exports.sendMessage = async (senderId, { receiverId, content }) => {
  if (!receiverId || !mongoose.Types.ObjectId.isValid(receiverId)) {
    const err = new Error('Destinataire invalide');
    err.statusCode = 400;
    throw err;
  }

  if (senderId.toString() === receiverId.toString()) {
    const err = new Error('Vous ne pouvez pas vous envoyer un message à vous-même');
    err.statusCode = 400;
    throw err;
  }

  const receiver = await User.findOne({ _id: receiverId, isActive: true }).select('name role');
  if (!receiver) {
    const err = new Error('Destinataire introuvable ou inactif');
    err.statusCode = 404;
    throw err;
  }

  const message = await Message.create({
    sender: senderId,
    receiver: receiverId,
    content: String(content).trim()
  });

  const populated = await Message.findById(message._id)
    .populate('sender', 'name role phone')
    .populate('receiver', 'name role phone');

  const senderName = populated?.sender?.name || 'Un partenaire';
  await createNotification(
    receiverId,
    'other',
    `Nouveau message de ${senderName}`,
    String(content).trim().slice(0, 140),
    { type: 'user', id: senderId },
    'medium',
    '/conversations'
  );

  return populated || message;
};

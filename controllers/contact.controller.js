const ContactRequest = require('../models/ContactRequest.model');
const User = require('../models/User.model');
const { createNotification } = require('../utils/notifications');

// @desc    Submit a public contact / partnership request
// @route   POST /api/contact
// @access  Public
exports.submitContactRequest = async (req, res, next) => {
  try {
    const { name, email, phone, entityType, commune, message } = req.body;

    const contact = await ContactRequest.create({
      name: String(name).trim(),
      email: email ? String(email).trim().toLowerCase() : '',
      phone: String(phone).trim(),
      entityType: entityType || 'pme',
      commune: commune || 'Conakry',
      message: String(message).trim()
    });

    // Notification non-bloquante des administrateurs
    try {
      const admins = await User.find({ role: 'admin', isActive: true }).select('_id');
      for (const admin of admins) {
        await createNotification(
          admin._id,
          'system_alert',
          'Nouvelle demande de partenariat / contact',
          `${contact.name} (${contact.entityType.toUpperCase()} - ${contact.commune}) : ${contact.message.slice(0, 120)}`,
          { type: 'other', id: contact._id },
          'medium',
          '/admin'
        );
      }
    } catch (_) {}

    res.status(201).json({
      success: true,
      message: 'Votre demande a été enregistrée avec succès.',
      data: contact
    });
  } catch (error) {
    next(error);
  }
};

// @desc    List contact requests (Admin)
// @route   GET /api/contact
// @access  Private (Admin)
exports.getContactRequests = async (req, res, next) => {
  try {
    const query = {};
    if (req.query.status) {
      query.status = req.query.status;
    }
    const items = await ContactRequest.find(query).sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      count: items.length,
      data: items
    });
  } catch (error) {
    next(error);
  }
};

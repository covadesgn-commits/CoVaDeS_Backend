const express = require('express');
const router = express.Router();
const contactController = require('../controllers/contact.controller');
const { protect, authorize } = require('../middleware/auth.middleware');
const { contactValidation, validate } = require('../utils/validation');

router.post('/', contactValidation, validate, contactController.submitContactRequest);
router.get('/', protect, authorize('admin'), contactController.getContactRequests);

module.exports = router;

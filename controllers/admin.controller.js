const adminService = require('../services/admin.service');
const { adminAudit } = require('../services/adminSupervision.service');

// User Management
// @desc    Get all users
// @route   GET /api/admin/users
// @access  Private (Admin)
exports.getAllUsers = async (req, res, next) => {
  try {
    const users = await adminService.getAllUsers(req.query);
    res.status(200).json({
      success: true,
      count: users.length,
      data: users
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get user by ID
// @route   GET /api/admin/users/:id
// @access  Private (Admin)
exports.getUser = async (req, res, next) => {
  try {
    const user = await adminService.getUserById(req.params.id);
    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update user
// @route   PUT /api/admin/users/:id
// @access  Private (Admin)
exports.updateUser = async (req, res, next) => {
  try {
    // La suspension passe par la supervision : sessions fermées, agents suspendus avec le compte principal, journal
    if (req.body?.isActive !== undefined) await require('../services/adminSupervision.service').setUserActive(req, req.params.id, req.body.isActive);
    const { isActive, ...changes } = req.body ?? {};
    const user = await adminService.updateUser(req.params.id, changes);
    if (Object.keys(changes).length) await adminAudit(req, { action: 'account.update', entityType: 'user', entityId: user._id, entityLabel: `${user.name} (${user.role})`, after: Object.keys(changes) });
    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete user
// @route   DELETE /api/admin/users/:id
// @access  Private (Admin)
exports.deleteUser = async (req, res, next) => {
  try {
    const result = await adminService.deleteUser(req.params.id);
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// Zone Management
// @desc    Get all zones
// @route   GET /api/admin/zones
// @access  Private (Admin)
exports.getAllZones = async (req, res, next) => {
  try {
    const zones = await adminService.getAllZones();
    res.status(200).json({
      success: true,
      count: zones.length,
      data: zones
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create zone
// @route   POST /api/admin/zones
// @access  Private (Admin)
exports.createZone = async (req, res, next) => {
  try {
    const zone = await adminService.createZone(req.body);
    await adminAudit(req, { action: 'zone.create', entityType: 'zone', entityId: zone._id, entityLabel: `${zone.name} (${zone.commune ?? ''})` });
    res.status(201).json({
      success: true,
      data: zone
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update zone
// @route   PUT /api/admin/zones/:id
// @access  Private (Admin)
exports.updateZone = async (req, res, next) => {
  try {
    const zone = await adminService.updateZone(req.params.id, req.body);
    await adminAudit(req, { action: 'zone.update', entityType: 'zone', entityId: zone._id, entityLabel: `${zone.name} (${zone.commune ?? ''})`, after: req.body });
    res.status(200).json({
      success: true,
      data: zone
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete zone
// @route   DELETE /api/admin/zones/:id
// @access  Private (Admin)
exports.deleteZone = async (req, res, next) => {
  try {
    const result = await adminService.deleteZone(req.params.id);
    await adminAudit(req, { action: 'zone.deactivate', entityType: 'zone', entityId: req.params.id, entityLabel: 'Zone désactivée' });
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Assign PME to zone
// @route   PUT /api/admin/zones/:id/assign-pme
// @access  Private (Admin)
exports.assignPMEToZone = async (req, res, next) => {
  try {
    const { pmeId } = req.body;
    const zone = await adminService.assignPMEToZone(req.params.id, pmeId);
    await adminAudit(req, { action: 'zone.assign_pme', entityType: 'zone', entityId: zone._id, entityLabel: `${zone.name} (${zone.commune ?? ''})`, after: { pme: pmeId } });
    res.status(200).json({
      success: true,
      data: zone
    });
  } catch (error) {
    next(error);
  }
};

const accounts = require('../services/accountValidation.service');

exports.createUser = async (req, res, next) => {
  try {
    res.status(201).json({ success: true, data: await accounts.createByAdmin(req.user, req.body) });
  } catch (error) {
    next(error);
  }
};

exports.listPartnerRequests = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await accounts.listPending({ status: req.query.status || 'pending' }) });
  } catch (error) {
    next(error);
  }
};

exports.decidePartner = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await accounts.decide(req.user, req.params.id, req.body) });
  } catch (error) {
    next(error);
  }
};

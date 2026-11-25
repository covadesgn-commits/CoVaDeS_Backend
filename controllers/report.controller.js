const reportService = require('../services/report.service');

// @desc    Create waste report
// @route   POST /api/reports
// @access  Private (Citizen)
exports.createReport = async (req, res, next) => {
  try {
    const baseUrl = process.env.PUBLIC_BACKEND_URL || (req.get('host') ? `${req.protocol}://${req.get('host')}` : '');
    const report = await reportService.createReport(
      { ...req.body, citizen: req.user.id, baseUrl },
      req.files
    );
    res.status(201).json({
      success: true,
      data: report
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get citizen reports
// @route   GET /api/reports/my-reports
// @access  Private (Citizen)
exports.getMyReports = async (req, res, next) => {
  try {
    const reports = await reportService.getCitizenReports(req.user.id, req.query);
    res.status(200).json({
      success: true,
      count: reports.length,
      data: reports
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get report by ID
// @route   GET /api/reports/:id
// @access  Private
exports.getReport = async (req, res, next) => {
  try {
    const report = await reportService.getReportById(req.params.id, req.user.id);
    res.status(200).json({
      success: true,
      data: report
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update report status (PME)
// @route   PUT /api/reports/:id/status
// @access  Private (PME)
exports.updateStatus = async (req, res, next) => {
  try {
    const { status, notes } = req.body;
    const report = await reportService.updateReportStatus(
      req.params.id,
      req.user.id,
      status,
      notes
    );
    res.status(200).json({
      success: true,
      data: report
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Assign collector
// @route   PUT /api/reports/:id/assign-collector
// @access  Private (PME)
exports.assignCollector = async (req, res, next) => {
  try {
    const { collectorId } = req.body;
    const report = await reportService.assignCollector(
      req.params.id,
      req.user.id,
      collectorId
    );
    res.status(200).json({
      success: true,
      data: report
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get PME reports
// @route   GET /api/reports/pme
// @access  Private (PME)
exports.getPMEReports = async (req, res, next) => {
  try {
    const reports = await reportService.getPMEReports(req.user.id, req.query);
    res.status(200).json({
      success: true,
      count: reports.length,
      data: reports
    });
  } catch (error) {
    next(error);
  }
};


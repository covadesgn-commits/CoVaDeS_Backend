const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth.middleware');
const { pmeContext, can } = require('../middleware/pme.middleware');
const upload = require('../middleware/upload.middleware');
const field = require('../controllers/field.controller');

// API terrain (application mobile et page web « Mes missions ») : agents de PME connectés avec leur propre compte
router.use(protect);
router.use(authorize('pme', 'admin'));
router.use(pmeContext);
router.use(can('field.missions'));

router.get('/me', field.me);
router.get('/missions', field.listMissions);
router.get('/missions/:id', field.getMission);
router.post('/missions/:id/status', field.missionStatus);
router.post('/missions/:id/photos', upload.array('photos', 5), field.addPhotos);
router.post('/sync', field.sync);
router.post('/incidents', can('incidents.report'), require('../controllers/pmeAdvanced.controller').createIncident);

module.exports = router;

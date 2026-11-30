// Destinataires des alertes de la mairie : agents actifs de la commune dont le profil a la permission utile
// et qui n'ont pas désactivé ce type d'alerte dans leurs préférences.
const User = require('../models/User.model');
const { permissionsFor } = require('../config/mairiePermissions');
const { communeMatch } = require('./commune');
const { createNotification } = require('./notifications');

const PREFS = ['newCases', 'urgentCases', 'actorResponses', 'inspections', 'campaigns', 'partnerRequests'];

async function mairieRecipients(commune, permission, pref) {
  if (!commune) return [];
  const staff = await User.find({ role: 'mairie', isActive: true, 'mairieInfo.commune': communeMatch(commune) }).select('_id role mairieInfo');
  return staff.filter((u) => (!permission || permissionsFor(u).includes(permission)) && u.mairieInfo?.notificationPrefs?.[pref] !== false);
}

async function notifyMairie(commune, { permission, pref, title, message, entity = null, priority = 'medium', url = null, except = null }) {
  const recipients = await mairieRecipients(commune, permission, pref);
  await Promise.all(
    recipients
      .filter((u) => !except || String(u._id) !== String(except))
      .map((u) => createNotification(u._id, 'system_alert', title, message, entity, priority, url))
  );
}

module.exports = { PREFS, mairieRecipients, notifyMairie };

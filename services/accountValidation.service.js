const mongoose = require('mongoose');
const User = require('../models/User.model');
const AuditLog = require('../models/AuditLog.model');
const { communeMatch } = require('../utils/commune');
const { createNotification } = require('../utils/notifications');
const { sendNotification } = require('../utils/sms');

const PARTNER_ROLES = ['pme', 'ztt', 'factory'];
const ROLE_LABELS = { pme: 'PME', ztt: 'ZTT', factory: 'usine' };

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

// Comptes partenaires en attente. La mairie ne voit que ceux de sa commune.
exports.listPending = async ({ commune = null, status = 'pending' } = {}) => {
  const query = { role: { $in: PARTNER_ROLES }, accountStatus: status };
  if (commune) query['location.commune'] = communeMatch(commune);
  return User.find(query)
    .select('name phone email role location pmeInfo.businessName zttInfo.centerName factoryInfo.factoryName isPhoneVerified accountStatus validation createdAt')
    .sort({ createdAt: 1 })
    .lean();
};

// Valide ou refuse un compte partenaire. `commune` restreint la décision au territoire d'une mairie.
exports.decide = async (actor, userId, { decision, reason }, { commune = null } = {}) => {
  if (!mongoose.isValidObjectId(userId)) throw httpError(404, 'Compte introuvable.');
  if (!['approve', 'reject'].includes(decision)) throw httpError(400, 'Décision inconnue.');
  const text = String(reason ?? '').trim();
  if (decision === 'reject' && text.length < 3) throw httpError(400, 'Le motif du refus est obligatoire.');

  const query = { _id: userId, role: { $in: PARTNER_ROLES } };
  if (commune) query['location.commune'] = communeMatch(commune);
  const user = await User.findOne(query);
  if (!user) throw httpError(404, commune ? 'Compte introuvable dans votre commune.' : 'Compte introuvable.');
  if (user.accountStatus !== 'pending') throw httpError(400, 'Ce compte a déjà fait l’objet d’une décision.');
  if (decision === 'approve' && !user.isPhoneVerified) throw httpError(400, 'Le numéro de téléphone de ce compte n’a pas encore été vérifié.');

  user.accountStatus = decision === 'approve' ? 'active' : 'rejected';
  user.validation = { decision, reason: text || undefined, by: actor._id, byName: actor.name, byRole: actor.role, at: new Date() };
  await user.save();

  await AuditLog.create({
    commune: user.location?.commune,
    user: actor._id,
    userName: actor.name,
    action: decision === 'approve' ? 'account.approve' : 'account.reject',
    entityType: 'user',
    entityId: user._id,
    entityLabel: `${user.name} (${ROLE_LABELS[user.role]})`,
    reason: text || undefined,
  });

  const message = decision === 'approve'
    ? 'Votre compte CoVaDeS est validé. Vous pouvez vous connecter.'
    : `Votre demande de compte CoVaDeS a été refusée : ${text}`;
  await createNotification(user._id, 'system_alert', decision === 'approve' ? 'Compte validé' : 'Compte refusé', message, null, 'high');
  await sendNotification(user.phone, `CoVaDeS : ${message}`);

  return User.findById(user._id).select('name phone role accountStatus validation location').lean();
};

// Création d'un compte par l'administration (seul moyen de créer un compte mairie ou administrateur)
exports.createByAdmin = async (actor, body) => {
  const { name, phone, password, role } = body;
  const allowed = ['citizen', 'pme', 'ztt', 'factory', 'mairie', 'admin'];
  if (!allowed.includes(role)) throw httpError(400, 'Rôle inconnu.');
  if (!String(name ?? '').trim()) throw httpError(400, 'Le nom est obligatoire.');
  if (!/^\+224\d{9}$/.test(String(phone ?? '').trim())) throw httpError(400, 'Le numéro doit être au format +224 suivi de 9 chiffres.');
  if (!password || password.length < 8) throw httpError(400, 'Le mot de passe doit contenir au moins 8 caractères.');
  if (role === 'mairie' && !String(body.commune ?? '').trim()) throw httpError(400, 'Indiquez la commune de la mairie.');
  if (await User.exists({ phone: phone.trim() })) throw httpError(409, 'Un compte existe déjà avec ce numéro.');

  const organisation = String(body.organisation ?? '').trim() || name.trim();
  const user = await User.create({
    name: name.trim(),
    phone: phone.trim(),
    email: body.email?.trim() || undefined,
    password,
    role,
    isPhoneVerified: true,
    accountStatus: 'active',
    validation: { decision: 'approve', by: actor._id, byName: actor.name, byRole: actor.role, at: new Date(), reason: 'Compte créé par l’administration' },
    location: { type: 'Point', coordinates: [0, 0], city: 'Conakry', commune: body.commune },
    ...(role === 'mairie' ? { mairieInfo: { commune: body.commune.trim(), profile: 'admin_communal' } } : {}),
    ...(role === 'pme' ? { pmeInfo: { businessName: organisation } } : {}),
    ...(role === 'ztt' ? { zttInfo: { centerName: organisation, commune: body.commune } } : {}),
    ...(role === 'factory' ? { factoryInfo: { factoryName: organisation } } : {}),
  });
  await AuditLog.create({ commune: body.commune, user: actor._id, userName: actor.name, action: 'user.create', entityType: 'user', entityId: user._id, entityLabel: `${user.name} (${role})` });
  return User.findById(user._id).lean();
};

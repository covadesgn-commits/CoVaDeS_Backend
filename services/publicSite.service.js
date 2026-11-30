// Site public : chiffres réels, partenaires, actualités et formulaire de contact.
// Rien n'est inventé : les chiffres et les partenaires viennent des données de la plateforme.
const fs = require('fs');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const Commune = require('../models/Commune.model');
const CitizenReport = require('../models/CitizenReport.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const Article = require('../models/Article.model');
const ContactMessage = require('../models/ContactMessage.model');
const AuditLog = require('../models/AuditLog.model');
const cloudinary = require('../config/cloudinary');
const { createNotification } = require('../utils/notifications');
const { httpError } = require('../utils/httpError');
const { principal } = require('../utils/orgAccounts');

const TREATED = ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine'];
const ACTIVE_ORG = { isActive: true, accountStatus: { $nin: ['pending', 'rejected'] } };
const norm = (v) => String(v ?? '').trim().toLowerCase();

/* ---------- Chiffres et couverture ---------- */

let statsCache = { at: 0, data: null };

exports.getStats = async () => {
  // Calcul léger mis en cache 10 minutes : la page d'accueil est la plus visitée
  if (statsCache.data && Date.now() - statsCache.at < 10 * 60 * 1000) return statsCache.data;
  const [treated, weighed, sorted, sold, zones, communes, mairies] = await Promise.all([
    CitizenReport.countDocuments({ status: { $in: TREATED } }),
    ZTTEntry.aggregate([{ $group: { _id: null, kg: { $sum: '$receivedWeight' } } }]),
    MaterialAvailable.aggregate([{ $group: { _id: null, kg: { $sum: '$quantity' } } }]),
    FactoryProduct.aggregate([{ $group: { _id: null, units: { $sum: '$sales.totalSold' } } }]),
    Zone.find({ isActive: true, assignedPME: { $ne: null } }).select('commune quartier name').lean(),
    Commune.find().select('name').lean(),
    User.find({ role: 'mairie', isActive: true }).select('mairieInfo.commune').lean(),
  ]);
  // Une commune est « couverte » si sa mairie utilise CoVaDeS et qu'au moins une zone a une PME
  const covered = communes
    .filter((c) => mairies.some((m) => norm(m.mairieInfo?.commune) === norm(c.name)) && zones.some((z) => norm(z.commune) === norm(c.name)))
    .map((c) => ({ name: c.name, quartiers: [...new Set(zones.filter((z) => norm(z.commune) === norm(c.name)).map((z) => z.quartier || z.name))].sort() }));
  const data = {
    reportsTreated: treated,
    weighedKg: Math.round(weighed[0]?.kg ?? 0),
    sortedKg: Math.round(sorted[0]?.kg ?? 0),
    productsSold: sold[0]?.units ?? 0,
    quartiers: zones.length,
    communes: covered,
  };
  statsCache = { at: Date.now(), data };
  return data;
};

exports.getPartners = async () => {
  const [mairies, communes, pmes, ztts, factories] = await Promise.all([
    User.find({ role: 'mairie', isActive: true }).select('mairieInfo.commune').lean(),
    Commune.find().select('name').lean(),
    User.find(principal('pme', ACTIVE_ORG)).select('name pmeInfo.businessName location.commune').lean(),
    User.find(principal('ztt', ACTIVE_ORG)).select('name zttInfo.centerName zttInfo.commune location.commune').lean(),
    User.find(principal('factory', ACTIVE_ORG)).select('name factoryInfo.factoryName factoryInfo.commune location.commune').lean(),
  ]);
  const names = new Set(mairies.map((m) => norm(m.mairieInfo?.commune)));
  return {
    mairies: communes.filter((c) => names.has(norm(c.name))).map((c) => ({ name: `Mairie de ${c.name}`, commune: c.name })),
    pmes: pmes.map((p) => ({ name: p.pmeInfo?.businessName || p.name, commune: p.location?.commune })),
    ztts: ztts.map((z) => ({ name: z.zttInfo?.centerName || z.name, commune: z.zttInfo?.commune || z.location?.commune })),
    factories: factories.map((f) => ({ name: f.factoryInfo?.factoryName || f.name, commune: f.factoryInfo?.commune || f.location?.commune })),
  };
};

/* ---------- Actualités (lecture publique) ---------- */

const PUBLIC_ARTICLE = 'title slug summary cover commune publishedAt authorName';

exports.listArticles = async (query = {}) => {
  const limit = Math.min(Number(query.limit) || 24, 50);
  return Article.find({ status: 'publié' }).select(PUBLIC_ARTICLE).sort({ publishedAt: -1 }).limit(limit).lean();
};

exports.getArticle = async (slug) => {
  const article = await Article.findOne({ slug: String(slug), status: 'publié' }).select(`${PUBLIC_ARTICLE} body`).lean();
  if (!article) throw httpError(404, 'Article introuvable.');
  return article;
};

/* ---------- Contact ---------- */

exports.sendContact = async (body = {}) => {
  // Champ piège invisible pour les humains : un robot le remplit, on fait comme si tout allait bien
  if (String(body.website ?? '').trim()) return { received: true };
  const name = String(body.name ?? '').trim();
  const message = String(body.message ?? '').trim();
  const phone = String(body.phone ?? '').replace(/[\s.-]/g, '');
  const email = String(body.email ?? '').trim();
  if (name.length < 2 || name.length > 100) throw httpError(400, 'Indiquez votre nom ou celui de votre structure.');
  if (message.length < 10) throw httpError(400, 'Votre message est trop court.');
  if (message.length > 2000) throw httpError(400, 'Votre message est trop long (2 000 caractères au plus).');
  if (!phone && !email) throw httpError(400, 'Laissez un numéro ou une adresse e-mail pour que nous puissions vous répondre.');
  if (phone && !/^\+?\d{8,15}$/.test(phone)) throw httpError(400, 'Numéro de téléphone invalide.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Adresse e-mail invalide.');
  const doc = await ContactMessage.create({
    name, message, phone: phone || undefined, email: email || undefined,
    profile: String(body.profile ?? '').trim().slice(0, 60) || undefined,
    commune: String(body.commune ?? '').trim().slice(0, 60) || undefined,
    subject: String(body.subject ?? '').trim().slice(0, 160) || undefined,
  });
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean();
  await Promise.all(admins.map((a) => createNotification(a._id, 'contact_message', 'Nouveau message', `${name}${doc.profile ? ` (${doc.profile})` : ''} : ${message.slice(0, 80)}${message.length > 80 ? '…' : ''}`, { type: 'other', id: doc._id }, 'medium', '/admin/messages')));
  return { received: true };
};

/* ---------- Administration : actualités ---------- */

function slugify(title) {
  return String(title).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'article';
}

async function uniqueSlug(title, exceptId) {
  const base = slugify(title);
  let slug = base;
  for (let i = 2; await Article.exists({ slug, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }); i += 1) slug = `${base}-${i}`;
  return slug;
}

async function audit(req, data) {
  await AuditLog.create({ user: req.user._id, userName: req.user.name, ...data });
}

const ARTICLE_FIELDS = ['title', 'summary', 'body', 'commune'];

function checkArticle(doc) {
  if (!doc.title || doc.title.trim().length < 5) throw httpError(400, 'Le titre doit faire au moins 5 caractères.');
  if (doc.status === 'publié' && (!doc.summary?.trim() || !doc.body?.trim())) throw httpError(400, 'Un article publié a besoin d’un résumé et d’un texte.');
}

exports.adminListArticles = async () => Article.find().sort({ updatedAt: -1 }).limit(200).lean();

exports.createArticle = async (req, body = {}) => {
  const doc = new Article({ ...Object.fromEntries(ARTICLE_FIELDS.map((f) => [f, body[f]])), author: req.user._id, authorName: req.user.name });
  checkArticle(doc);
  doc.slug = await uniqueSlug(doc.title);
  await doc.save();
  await audit(req, { action: 'article.create', entityType: 'article', entityId: doc._id, entityLabel: doc.title });
  return doc.toObject();
};

async function articleOf(id) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Article introuvable.');
  const doc = await Article.findById(id);
  if (!doc) throw httpError(404, 'Article introuvable.');
  return doc;
}

exports.updateArticle = async (req, id, body = {}) => {
  const doc = await articleOf(id);
  const titleChanged = body.title !== undefined && body.title !== doc.title;
  ARTICLE_FIELDS.filter((f) => body[f] !== undefined).forEach((f) => doc.set(f, body[f]));
  if (body.cover === null) doc.cover = undefined;
  let action = 'article.update';
  if (body.status === 'publié' && doc.status !== 'publié') {
    doc.status = 'publié';
    doc.publishedAt = new Date();
    action = 'article.publish';
  } else if (body.status === 'brouillon' && doc.status === 'publié') {
    doc.status = 'brouillon';
    action = 'article.unpublish';
  }
  checkArticle(doc);
  // L'adresse d'un article déjà publié ne change pas (liens partagés)
  if (titleChanged && !doc.publishedAt) doc.slug = await uniqueSlug(doc.title, doc._id);
  await doc.save();
  await audit(req, { action, entityType: 'article', entityId: doc._id, entityLabel: doc.title });
  return doc.toObject();
};

exports.setArticleCover = async (req, id, file) => {
  try {
    const doc = await articleOf(id);
    if (!file) throw httpError(400, 'Choisissez une image.');
    const result = await cloudinary.uploader.upload(file.path, { folder: 'covades/articles', resource_type: 'image' }).catch(() => {
      throw httpError(502, 'L’image n’a pas pu être enregistrée. Réessayez.');
    });
    doc.cover = result.secure_url;
    await doc.save();
    return doc.toObject();
  } finally {
    if (file) await fs.promises.unlink(file.path).catch(() => {});
  }
};

exports.deleteArticle = async (req, id) => {
  const doc = await articleOf(id);
  if (doc.status === 'publié') throw httpError(400, 'Retirez d’abord l’article de la publication.');
  await doc.deleteOne();
  await audit(req, { action: 'article.delete', entityType: 'article', entityId: doc._id, entityLabel: doc.title });
  return { deleted: true };
};

/* ---------- Administration : messages ---------- */

exports.listMessages = async (query = {}) => {
  const filter = query.status ? { status: query.status } : {};
  return ContactMessage.find(filter).sort({ createdAt: -1 }).limit(300).lean();
};

exports.updateMessage = async (req, id, body = {}) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Message introuvable.');
  const doc = await ContactMessage.findById(id);
  if (!doc) throw httpError(404, 'Message introuvable.');
  if (body.status !== undefined) {
    if (!['nouveau', 'en_cours', 'traité'].includes(body.status)) throw httpError(400, 'Statut inconnu.');
    doc.status = body.status;
    doc.handledBy = req.user.name;
    doc.handledAt = new Date();
  }
  if (body.notes !== undefined) doc.notes = String(body.notes).slice(0, 2000);
  await doc.save();
  await audit(req, { action: 'message.update', entityType: 'message', entityId: doc._id, entityLabel: `${doc.name} : ${doc.message.slice(0, 40)}`, after: { status: doc.status } });
  return doc.toObject();
};

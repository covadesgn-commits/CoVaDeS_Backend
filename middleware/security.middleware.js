const rateLimit = require('express-rate-limit');

// Retire les clés qui commencent par « $ » ou contiennent « . » : elles permettraient
// d'injecter des opérateurs MongoDB ($ne, $gt, $where…) dans les filtres.
function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.')) delete value[key];
      else value[key] = clean(value[key]);
    }
  }
  return value;
}

exports.sanitizeInput = (req, res, next) => {
  clean(req.body);
  clean(req.params);
  // req.query est en lecture seule sur certaines versions d'Express : on nettoie ses valeurs en place
  if (req.query) clean(req.query);
  next();
};

const message = (text) => ({ success: false, message: text });
// Limites par connexion strictes en production ; relevées en développement pour pouvoir relancer les tests
const perHour = (production) => (process.env.NODE_ENV === 'production' ? production : 300);

// Limite générale, large, pour absorber les tableaux de bord qui rafraîchissent souvent
exports.apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Trop de requêtes. Patientez une minute.'),
});

// Connexion et inscription : par adresse IP et par numéro, pour freiner la force brute
exports.authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.phone ?? '').trim()}`,
  message: message('Trop de tentatives. Réessayez dans 15 minutes.'),
});

// Codes de vérification : un code à 6 chiffres ne doit pas pouvoir être deviné en essayant tout
exports.otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.phone ?? '').trim()}`,
  message: message('Trop de demandes de code. Réessayez dans 15 minutes.'),
});

// Formulaire de contact public, contre le spam : par adresse IP, puis par expéditeur (numéro ou e-mail)
const contactByIp = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: perHour(20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Trop de messages envoyés depuis cette connexion. Réessayez dans une heure ou appelez-nous.'),
});
const contactBySender = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `contact:${String(req.body?.phone || req.body?.email || 'anonyme').replace(/\s/g, '').toLowerCase()}`,
  message: message('Nous avons bien reçu vos messages. Nous vous répondons rapidement.'),
});
exports.contactLimiter = [contactByIp, contactBySender];

// Achat express sans compte : commandes et demandes de code limitées par connexion
exports.guestOrderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: perHour(15),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Trop de commandes envoyées depuis cette connexion. Réessayez plus tard ou appelez-nous.'),
});
exports.recoveryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: perHour(6),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Trop de demandes de code. Réessayez dans une heure.'),
});

const IdempotencyRecord = require('../models/IdempotencyRecord.model');

const KEY_RE = /^[A-Za-z0-9_\-:.]{8,100}$/;
const STALE_MS = 2 * 60 * 1000; // une opération « en cours » depuis 2 min est considérée comme abandonnée

class IdempotencyError extends Error {
  constructor(statusCode, message, code) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

// Réserve la clé. Renvoie { record } pour une nouvelle opération, ou { replay } si elle a déjà été traitée.
async function reserve(userId, key, scope) {
  if (!KEY_RE.test(String(key ?? ''))) {
    throw new IdempotencyError(400, 'Identifiant d’opération invalide (8 à 100 caractères : lettres, chiffres, - _ : .).', 'IDEMPOTENCY_KEY_INVALID');
  }
  try {
    return { record: await IdempotencyRecord.create({ user: userId, key, scope }) };
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  const existing = await IdempotencyRecord.findOne({ user: userId, key }).lean();
  if (!existing) return reserve(userId, key, scope); // expirée entre-temps
  if (existing.scope !== scope) {
    throw new IdempotencyError(422, 'Cet identifiant d’opération a déjà servi pour une autre action.', 'IDEMPOTENCY_KEY_REUSED');
  }
  if (existing.state === 'pending') {
    if (Date.now() - new Date(existing.createdAt).getTime() > STALE_MS) {
      await IdempotencyRecord.deleteOne({ _id: existing._id, state: 'pending' });
      return reserve(userId, key, scope);
    }
    throw new IdempotencyError(409, 'Cette opération est déjà en cours de traitement.', 'IDEMPOTENCY_IN_PROGRESS');
  }
  return { replay: existing };
}

// Mémorise le résultat. Une erreur serveur (5xx) n'est pas mémorisée : l'opération pourra être retentée.
async function complete(record, statusCode, body) {
  if (statusCode >= 500) return IdempotencyRecord.deleteOne({ _id: record._id });
  return IdempotencyRecord.updateOne({ _id: record._id }, { $set: { state: 'done', statusCode, body } });
}

async function release(record) {
  return IdempotencyRecord.deleteOne({ _id: record._id });
}

// Middleware : toute requête d'écriture portant l'en-tête « Idempotency-Key » n'est exécutée qu'une fois ;
// les envois suivants reçoivent la même réponse (en-tête « Idempotent-Replayed: true »). Web et application.
async function idempotencyMiddleware(req, res, next) {
  const key = req.get('Idempotency-Key');
  if (!key || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const scope = `${req.method} ${req.originalUrl.split('?')[0]}`;
  let reservation;
  try {
    reservation = await reserve(req.user._id, key, scope);
  } catch (error) {
    if (error instanceof IdempotencyError) return res.status(error.statusCode).json({ success: false, code: error.code, message: error.message });
    return next(error);
  }
  if (reservation.replay) {
    res.set('Idempotent-Replayed', 'true');
    return res.status(reservation.replay.statusCode).json(reservation.replay.body);
  }
  let stored = false;
  const json = res.json.bind(res);
  res.json = (body) => {
    stored = true;
    complete(reservation.record, res.statusCode, body).catch(() => {});
    return json(body);
  };
  // Réponse terminée sans JSON ou connexion coupée : on libère la clé pour permettre un nouvel essai
  const releaseIfNotStored = () => {
    if (!stored) release(reservation.record).catch(() => {});
  };
  res.on('finish', releaseIfNotStored);
  res.on('close', releaseIfNotStored);
  return next();
}

module.exports = { reserve, complete, release, idempotencyMiddleware, IdempotencyError };

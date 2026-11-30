// Gestionnaire d'erreurs : toujours un message en français, compréhensible par l'utilisateur.
// Le détail technique reste dans les journaux du serveur (et dans « detail » en développement), jamais dans le message.

// Base de données ou réseau injoignable (coupure Internet, DNS, Atlas indisponible)
const UNAVAILABLE = /EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|getaddrinfo|buffering timed out|Server selection timed out|connection .* closed|Topology is closed/i;
const DB_ERRORS = ['MongoNetworkError', 'MongoServerSelectionError', 'MongoNetworkTimeoutError', 'MongoTopologyClosedError'];

const FIELD_LABELS = { phone: 'Ce numéro de téléphone', email: 'Cette adresse e-mail', code: 'Ce code', name: 'Ce nom', ref: 'Cette référence', slug: 'Cette adresse' };
const FEMININE = ['email', 'ref', 'slug'];

function translate(err) {
  if (DB_ERRORS.includes(err.name) || UNAVAILABLE.test(String(err.message))) {
    return { statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Le service est momentanément injoignable. Vérifiez votre connexion et réessayez dans un instant.' };
  }
  if (err.name === 'CastError') return { statusCode: 404, message: 'Élément introuvable.' };
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue ?? err.keyPattern ?? {})[0];
    return { statusCode: 409, message: `${FIELD_LABELS[field] ?? 'Cette valeur'} est déjà utilisé${FEMININE.includes(field) ? 'e' : ''}.` };
  }
  if (err.name === 'ValidationError') {
    return { statusCode: 400, message: 'Certaines informations sont manquantes ou invalides.', detail: Object.values(err.errors).map((v) => v.message).join(', ') };
  }
  if (err.type === 'entity.too.large') return { statusCode: 413, message: 'Envoi trop volumineux.' };
  if (err.type === 'entity.parse.failed') return { statusCode: 400, message: 'Requête invalide.' };
  if (err.name === 'MulterError') return { statusCode: 400, message: err.code === 'LIMIT_FILE_SIZE' ? 'Photo trop lourde (5 Mo au plus).' : 'Fichier refusé.' };
  if (err.message === 'Only image files are allowed') return { statusCode: 400, message: 'Seules les images sont acceptées.' };
  return null;
}

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const known = translate(err);
  const status = known?.statusCode ?? err.statusCode ?? 500;
  // Erreur métier volontaire (httpError) : son message est déjà rédigé pour l'utilisateur
  const businessMessage = err.statusCode && err.statusCode < 500 ? err.message : null;
  const ownServerMessage = err.statusCode >= 500 ? err.message : null; // ex. 502 « Les photos n'ont pas pu être enregistrées »
  const message = known?.message ?? businessMessage ?? ownServerMessage ?? 'Une erreur est survenue. Réessayez dans un instant.';

  if (status >= 500) console.error(`[${req.method} ${req.originalUrl}]`, err);

  const code = known?.code ?? (typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code) ? err.code : undefined);
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
    ...(process.env.NODE_ENV === 'development' && (known?.detail || (status >= 500 && !ownServerMessage)) ? { detail: known?.detail ?? err.message } : {}),
  });
};

module.exports = { errorHandler };

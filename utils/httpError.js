// Erreur métier avec code HTTP : le gestionnaire d'erreurs renvoie ce code et le message tel quel.
function httpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

module.exports = { httpError };

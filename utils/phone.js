/**
 * Construit une requête MongoDB tolérante aux formats de numéros guinéens (+224, 224, 00224, local).
 */
function buildPhoneQuery(rawPhone) {
  const cleanId = String(rawPhone || '').trim();
  const digitsOnly = cleanId.replace(/\D/g, '');
  const nationalNumber = digitsOnly.startsWith('224') && digitsOnly.length > 3
    ? digitsOnly.slice(3)
    : digitsOnly;

  const candidates = Array.from(new Set([
    cleanId,
    cleanId.replace(/\s+/g, ''),
    digitsOnly,
    nationalNumber,
    nationalNumber ? `+224${nationalNumber}` : '',
    nationalNumber ? `00224${nationalNumber}` : '',
    nationalNumber ? `224${nationalNumber}` : ''
  ].filter(Boolean)));

  return { $or: candidates.map(phone => ({ phone })) };
}

module.exports = { buildPhoneQuery };

function communeMatch(commune) {
  const escaped = String(commune).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}$`, 'i');
}

function reportFilter(commune) {
  return commune ? { 'location.commune': communeMatch(commune) } : {};
}

function zoneFilter(commune, extra = {}) {
  return commune ? { isActive: true, commune: communeMatch(commune), ...extra } : { isActive: true, ...extra };
}

module.exports = { communeMatch, reportFilter, zoneFilter };

/**
 * Répertoire géographique officiel des villes et communes de Guinée.
 * Miroir côté serveur de `lib/core/constants/guinea_geography.dart` (mobile).
 *
 * La ville ne doit jamais retomber sur Conakry pour un usager du pilote :
 * le pilote CoVaDeS est à Labé. La ville se déduit de la commune avec
 * `cityForCommune()` ; à défaut, on utilise la ville fournie, puis la
 * ville du pilote ('Labé').
 */
'use strict';

const citiesAndCommunes = {
  Conakry: [
    'Kaloum',
    'Dixinn',
    'Matam',
    'Matoto',
    'Ratoma',
    'Kassa',
    'Gbessia',
    'Tombolia',
    'Lambanyi',
    'Sonfonia',
    'Kagbelen',
    'Sanoyah',
  ],
  Kindia: ['Kindia Centre', 'Coyah', 'Dubréka', 'Forécariah', 'Télimélé'],
  'Boké': ['Boké Centre', 'Boffa', 'Fria', 'Gaoual', 'Koundara'],
  Mamou: ['Mamou Centre', 'Dalaba', 'Pita'],
  'Labé': ['Labé Centre', 'Koubia', 'Lélouma', 'Mali', 'Tougué'],
  Faranah: ['Faranah Centre', 'Dabola', 'Dinguiraye', 'Kissidougou'],
  Kankan: ['Kankan Centre', 'Kérouané', 'Kouroussa', 'Mandiana', 'Siguiri'],
  'Nzérékoré': [
    'Nzérékoré Centre',
    'Beyla',
    'Guéckédou',
    'Lola',
    'Macenta',
    'Yomou',
  ],
};

/** Ville et commune par défaut du pilote CoVaDeS (Labé). */
const defaultCity = 'Labé';
const defaultCommune = 'Labé Centre';

/** Liste des villes connues. */
const cities = Object.keys(citiesAndCommunes);

/** Communes d'une ville, ou [] si inconnue. */
function getCommunesForCity(city) {
  return citiesAndCommunes[city] ? [...citiesAndCommunes[city]] : [];
}

/** Ville d'une commune (recherche inverse), ou null si inconnue. */
function cityForCommune(commune) {
  if (!commune || typeof commune !== 'string') return null;
  const wanted = commune.trim().toLowerCase();
  for (const [city, communes] of Object.entries(citiesAndCommunes)) {
    for (const c of communes) {
      if (c.toLowerCase() === wanted) return city;
    }
  }
  return null;
}

/** Ville d'une commune, ou la ville du pilote si la commune est inconnue. */
function cityForCommuneOrDefault(commune) {
  return cityForCommune(commune) || defaultCity;
}

module.exports = {
  citiesAndCommunes,
  defaultCity,
  defaultCommune,
  cities,
  getCommunesForCity,
  cityForCommune,
  cityForCommuneOrDefault,
};

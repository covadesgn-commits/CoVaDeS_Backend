// Test unitaire pur (sans base de données) du répertoire géographique.
// Correctif V2 blocage 11 : la ville d'une prestation se déduit de la commune.
const {
  citiesAndCommunes,
  cityForCommune,
  cityForCommuneOrDefault,
  defaultCity,
  defaultCommune,
  getCommunesForCity,
} = require('../utils/guineaGeography');

describe('GuineaGeography (serveur)', () => {
  test('Labé Centre -> Labé (cas du pilote)', () => {
    expect(cityForCommune('Labé Centre')).toBe('Labé');
  });

  test('communes de Conakry -> Conakry', () => {
    expect(cityForCommune('Kaloum')).toBe('Conakry');
    expect(cityForCommune('Ratoma')).toBe('Conakry');
  });

  test('recherche insensible à la casse et aux espaces', () => {
    expect(cityForCommune('  labé centre ')).toBe('Labé');
  });

  test('commune inconnue -> null, avec défaut pilote Labé', () => {
    expect(cityForCommune('Hafia')).toBeNull();
    expect(cityForCommune('Inconnue')).toBeNull();
    expect(cityForCommune(null)).toBeNull();
    expect(cityForCommuneOrDefault('Hafia')).toBe('Labé');
    expect(defaultCity).toBe('Labé');
    expect(defaultCommune).toBe('Labé Centre');
  });

  test('répertoire complet : 8 villes, Labé contient ses 5 communes', () => {
    expect(Object.keys(citiesAndCommunes)).toHaveLength(8);
    expect(getCommunesForCity('Labé')).toEqual([
      'Labé Centre',
      'Koubia',
      'Lélouma',
      'Mali',
      'Tougué',
    ]);
    expect(getCommunesForCity('Inconnue')).toEqual([]);
  });
});

const mongoose = require('mongoose');
const { httpError } = require('../utils/httpError');
const FactoryProduct = require('../models/FactoryProduct.model');

// Catalogue public de la marketplace. Un produit n'y figure que si :
//  - son annonce a été validée par CoVaDeS (listing.status = publiée) ;
//  - il est en vente et a un stock réellement disponible (RG-U11).
const VISIBLE = { isPublished: true, 'listing.status': 'publiée', isAvailable: { $ne: false }, stock: { $gt: 0 } };

// Seuls les champs utiles à l'acheteur sortent : ni contrôle qualité, ni rebuts, ni chiffre d'affaires
const PUBLIC_FIELDS = 'name description images price currency stock unit dimensions weightKg category materials ref factory rating sales.totalSold publishedDate';
const FACTORY_FIELDS = 'name factoryInfo.factoryName factoryInfo.commune location.commune';
const SORTS = { recent: { publishedDate: -1, createdAt: -1 }, prix_asc: { price: 1 }, prix_desc: { price: -1 }, ventes: { 'sales.totalSold': -1 } };

function escapeRegex(value) {
  return String(value).trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildQuery(filters = {}) {
  const query = { ...VISIBLE };
  if (filters.category) query.category = String(filters.category);
  if (filters.material) query.materials = String(filters.material);
  if (filters.factory && mongoose.isValidObjectId(filters.factory)) query.factory = filters.factory;
  const min = Number(filters.minPrice);
  const max = Number(filters.maxPrice);
  if (min > 0 || max > 0) query.price = { ...(min > 0 ? { $gte: min } : {}), ...(max > 0 ? { $lte: max } : {}) };
  const search = filters.search || filters.q;
  if (search && String(search).trim()) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ name: pattern }, { description: pattern }];
  }
  return query;
}

exports.getProducts = async (filters = {}) =>
  FactoryProduct.find(buildQuery(filters))
    .select(PUBLIC_FIELDS)
    .populate('factory', FACTORY_FIELDS)
    .sort(SORTS[filters.sort] ?? SORTS.recent)
    .limit(200)
    .lean();

exports.getProductById = async (productId) => {
  if (!mongoose.isValidObjectId(productId)) throw httpError(404, 'Produit introuvable.');
  const product = await FactoryProduct.findOne({ _id: productId, ...VISIBLE }).select(PUBLIC_FIELDS).populate('factory', FACTORY_FIELDS).lean();
  if (!product) throw httpError(404, 'Ce produit n’est plus en vente.');
  // Autres produits de la même usine, pour la fiche produit
  const related = await FactoryProduct.find({ ...VISIBLE, factory: product.factory._id, _id: { $ne: product._id } }).select('name images price unit').limit(4).lean();
  return { ...product, related };
};

exports.getCategories = async () => FactoryProduct.distinct('category', VISIBLE);

exports.getProductsByFactory = async (factoryId) => exports.getProducts({ factory: factoryId });

exports.searchProducts = async (searchTerm, filters = {}) => exports.getProducts({ ...filters, search: searchTerm });

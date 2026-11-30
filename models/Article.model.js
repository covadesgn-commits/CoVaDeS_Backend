const mongoose = require('mongoose');

// Actualité du site public, rédigée et publiée par l'administration CoVaDeS.
// Le texte est stocké en clair (paragraphes séparés par une ligne vide) : aucun HTML n'est accepté.
const articleSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, unique: true },
  summary: { type: String, trim: true, maxlength: 300 },
  body: { type: String, trim: true, maxlength: 20000 },
  cover: String,
  commune: { type: String, trim: true },
  status: { type: String, enum: ['brouillon', 'publié'], default: 'brouillon', index: true },
  publishedAt: Date,
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  authorName: String
}, { timestamps: true });

articleSchema.index({ status: 1, publishedAt: -1 });

module.exports = mongoose.model('Article', articleSchema);

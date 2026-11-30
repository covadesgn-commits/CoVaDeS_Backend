const service = require('../services/publicSite.service');

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

exports.stats = handle(() => service.getStats());
exports.partners = handle(() => service.getPartners());
exports.listArticles = handle((req) => service.listArticles(req.query));
exports.getArticle = handle((req) => service.getArticle(req.params.slug));
exports.contact = handle((req) => service.sendContact(req.body), 201);

exports.adminListArticles = handle(() => service.adminListArticles());
exports.createArticle = handle((req) => service.createArticle(req, req.body), 201);
exports.updateArticle = handle((req) => service.updateArticle(req, req.params.id, req.body));
exports.setArticleCover = handle((req) => service.setArticleCover(req, req.params.id, req.file));
exports.deleteArticle = handle((req) => service.deleteArticle(req, req.params.id));
exports.listMessages = handle((req) => service.listMessages(req.query));
exports.updateMessage = handle((req) => service.updateMessage(req, req.params.id, req.body));

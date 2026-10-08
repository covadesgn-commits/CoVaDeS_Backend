// Error handler middleware
const errorHandler = (err, req, res, next) => {
  let error = { ...err };
  error.message = err.message;

  // Safe logging (avoid printing sensitive tokens/passwords)
  console.error(`[API Error] ${err.name || 'Error'} on ${req.method} ${req.originalUrl}: ${err.message}`);

  // MongoDB connection & network timeouts
  if (err.name === 'MongoServerSelectionError' || 
      err.name === 'MongoNetworkError' || 
      err.name === 'MongooseServerSelectionError' ||
      err.message?.includes('buffering timed out')) {
    return res.status(503).json({
      success: false,
      message: 'La base de données CoVaDeS est temporairement inaccessible. Veuillez réessayer dans un instant.'
    });
  }

  // Mongoose bad ObjectId
  if (err.name === 'CastError') {
    const message = 'Ressource introuvable';
    error = { message, statusCode: 404 };
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'champ';
    const message = `Ce ${field} est déjà utilisé.`;
    error = { message, statusCode: 400 };
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map(val => val.message).join(', ');
    error = { message, statusCode: 400 };
  }

  res.status(error.statusCode || 500).json({
    success: false,
    message: error.message || 'Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
};

module.exports = { errorHandler };


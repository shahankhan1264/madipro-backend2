// 404 handler - for routes that don't exist
const notFound = (req, res, next) => {
  const error = new Error(`Route not found - ${req.originalUrl}`);
  res.status(404);
  next(error);
};

// Central error handler - catches errors passed via next(error) or thrown in async routes
const errorHandler = (err, req, res, next) => {
  let statusCode = res.statusCode === 200 ? 500 : res.statusCode;
  let message = err.message || "Server Error";

  // errors that carry their own 4xx status (bad JSON body, rejected upload...) are the client's fault
  const own = err.statusCode || err.status;
  if (Number.isInteger(own) && own >= 400 && own < 500) statusCode = own;

  // Multer: file too large, too many files, unexpected field
  if (err.name === "MulterError") {
    statusCode = 400;
    message = err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 5MB)" : err.message;
  }
  if (err.type === "entity.parse.failed") message = "Invalid JSON in request body";

  // Mongoose bad ObjectId
  if (err.name === "CastError" && err.kind === "ObjectId") {
    statusCode = 404;
    message = "Resource not found";
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    statusCode = 400;
    const field = Object.keys(err.keyValue || {})[0];
    message = `Duplicate value for field: ${field}`;
  }

  // Mongoose validation error
  if (err.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(err.errors)
      .map((val) => val.message)
      .join(", ");
  }

  // production: never show internal details (SQL errors, file paths...) for server faults - log them instead
  if (statusCode >= 500 && process.env.NODE_ENV === "production") {
    console.error(`${req.method} ${req.originalUrl} failed:`, err);
    message = "Something went wrong. Please try again later.";
  }

  res.status(statusCode).json({
    success: false,
    message,
    stack: process.env.NODE_ENV === "production" ? undefined : err.stack,
  });
};

module.exports = { notFound, errorHandler };

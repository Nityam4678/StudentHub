module.exports = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  let status = error.status || 500;
  let message = status === 500 ? 'Internal server error' : error.message;

  if (error.name === 'ValidationError' || error.name === 'CastError') {
    status = 400;
    message = error.message;
  } else if (error.code === 11000) {
    status = 409;
    message = 'A student with that email already exists';
  }

  if (status === 500) {
    console.error(error);
  }

  return res.status(status).json({
    success: false,
    message
  });
};

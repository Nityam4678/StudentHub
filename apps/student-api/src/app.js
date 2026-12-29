const express = require('express');
const mongoose = require('mongoose');
const createStudentRouter = require('./routes/studentRoutes');
const errorHandler = require('./middleware/errorHandler');

function createApp({
  Student = require('./models/Student'),
  isDatabaseConnected = () => mongoose.connection.readyState === 1
} = {}) {
  const app = express();

  app.use(express.json());

  app.get('/health', (req, res) => {
    const connected = isDatabaseConnected();

    res.status(connected ? 200 : 503).json({
      success: connected,
      message: connected ? 'Student API is healthy' : 'Database is unavailable',
      data: { database: connected ? 'connected' : 'disconnected' }
    });
  });

  app.use('/api/students', createStudentRouter(Student));
  app.use((req, res, next) => {
    const error = new Error('Route not found');
    error.status = 404;
    next(error);
  });
  app.use(errorHandler);

  return app;
}

module.exports = createApp;

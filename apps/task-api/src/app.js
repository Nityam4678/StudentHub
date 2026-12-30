const express = require('express');
const mongoose = require('mongoose');
const createTaskRouter = require('./routes/taskRoutes');
const errorHandler = require('./middleware/errorHandler');
const { metricsHandler, requestMetrics } = require('./metrics');

function createApp({
  Task = require('./models/Task'),
  isDatabaseConnected = () => mongoose.connection.readyState === 1
} = {}) {
  const app = express();

  app.use(requestMetrics);
  app.use(express.json());

  app.get('/health', (req, res) => {
    const connected = isDatabaseConnected();

    res.status(connected ? 200 : 503).json({
      success: connected,
      message: connected ? 'Task API is healthy' : 'Database is unavailable',
      data: { database: connected ? 'connected' : 'disconnected' }
    });
  });

  app.get('/metrics', metricsHandler);
  app.use('/api/tasks', createTaskRouter(Task));
  app.use((req, res, next) => {
    const error = new Error('Route not found');
    error.status = 404;
    next(error);
  });
  app.use(errorHandler);

  return app;
}

module.exports = createApp;

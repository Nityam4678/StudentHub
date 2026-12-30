const client = require('@prometheus-io/client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const requestCount = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of completed HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

const requestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of completed HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register]
});

function requestMetrics(req, res, next) {
  if (req.path === '/metrics' || req.path === '/metrics/') {
    return next();
  }

  const startedAt = process.hrtime.bigint();
  res.once('finish', () => {
    const route = req.route ? `${req.baseUrl}${req.route.path}` : 'unmatched';
    const labels = {
      method: req.method,
      route,
      status_code: String(res.statusCode)
    };
    const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1e9;

    requestCount.inc(labels);
    requestDuration.observe(labels, durationSeconds);
  });

  next();
}

async function metricsHandler(req, res, next) {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (error) {
    next(error);
  }
}

module.exports = { metricsHandler, requestMetrics };

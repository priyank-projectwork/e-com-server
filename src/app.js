const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const healthRoutes = require('./features/health/health.routes');
const productRoutes = require('./features/products/products.routes');
const { metricsMiddleware, metricsHandler } = require('./shared/metrics');

const app = express();

// Standard Middlewares
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Prometheus Metrics Middleware
app.use(metricsMiddleware);

// HTTP Request Logger (in development environment)
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Prometheus Metrics Endpoint
app.get('/metrics', metricsHandler);

// Health Check Feature Routes (/health and /api/health)
app.use(healthRoutes);

// Products Feature Routes (/api/products)
app.use('/api/products', productRoutes);

// 404 Handler for undefined routes
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Resource not found: ${req.method} ${req.originalUrl}`
  });
});

// Centralized Error Handling Middleware
app.use((err, req, res, next) => {
  console.error('[Server Error]', err);
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

module.exports = app;

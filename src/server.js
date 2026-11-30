const cluster = require('node:cluster');
const dotenv = require('dotenv');
dotenv.config();

const app = require('./app');
const { connectDB, connectRedis, disconnectRedis } = require('./bootstrap');

const PORT = process.env.PORT || 4000;
const WORKERS = process.env.WORKERS ? parseInt(process.env.WORKERS, 10) : 2;

// Connect to MongoDB & Redis, then start HTTP server
const startServer = async () => {
  await connectDB();
  await connectRedis();

  const server = app.listen(PORT, '0.0.0.0', 4096, () => {
    console.log(`[Server] Worker ${process.pid} is running in ${process.env.NODE_ENV || 'development'} mode on http://localhost:${PORT}`);
    console.log(`[Server] Products API available at http://localhost:${PORT}/api/products`);
  });

  // Keep-alive and timeout configuration to eliminate EOF / connection resets under high concurrency:
  // 1. keepAliveTimeout (65s): MUST be strictly higher than upstream Nginx keepalive timeout (default 60s)
  //    so Nginx closes idle sockets before Node does, preventing race conditions where Node closes the socket mid-flight.
  server.keepAliveTimeout = 65000;

  // 2. headersTimeout (66s): Node.js requires headersTimeout > keepAliveTimeout to prevent slowloris and premature connection drops.
  server.headersTimeout = 66000;

  // 3. requestTimeout (30s): Terminates hanging/stalled client requests to release event loop resources and descriptors.
  server.requestTimeout = 30000;

  // 4. maxConnections = 0: don't cap concurrent connections
  server.maxConnections = 0;

  // Graceful shutdown handling
  const shutdown = (signal) => {
    console.log(`\n[Server Worker ${process.pid}] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      console.log(`[Server Worker ${process.pid}] HTTP server closed.`);
      await disconnectRedis();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

if (cluster.isPrimary && WORKERS > 1) {
  console.log(`[Master ${process.pid}] Spawning ${WORKERS} cluster workers...`);
  for (let i = 0; i < WORKERS; i++) {
    cluster.fork();
  }
  cluster.on('exit', (worker, code, signal) => {
    console.log(`[Master] Worker ${worker.process.pid} exited (${signal || code}). Respawning...`);
    cluster.fork();
  });
} else {
  startServer();
}

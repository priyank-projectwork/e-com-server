const { createClient } = require('redis');

let reconnectAttempt = 0;
let downSince = null;

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

const redisClient = createClient({
  url: redisUrl,
  disableOfflineQueue: true, // Fail fast if Redis is down rather than holding commands in memory
  socket: {
    connectTimeout: 2000,
    reconnectStrategy: (retries) => {
      reconnectAttempt = retries + 1;
      downSince = downSince || Date.now();
      const delay = Math.min(retries * 200, 5000);
      if (reconnectAttempt === 1 || reconnectAttempt % 10 === 0) {
        const downForSec = Math.round((Date.now() - downSince) / 1000);
        console.warn(`[Redis] Reconnecting — attempt #${reconnectAttempt}, down for ${downForSec}s, next retry in ${delay}ms`);
      }
      return delay;
    },
  },
});

redisClient.on('error', (err) => {
  if (process.env.NODE_ENV !== 'test' && reconnectAttempt <= 1) {
    console.warn(`[Redis Error] ${err.message}`);
  }
});

redisClient.on('ready', () => {
  if (downSince !== null) {
    const downForSec = Math.round((Date.now() - downSince) / 1000);
    console.log(`[Redis] Reconnected after ${downForSec}s and ${reconnectAttempt} attempts`);
  } else {
    console.log(`[Redis] Connected successfully to ${redisUrl}`);
  }
  reconnectAttempt = 0;
  downSince = null;
});

const connectRedis = async () => {
  try {
    const connectAttempt = redisClient.connect().catch((err) => {
      console.warn(`[Redis Boot Warning] Could not connect: ${err.message}`);
    });
    // Don't block application startup for more than 2 seconds if Redis is unreachable
    await Promise.race([
      connectAttempt,
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch (err) {
    console.warn(`[Redis Boot Error] ${err.message}`);
  }
};

const disconnectRedis = async () => {
  if (redisClient.isOpen) {
    try {
      await redisClient.quit();
      console.log('[Redis] Connection closed.');
    } catch (err) {
      console.warn(`[Redis Disconnect Warning] ${err.message}`);
    }
  }
};

module.exports = {
  redisClient,
  connectRedis,
  disconnectRedis,
};

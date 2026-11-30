const connectDB = require('./database');
const { connectRedis, disconnectRedis, redisClient } = require('./redis');

module.exports = {
  connectDB,
  connectRedis,
  disconnectRedis,
  redisClient,
};

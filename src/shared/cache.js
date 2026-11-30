const { redisClient } = require('../bootstrap/redis');
const { RESP_TYPES } = require('redis');

const CALL_TIMEOUT_MS = 80; // 80ms fast circuit breaker

// Dedicated client view mapped to return raw binary Buffers for string replies
const bufferClient = redisClient.withTypeMapping({
  [RESP_TYPES.BLOB_STRING]: Buffer,
});

const withTimeout = (op) => {
  op.catch(() => {}); // Prevent unhandled rejections if timeout wins race
  return Promise.race([
    op,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Redis call timeout')), CALL_TIMEOUT_MS)
    ),
  ]);
};

/**
 * Retrieve cached raw binary Buffer from Redis (e.g. pre-gzipped response)
 * @param {string} key
 * @returns {Promise<Buffer|null>}
 */
const cacheGetBuffer = async (key) => {
  if (!redisClient.isReady) return null;
  try {
    const data = await withTimeout(bufferClient.get(key));
    return Buffer.isBuffer(data) ? data : null;
  } catch (err) {
    return null; // Graceful fail-open
  }
};

/**
 * Retrieve cached raw UTF-8 string from Redis (e.g. uncompressed JSON string)
 * @param {string} key
 * @returns {Promise<string|null>}
 */
const cacheGetString = async (key) => {
  if (!redisClient.isReady) return null;
  try {
    const data = await withTimeout(redisClient.get(key));
    return typeof data === 'string' ? data : null;
  } catch (err) {
    return null; // Graceful fail-open
  }
};

/**
 * Store binary Buffer in Redis with TTL
 * @param {string} key
 * @param {Buffer} buffer
 * @param {number} ttlSeconds
 */
const cacheSetBuffer = async (key, buffer, ttlSeconds = 300) => {
  if (!redisClient.isReady || !Buffer.isBuffer(buffer)) return;
  try {
    await withTimeout(redisClient.set(key, buffer, { EX: ttlSeconds }));
  } catch (err) {
    // Graceful fail-open
  }
};

/**
 * Store string in Redis with TTL
 * @param {string} key
 * @param {string} str
 * @param {number} ttlSeconds
 */
const cacheSetString = async (key, str, ttlSeconds = 300) => {
  if (!redisClient.isReady || typeof str !== 'string') return;
  try {
    await withTimeout(redisClient.set(key, str, { EX: ttlSeconds }));
  } catch (err) {
    // Graceful fail-open
  }
};

/**
 * Legacy JSON getter for backward compatibility
 * @param {string} key
 * @returns {Promise<any|null>} Parsed JSON or null on miss/error
 */
const cacheGet = async (key) => {
  if (!redisClient.isReady) return null;
  try {
    const data = await withTimeout(redisClient.get(key));
    return data ? JSON.parse(data) : null;
  } catch (err) {
    return null; // Graceful fail-open
  }
};

/**
 * Legacy JSON setter for backward compatibility
 * @param {string} key
 * @param {any} value
 * @param {number} ttlSeconds
 */
const cacheSet = async (key, value, ttlSeconds = 60) => {
  if (!redisClient.isReady) return;
  try {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    await withTimeout(redisClient.set(key, serialized, { EX: ttlSeconds }));
  } catch (err) {
    // Graceful fail-open
  }
};

/**
 * Invalidate cache key(s)
 * @param {string|string[]} keys
 */
const cacheDel = async (keys) => {
  if (!redisClient.isReady) return;
  try {
    await withTimeout(redisClient.del(keys));
  } catch (err) {
    // Graceful fail-open
  }
};

module.exports = {
  cacheGetBuffer,
  cacheGetString,
  cacheSetBuffer,
  cacheSetString,
  cacheGet,
  cacheSet,
  cacheDel,
};

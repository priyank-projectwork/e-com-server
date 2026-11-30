const zlib = require('zlib');
const Product = require('./products.model');
const {
  cacheGetBuffer,
  cacheGetString,
  cacheSetBuffer,
  cacheSetString,
} = require('../../shared/cache');

/**
 * @desc   Get all products with cursor-based pagination and optional filtering / text search
 * @route  GET /api/products
 * @access Public
 * @query  limit, cursor, brand, category, sub_category, out_of_stock, search
 */
const getProducts = async (req, res, next) => {
  try {
    res.setHeader('X-Served-By', require('os').hostname() + '-test-v2');

    // Backward compatibility: ignore legacy 'page' param without breaking
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const cursor = req.query.cursor ? String(req.query.cursor).trim() : null;
    const brand = req.query.brand ? req.query.brand.trim() : '';
    const category = req.query.category ? req.query.category.trim() : '';
    const sub_category = req.query.sub_category ? req.query.sub_category.trim() : '';
    const out_of_stock = req.query.out_of_stock !== undefined ? String(req.query.out_of_stock) : '';
    const searchTerm = req.query.search ? req.query.search.trim() : '';

    // Deterministic Cache Key (limit + cursor + brand + category + sub_category + out_of_stock + search)
    const baseKey = `products:list:limit=${limit}:cursor=${cursor || 'start'}:brand=${brand}:category=${category}:sub_category=${sub_category}:out_of_stock=${out_of_stock}:search=${searchTerm.toLowerCase()}`;
    const brKey = `${baseKey}:br`;
    const gzipKey = `${baseKey}:gzip`;
    const jsonKey = `${baseKey}:json`;

    // Check client Accept-Encoding with Brotli prioritized over Gzip
    const acceptEncoding = req.headers['accept-encoding'] || '';
    const acceptsBr = acceptEncoding.includes('br');
    const acceptsGzip = acceptEncoding.includes('gzip');

    if (acceptsBr) {
      // 1. Check for pre-compressed Brotli buffer in Redis
      const cachedBrBuffer = await cacheGetBuffer(brKey);
      if (cachedBrBuffer) {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-BR] ${brKey}`);
        }
        res.setHeader('X-Cache', 'HIT-BR');
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(cachedBrBuffer);
      }
      // If :br key not found, check if uncompressed JSON is cached and compress with Brotli quality 4
      const cachedJsonString = await cacheGetString(jsonKey);
      if (cachedJsonString) {
        const brBuffer = zlib.brotliCompressSync(cachedJsonString, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
        });
        cacheSetBuffer(brKey, brBuffer, 300).catch(() => {});
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-JSON->BR] ${brKey}`);
        }
        res.setHeader('X-Cache', 'HIT-JSON->BR');
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(brBuffer);
      }
    } else if (acceptsGzip) {
      // 2. Check for pre-compressed Gzip buffer in Redis
      const cachedGzipBuffer = await cacheGetBuffer(gzipKey);
      if (cachedGzipBuffer) {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-GZIP] ${gzipKey}`);
        }
        res.setHeader('X-Cache', 'HIT-GZIP');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(cachedGzipBuffer);
      }
      // If :gzip key not found, check if uncompressed JSON is cached and compress with Gzip level 6
      const cachedJsonString = await cacheGetString(jsonKey);
      if (cachedJsonString) {
        const gzipBuffer = zlib.gzipSync(cachedJsonString, { level: 6 });
        cacheSetBuffer(gzipKey, gzipBuffer, 300).catch(() => {});
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-JSON->GZIP] ${gzipKey}`);
        }
        res.setHeader('X-Cache', 'HIT-JSON->GZIP');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(gzipBuffer);
      }
    } else {
      // 3. Fallback to raw uncompressed JSON string in Redis
      const cachedJsonString = await cacheGetString(jsonKey);
      if (cachedJsonString) {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-JSON] ${jsonKey}`);
        }
        res.setHeader('X-Cache', 'HIT-JSON');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(cachedJsonString);
      }
    }

    // Build MongoDB query filter
    const filter = {};

    // Cursor pagination condition: O(1) B-tree primary key seek
    if (cursor) {
      filter._id = { $gt: cursor };
    }

    if (brand) {
      filter.brand = brand;
    }

    if (category) {
      filter.category = category;
    }

    if (sub_category) {
      filter.sub_category = sub_category;
    }

    if (out_of_stock !== '') {
      filter.out_of_stock = out_of_stock === 'true';
    }

    // Full-text search using MongoDB Text Index
    if (searchTerm) {
      filter.$text = { $search: searchTerm };
    }

    const sort = searchTerm ? { score: { $meta: 'textScore' } } : { _id: 1 };

    // Total count optimization: use fast O(1) estimatedDocumentCount only when no filters/cursor/search are applied
    const hasFilter = Object.keys(filter).length > 0;
    const totalPromise = !hasFilter ? Product.estimatedDocumentCount() : null;

    // Fetch limit + 1 documents to determine hasNextPage without an extra count query
    const [rawProducts, total] = await Promise.all([
      Product.find(filter)
        .sort(sort)
        .limit(limit + 1)
        .lean(),
      totalPromise
    ]);

    const hasNextPage = rawProducts.length > limit;
    const items = hasNextPage ? rawProducts.slice(0, limit) : rawProducts;
    const nextCursor = hasNextPage && items.length > 0 ? items[items.length - 1]._id : null;

    const pagination = {
      limit,
      hasNextPage,
      nextCursor
    };

    if (total !== null && total !== undefined) {
      pagination.total = total;
    }

    const responsePayload = {
      success: true,
      pagination,
      data: items
    };

    // Serialize payload and generate pre-compressed Buffer based on client Accept-Encoding
    const jsonString = JSON.stringify(responsePayload);
    const cacheOps = [];

    // Tareeka 2: ALWAYS store :json key in Redis with 300 seconds TTL
    cacheOps.push(cacheSetString(jsonKey, jsonString, 300));

    let gzipBuffer = null;
    let brBuffer = null;

    if (acceptsBr) {
      brBuffer = zlib.brotliCompressSync(jsonString, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      });
      cacheOps.push(cacheSetBuffer(brKey, brBuffer, 300));
    } else if (acceptsGzip) {
      gzipBuffer = zlib.gzipSync(jsonString, { level: 6 });
      cacheOps.push(cacheSetBuffer(gzipKey, gzipBuffer, 300));
    }

    // Store in Redis with 300s TTL (fail-open)
    if (cacheOps.length > 0) {
      Promise.all(cacheOps).catch(() => {});
    }

    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    if (acceptsBr) {
      res.setHeader('Content-Encoding', 'br');
      return res.status(200).send(brBuffer);
    }

    if (acceptsGzip) {
      res.setHeader('Content-Encoding', 'gzip');
      return res.status(200).send(gzipBuffer);
    }

    return res.status(200).send(jsonString);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc   Get a single product by ID or PID with dual Gzip/JSON caching
 * @route  GET /api/products/:id
 * @access Public
 */
const getProductById = async (req, res, next) => {
  try {
    res.setHeader('X-Served-By', require('os').hostname());

    const { id } = req.params;

    if (!id || !id.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Product ID is required'
      });
    }

    const cleanId = id.trim();
    const baseKey = `products:single:${cleanId}`;
    const brKey = `${baseKey}:br`;
    const gzipKey = `${baseKey}:gzip`;
    const jsonKey = `${baseKey}:json`;

    // Check client Accept-Encoding with Brotli prioritized over Gzip
    const acceptEncoding = req.headers['accept-encoding'] || '';
    const acceptsBr = acceptEncoding.includes('br');
    const acceptsGzip = acceptEncoding.includes('gzip');

    if (acceptsBr) {
      // 1. Check for pre-compressed Brotli buffer in Redis
      const cachedBrBuffer = await cacheGetBuffer(brKey);
      if (cachedBrBuffer) {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-BR] ${brKey}`);
        }
        res.setHeader('X-Cache', 'HIT-BR');
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(cachedBrBuffer);
      }
      // If :br key not found, check if uncompressed JSON is cached and compress with Brotli quality 4
      const cachedJsonString = await cacheGetString(jsonKey);
      if (cachedJsonString) {
        const brBuffer = zlib.brotliCompressSync(cachedJsonString, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
        });
        cacheSetBuffer(brKey, brBuffer, 300).catch(() => {});
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-JSON->BR] ${brKey}`);
        }
        res.setHeader('X-Cache', 'HIT-JSON->BR');
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(brBuffer);
      }
    } else if (acceptsGzip) {
      // 2. Check for pre-compressed Gzip buffer in Redis
      const cachedGzipBuffer = await cacheGetBuffer(gzipKey);
      if (cachedGzipBuffer) {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-GZIP] ${gzipKey}`);
        }
        res.setHeader('X-Cache', 'HIT-GZIP');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(cachedGzipBuffer);
      }
      // If :gzip key not found, check if uncompressed JSON is cached and compress with Gzip level 6
      const cachedJsonString = await cacheGetString(jsonKey);
      if (cachedJsonString) {
        const gzipBuffer = zlib.gzipSync(cachedJsonString, { level: 6 });
        cacheSetBuffer(gzipKey, gzipBuffer, 300).catch(() => {});
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-JSON->GZIP] ${gzipKey}`);
        }
        res.setHeader('X-Cache', 'HIT-JSON->GZIP');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(gzipBuffer);
      }
    } else {
      // 3. Fallback to raw uncompressed JSON string in Redis
      const cachedJsonString = await cacheGetString(jsonKey);
      if (cachedJsonString) {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[Cache HIT-JSON] ${jsonKey}`);
        }
        res.setHeader('X-Cache', 'HIT-JSON');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.status(200).send(cachedJsonString);
      }
    }

    // Match either the UUID _id or the Flipkart pid
    const product = await Product.findOne({
      $or: [{ _id: cleanId }, { pid: cleanId }]
    }).lean();

    if (!product) {
      return res.status(404).json({
        success: false,
        message: `Product with ID '${id}' was not found`
      });
    }

    const responsePayload = {
      success: true,
      data: product
    };

    const jsonString = JSON.stringify(responsePayload);
    const cacheOps = [];

    // Tareeka 2: ALWAYS store :json key for both _id and pid
    cacheOps.push(cacheSetString(`products:single:${product._id}:json`, jsonString, 300));
    if (product.pid) {
      cacheOps.push(cacheSetString(`products:single:${product.pid}:json`, jsonString, 300));
    }

    let gzipBuffer = null;
    let brBuffer = null;

    if (acceptsBr) {
      brBuffer = zlib.brotliCompressSync(jsonString, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      });
      cacheOps.push(cacheSetBuffer(`products:single:${product._id}:br`, brBuffer, 300));
      if (product.pid) {
        cacheOps.push(cacheSetBuffer(`products:single:${product.pid}:br`, brBuffer, 300));
      }
    } else if (acceptsGzip) {
      gzipBuffer = zlib.gzipSync(jsonString, { level: 6 });
      cacheOps.push(cacheSetBuffer(`products:single:${product._id}:gzip`, gzipBuffer, 300));
      if (product.pid) {
        cacheOps.push(cacheSetBuffer(`products:single:${product.pid}:gzip`, gzipBuffer, 300));
      }
    }

    if (cacheOps.length > 0) {
      Promise.all(cacheOps).catch(() => {});
    }

    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    if (acceptsBr) {
      res.setHeader('Content-Encoding', 'br');
      return res.status(200).send(brBuffer);
    }

    if (acceptsGzip) {
      res.setHeader('Content-Encoding', 'gzip');
      return res.status(200).send(gzipBuffer);
    }

    return res.status(200).send(jsonString);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getProducts,
  getProductById
};

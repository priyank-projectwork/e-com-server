const assert = require('assert');
const zlib = require('zlib');
const dotenv = require('dotenv');
dotenv.config();

const app = require('../src/app');
const { connectDB, connectRedis, disconnectRedis } = require('../src/bootstrap');
const mongoose = require('mongoose');

async function runTests() {
  console.log('='.repeat(60));
  console.log('            STARTING API INTEGRATION TESTS                ');
  console.log('='.repeat(60));

  await connectDB();
  await connectRedis();

  // Start server on a random port
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;
  console.log(`[Test Server] Running at ${baseUrl}\n`);

  try {
    // Test 1: Health endpoint
    console.log('[Test 1] Testing GET /health');
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.strictEqual(healthRes.status, 200);
    const healthData = await healthRes.json();
    assert.strictEqual(healthData.status, 'ok');
    console.log('  ✓ /health returned 200 OK');

    // Test 2: GET /api/products (default cursor pagination)
    console.log('\n[Test 2] Testing GET /api/products (default limit=10)');
    const resProducts = await fetch(`${baseUrl}/api/products`);
    assert.strictEqual(resProducts.status, 200);
    const productsData = await resProducts.json();
    assert.strictEqual(productsData.success, true);
    assert.strictEqual(productsData.pagination.limit, 10);
    assert.strictEqual(productsData.pagination.hasNextPage, true);
    assert.ok(productsData.pagination.nextCursor, 'nextCursor must be present');
    assert.strictEqual(productsData.pagination.total, 30000);
    assert.strictEqual(productsData.pagination.page, undefined);
    assert.strictEqual(productsData.pagination.totalPages, undefined);
    assert.strictEqual(productsData.pagination.hasPrevPage, undefined);
    assert.strictEqual(productsData.data.length, 10);
    console.log(`  ✓ GET /api/products returned 10 items (nextCursor: ${productsData.pagination.nextCursor}, total: 30000)`);

    const sampleProduct = productsData.data[0];
    const sampleId = sampleProduct._id;
    const samplePid = sampleProduct.pid;
    console.log(`  ✓ Sample Product ID: ${sampleId}, PID: ${samplePid}, Title: "${sampleProduct.title}"`);

    // Test 3: GET /api/products with cursor pagination
    console.log('\n[Test 3] Testing GET /api/products with cursor and limit=5');
    const firstCursor = productsData.pagination.nextCursor;
    const resCursor = await fetch(`${baseUrl}/api/products?cursor=${firstCursor}&limit=5`);
    assert.strictEqual(resCursor.status, 200);
    const cursorData = await resCursor.json();
    assert.strictEqual(cursorData.success, true);
    assert.strictEqual(cursorData.pagination.limit, 5);
    assert.strictEqual(cursorData.pagination.hasNextPage, true);
    assert.ok(cursorData.pagination.nextCursor);
    assert.strictEqual(cursorData.data.length, 5);
    assert.strictEqual(cursorData.pagination.page, undefined);

    // Backward compatibility: old page query param is ignored without breaking
    const resLegacy = await fetch(`${baseUrl}/api/products?page=2&limit=5`);
    assert.strictEqual(resLegacy.status, 200);
    const legacyData = await resLegacy.json();
    assert.strictEqual(legacyData.success, true);
    assert.strictEqual(legacyData.data.length, 5);
    console.log('  ✓ Cursor pagination verified: limit=5, nextCursor advanced, legacy page param handled gracefully');

    // Test 4: GET /api/products/:id (by UUID _id)
    console.log(`\n[Test 4] Testing GET /api/products/${sampleId} (by _id)`);
    const resById = await fetch(`${baseUrl}/api/products/${sampleId}`);
    assert.strictEqual(resById.status, 200);
    const byIdData = await resById.json();
    assert.strictEqual(byIdData.success, true);
    assert.strictEqual(byIdData.data._id, sampleId);
    console.log(`  ✓ Successfully fetched product by _id: "${byIdData.data.title}"`);

    // Test 5: GET /api/products/:id (by Flipkart PID)
    if (samplePid) {
      console.log(`\n[Test 5] Testing GET /api/products/${samplePid} (by pid)`);
      const resByPid = await fetch(`${baseUrl}/api/products/${samplePid}`);
      assert.strictEqual(resByPid.status, 200);
      const byPidData = await resByPid.json();
      assert.strictEqual(byPidData.success, true);
      assert.strictEqual(byPidData.data.pid, samplePid);
      console.log(`  ✓ Successfully fetched product by pid: "${byPidData.data.title}"`);
    }

    // Test 6: GET /api/products/:id (not found 404)
    console.log('\n[Test 6] Testing GET /api/products/non-existent-id-99999');
    const resNotFound = await fetch(`${baseUrl}/api/products/non-existent-id-99999`);
    assert.strictEqual(resNotFound.status, 404);
    const notFoundData = await resNotFound.json();
    assert.strictEqual(notFoundData.success, false);
    console.log('  ✓ Correctly returned 404 for non-existent product ID');

    // Test 7: GET /api/products with brand filter
    console.log('\n[Test 7] Testing GET /api/products?brand=York');
    const resBrand = await fetch(`${baseUrl}/api/products?brand=York&limit=3`);
    assert.strictEqual(resBrand.status, 200);
    const brandData = await resBrand.json();
    assert.strictEqual(brandData.success, true);
    assert.strictEqual(brandData.pagination.limit, 3);
    assert.strictEqual(brandData.pagination.hasNextPage, true);
    assert.strictEqual(brandData.data.length, 3);
    brandData.data.forEach((p) => {
      assert.strictEqual(p.brand.toLowerCase(), 'york');
    });
    console.log(`  ✓ Brand filter verified. Returned ${brandData.data.length} products for brand 'York'`);

    // Test 8: Full-text search via MongoDB Text Index
    console.log('\n[Test 8] Testing GET /api/products?search=shirt (MongoDB text index)');
    const resSearch = await fetch(`${baseUrl}/api/products?search=shirt&limit=5`);
    assert.strictEqual(resSearch.status, 200);
    const searchData = await resSearch.json();
    assert.strictEqual(searchData.success, true);
    assert.strictEqual(searchData.pagination.limit, 5);
    assert.ok(searchData.data.length > 0, 'Search should return matching products');
    console.log(`  ✓ Text search verified. Returned ${searchData.data.length} matching products for query 'shirt'`);

    // Test 9: 404 on undefined route
    console.log('\n[Test 9] Testing 404 on invalid route /api/unknown');
    const resUnknown = await fetch(`${baseUrl}/api/unknown`);
    assert.strictEqual(resUnknown.status, 404);
    console.log('  ✓ Correctly returned 404 for unknown route');

    // Test 10: Redis Cache Hit Verification (Dual Gzip & JSON)
    console.log('\n[Test 10] Testing Redis Cache-Aside Hit Behavior');
    const testCacheUrl = `${baseUrl}/api/products?cursor=${firstCursor}&limit=2`;
    // First call (populates cache)
    const initialFetch = await fetch(testCacheUrl, { headers: { 'Accept-Encoding': 'identity' } });
    assert.strictEqual(initialFetch.status, 200);
    // Second call without gzip (must be served as HIT-JSON)
    const cachedJsonFetch = await fetch(testCacheUrl, { headers: { 'Accept-Encoding': 'identity' } });
    assert.strictEqual(cachedJsonFetch.status, 200);
    assert.strictEqual(cachedJsonFetch.headers.get('x-cache'), 'HIT-JSON');
    console.log('  ✓ Verified X-Cache: HIT-JSON served from Redis!');
    // Third call with gzip (must be served as HIT-GZIP)
    const cachedGzipFetch = await fetch(testCacheUrl, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(cachedGzipFetch.status, 200);
    assert.strictEqual(cachedGzipFetch.headers.get('x-cache'), 'HIT-GZIP');
    assert.strictEqual(cachedGzipFetch.headers.get('content-encoding'), 'gzip');
    console.log('  ✓ Verified X-Cache: HIT-GZIP served directly from Redis buffer!');

    // Test 11: Conditional Gzip Compression Verification
    console.log('\n[Test 11] Testing Conditional Gzip Compression Behavior');
    // Without Gzip (Accept-Encoding: identity)
    const uncompressedRes = await fetch(`${baseUrl}/api/products?limit=10`, {
      headers: { 'Accept-Encoding': 'identity' },
    });
    assert.strictEqual(uncompressedRes.status, 200);
    assert.strictEqual(uncompressedRes.headers.get('content-encoding'), null);
    console.log('  ✓ Verified no compression applied when Accept-Encoding is identity');

    // With Gzip (Accept-Encoding: gzip)
    const compressedRes = await fetch(`${baseUrl}/api/products?limit=10`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    assert.strictEqual(compressedRes.status, 200);
    assert.strictEqual(compressedRes.headers.get('content-encoding'), 'gzip');
    console.log('  ✓ Verified Gzip compression applied when Accept-Encoding is gzip');

    // Test 12: Brotli Compression and Priority Verification
    console.log('\n[Test 12] Testing Brotli Compression & Priority Behavior');
    // With Brotli (Accept-Encoding: br)
    const brRes = await fetch(`${baseUrl}/api/products?limit=10`, {
      headers: { 'Accept-Encoding': 'br' },
    });
    assert.strictEqual(brRes.status, 200);
    assert.strictEqual(brRes.headers.get('content-encoding'), 'br');
    assert.ok(brRes.headers.get('x-cache').startsWith('HIT-BR') || brRes.headers.get('x-cache') === 'MISS');
    const brBuffer = Buffer.from(await brRes.arrayBuffer());
    const decompressedJson = JSON.parse(zlib.brotliDecompressSync(brBuffer).toString());
    assert.strictEqual(decompressedJson.success, true);
    assert.strictEqual(decompressedJson.data.length, 10);
    console.log('  ✓ Verified Brotli compression applied and valid decompressed payload');

    // With both Brotli and Gzip (Accept-Encoding: br, gzip) -> must prefer Brotli
    const bothRes = await fetch(`${baseUrl}/api/products?limit=10`, {
      headers: { 'Accept-Encoding': 'br, gzip' },
    });
    assert.strictEqual(bothRes.status, 200);
    assert.strictEqual(bothRes.headers.get('content-encoding'), 'br');
    console.log('  ✓ Verified Brotli is prioritized when both br and gzip are accepted');

    console.log('\n' + '='.repeat(60));
    console.log('            ALL INTEGRATION TESTS PASSED!                 ');
    console.log('='.repeat(60));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await disconnectRedis();
    await mongoose.connection.close();
    console.log('[Test Suite] Cleanup complete.');
  }
}

runTests().catch((err) => {
  console.error('[Test Failure]', err);
  process.exit(1);
});

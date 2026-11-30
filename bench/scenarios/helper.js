import http from 'k6/http';
import { check, sleep } from 'k6';

export const BASE_URL = __ENV.BASE_URL || __ENV.URL || 'http://localhost';

export const reqParams = __ENV.ENCODING
  ? { headers: { 'Accept-Encoding': __ENV.ENCODING }, timeout: '8s' }
  : { timeout: '8s' };

// Per-VU cursor state persists across iterations for each Virtual User
let currentCursor = null;

/**
 * Pre-test setup: Runs ONCE per test execution to fetch sample IDs, brands, and initial cursor.
 */
export function setup() {
  const res = http.get(`${BASE_URL}/api/products?limit=50`, {
    ...reqParams,
    tags: { name: 'GET /api/products' },
  });
  if (res.status === 200) {
    try {
      const json = res.json();
      const productIds = json.data ? json.data.map((p) => p._id).filter(Boolean) : [];
      const brands = json.data ? [...new Set(json.data.map((p) => p.brand).filter(Boolean))] : [];
      const nextCursor = json.pagination && json.pagination.nextCursor ? json.pagination.nextCursor : null;

      return {
        url: BASE_URL,
        productIds: productIds.length > 0 ? productIds : ['fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a'],
        brands: brands.length > 0 ? brands : ['York'],
        nextCursor,
      };
    } catch {
      // Fallback
    }
  }
  return {
    url: BASE_URL,
    productIds: ['fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a'],
    brands: ['York'],
    nextCursor: null,
  };
}

/**
 * Executes a realistic distribution of e-commerce traffic with cursor-based pagination:
 * - 60% Cursor-based product catalog traversal (infinite-scroll simulation)
 * - 30% Single product detail lookup by ID/PID
 * - 10% Brand filtering query with cursor support
 */
export function executeEcomTraffic(data, sleepTime = 1) {
  const roll = Math.random();

  if (roll < 0.60) {
    // 60%: Cursor-based catalog traversal
    const url = currentCursor
      ? `${data.url}/api/products?limit=10&cursor=${encodeURIComponent(currentCursor)}`
      : `${data.url}/api/products?limit=10`;

    const res = http.get(url, {
      ...reqParams,
      tags: { name: 'GET /api/products' },
    });
    check(res, {
      'status is 200': (r) => r.status === 200,
      'response time < 500ms': (r) => r.timings.duration < 500,
      'has pagination nextCursor': (r) => {
        try {
          const body = r.json();
          return body && body.pagination && 'nextCursor' in body.pagination;
        } catch {
          return false;
        }
      },
    });

    if (res.status === 200) {
      try {
        const body = res.json();
        if (body.pagination && body.pagination.hasNextPage && body.pagination.nextCursor) {
          currentCursor = body.pagination.nextCursor;
        } else {
          currentCursor = null; // Reset to start from beginning
        }
      } catch {
        currentCursor = null;
      }
    }
  } else if (roll < 0.90) {
    // 30%: Single product detail lookup
    const id = data.productIds[Math.floor(Math.random() * data.productIds.length)];
    const res = http.get(`${data.url}/api/products/${id}`, {
      ...reqParams,
      tags: { name: 'GET /api/products/:id' },
    });
    check(res, {
      'status is 200': (r) => r.status === 200,
      'response time < 300ms': (r) => r.timings.duration < 300,
    });
  } else {
    // 10%: Brand filter with optional cursor
    const brand = data.brands[Math.floor(Math.random() * data.brands.length)];
    const brandUrl = currentCursor
      ? `${data.url}/api/products?limit=10&brand=${encodeURIComponent(brand)}&cursor=${encodeURIComponent(currentCursor)}`
      : `${data.url}/api/products?limit=10&brand=${encodeURIComponent(brand)}`;

    const res = http.get(brandUrl, {
      ...reqParams,
      tags: { name: 'GET /api/products' },
    });
    check(res, {
      'status is 200': (r) => r.status === 200,
      'response time < 500ms': (r) => r.timings.duration < 500,
    });

    if (res.status === 200) {
      try {
        const body = res.json();
        if (body.pagination && body.pagination.hasNextPage && body.pagination.nextCursor) {
          currentCursor = body.pagination.nextCursor;
        } else {
          currentCursor = null;
        }
      } catch {
        currentCursor = null;
      }
    }
  }

  if (sleepTime > 0) {
    sleep(sleepTime);
  }
}

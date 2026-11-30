import http from 'k6/http';
import { check } from 'k6';
import { Trend, Counter, Rate } from 'k6/metrics';

/**
 * ============================================================================
 *           PRODUCTION HIGH-CONCURRENCY CAPACITY & BREAKPOINT TEST
 * ============================================================================
 * Features:
 *  - ZERO SLEEP: Maximum throughput per VU to determine exact concurrency limits
 *  - Dynamic setup(): Pre-fetches valid IDs & brands so tests run at full speed
 *  - Realistic traffic distribution (60% paginated lists, 30% detail, 10% filters)
 *  - Granular metrics per endpoint (list, detail, filter)
 *  - Supports both multi-stage ramp-up and custom CLI flags (-u, -d)
 * ============================================================================
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost';

// Custom Metrics for Prometheus and Grafana
const listLatency = new Trend('api_latency_products_list', true);
const detailLatency = new Trend('api_latency_product_detail', true);
const filterLatency = new Trend('api_latency_products_filter', true);
const totalTransactions = new Counter('api_total_transactions');
const errorRate = new Rate('api_error_rate');

// Parse dynamic parameters from environment / CLI
const customVus = __ENV.VUS ? parseInt(__ENV.VUS, 10) : null;
const customDuration = __ENV.DURATION || null;
const customRamp = __ENV.RAMP || null;

function buildOptions() {
  const baseThresholds = {
    // Hard error threshold: less than 1% errors allowed
    http_req_failed: ['rate<0.01'],
    api_error_rate: ['rate<0.01'],

    // Latency SLAs under full load
    http_req_duration: ['p(95)<400', 'p(99)<800'],
    api_latency_products_list: ['p(95)<400'],
    api_latency_product_detail: ['p(95)<150'],
    api_latency_products_filter: ['p(95)<500'],

    checks: ['rate>0.99'],
  };

  // 1. Dynamic mode: run exactly as specified by CLI args without sleep
  if (customVus && customDuration) {
    if (customRamp) {
      return {
        stages: [
          { duration: customRamp, target: customVus },
          { duration: customDuration, target: customVus },
          { duration: '15s', target: 0 },
        ],
        thresholds: baseThresholds,
      };
    }
    return {
      vus: customVus,
      duration: customDuration,
      thresholds: baseThresholds,
    };
  }

  // 2. Production Breakpoint / Stepped Ramp Mode:
  // Step up load incrementally to discover where latency degrades or errors appear
  return {
    stages: [
      { duration: '30s', target: 50 },   // Stage 1: Warmup & baseline (50 concurrent users)
      { duration: '45s', target: 150 },  // Stage 2: Moderate production load (150 users)
      { duration: '45s', target: 300 },  // Stage 3: Peak sale traffic (300 users)
      { duration: '45s', target: 500 },  // Stage 4: High stress capacity (500 users)
      { duration: '45s', target: 750 },  // Stage 5: Heavy saturation (750 users)
      { duration: '30s', target: 1000 }, // Stage 6: Maximum breakpoint (1,000 users)
      { duration: '30s', target: 0 },    // Cool-down
    ],
    thresholds: baseThresholds,
  };
}

export const options = buildOptions();

/**
 * Pre-test setup: Runs ONCE before test iterations begin.
 * Fetches real product IDs, brands, and initial cursor from the database.
 */
export function setup() {
  const res = http.get(`${BASE_URL}/api/products?limit=50`, {
    tags: { endpoint: 'setup' },
  });

  if (res.status !== 200) {
    console.error(`[Setup Error] Failed to fetch sample products: ${res.status}`);
    return {
      productIds: ['fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a'],
      brands: ['York'],
      nextCursor: null,
    };
  }

  try {
    const json = res.json();
    const productIds = json.data ? json.data.map((p) => p._id).filter(Boolean) : [];
    const brands = json.data ? [...new Set(json.data.map((p) => p.brand).filter(Boolean))] : [];
    const nextCursor = json.pagination && json.pagination.nextCursor ? json.pagination.nextCursor : null;

    return {
      productIds: productIds.length > 0 ? productIds : ['fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a'],
      brands: brands.length > 0 ? brands : ['York'],
      nextCursor,
    };
  } catch {
    return {
      productIds: ['fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a'],
      brands: ['York'],
      nextCursor: null,
    };
  }
}

// Per-VU cursor state
let currentCursor = null;

/**
 * High-concurrency VU execution loop: ZERO SLEEP
 * Fires requests back-to-back as fast as the server can respond.
 */
export default function (data) {
  const roll = Math.random();

  // 1. (60% Probability) Paginated Product Catalog Browse via Cursor
  if (roll < 0.60) {
    const listUrl = currentCursor
      ? `${BASE_URL}/api/products?limit=10&cursor=${encodeURIComponent(currentCursor)}`
      : `${BASE_URL}/api/products?limit=10`;

    const res = http.get(listUrl, {
      tags: { name: 'GET_products_list', endpoint: 'list' },
    });

    listLatency.add(res.timings.duration);
    const success = res.status === 200;
    errorRate.add(!success);

    check(res, {
      'list status 200': (r) => r.status === 200,
      'has pagination nextCursor': (r) => {
        try {
          const body = r.json();
          return body && body.pagination && 'nextCursor' in body.pagination;
        } catch {
          return false;
        }
      },
    });

    if (success) {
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
  }
  // 2. (30% Probability) Direct Product Detail Lookup
  else if (roll < 0.90) {
    const idList = data.productIds;
    const randomId = idList[Math.floor(Math.random() * idList.length)];

    const res = http.get(`${BASE_URL}/api/products/${randomId}`, {
      tags: { name: 'GET_product_detail', endpoint: 'detail' },
    });

    detailLatency.add(res.timings.duration);
    const success = res.status === 200;
    errorRate.add(!success);

    check(res, {
      'detail status 200': (r) => r.status === 200,
    });
  }
  // 3. (10% Probability) Filter by Brand with optional Cursor
  else {
    const brandList = data.brands;
    const randomBrand = brandList[Math.floor(Math.random() * brandList.length)];

    const filterUrl = currentCursor
      ? `${BASE_URL}/api/products?limit=10&brand=${encodeURIComponent(randomBrand)}&cursor=${encodeURIComponent(currentCursor)}`
      : `${BASE_URL}/api/products?limit=10&brand=${encodeURIComponent(randomBrand)}`;

    const res = http.get(filterUrl, {
      tags: { name: 'GET_products_filter', endpoint: 'filter' },
    });

    filterLatency.add(res.timings.duration);
    const success = res.status === 200;
    errorRate.add(!success);

    check(res, {
      'filter status 200': (r) => r.status === 200,
    });

    if (success) {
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

  totalTransactions.add(1);
  // NO SLEEP: Instantly loops to the next request
}

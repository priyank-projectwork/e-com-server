import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Trend, Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost';

// Custom metrics to track endpoint-specific latency in Prometheus / Grafana
const productListTrend = new Trend('custom_product_list_duration', true);
const singleProductTrend = new Trend('custom_single_product_duration', true);
const filteredListTrend = new Trend('custom_filtered_list_duration', true);
const successfulCheckouts = new Counter('custom_successful_browsing_sessions');

const customVus = __ENV.VUS ? parseInt(__ENV.VUS, 10) : null;
const customDuration = __ENV.DURATION || null;
const customRamp = __ENV.RAMP || null;

function getExecutionConfig() {
  const baseThresholds = {
    // Quality gates
    http_req_failed: ['rate<0.01'],              // Less than 1% errors
    http_req_duration: ['p(95)<300', 'p(99)<600'], // 95% under 300ms, 99% under 600ms
    'custom_product_list_duration': ['p(95)<300'],
    'custom_single_product_duration': ['p(95)<150'],
    checks: ['rate>0.99'],
  };

  // If dynamic VUs and duration are provided via CLI or env variables
  if (customVus && customDuration) {
    if (customRamp) {
      return {
        stages: [
          { duration: customRamp, target: customVus },
          { duration: customDuration, target: customVus },
          { duration: '10s', target: 0 },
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

  // Default multi-stage ramp-up profile
  return {
    stages: [
      { duration: '30s', target: 15 }, // Warm-up: ramp up to 15 concurrent users
      { duration: '1m', target: 30 },  // Normal load: ramp up to 30 users
      { duration: '2m', target: 30 },  // Sustained load: hold at 30 users
      { duration: '30s', target: 0 },  // Cool-down: ramp down to 0
    ],
    thresholds: baseThresholds,
  };
}

export const options = getExecutionConfig();

export function setup() {
  const res = http.get(`${BASE_URL}/api/products?limit=50`);
  if (res.status === 200) {
    try {
      const json = res.json();
      const productIds = json.data ? json.data.map((p) => p._id).filter(Boolean) : [];
      const brands = json.data ? [...new Set(json.data.map((p) => p.brand).filter(Boolean))] : [];
      return {
        productIds: productIds.length > 0 ? productIds : ['fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a'],
        brands: brands.length > 0 ? brands : ['York'],
        nextCursor: json.pagination ? json.pagination.nextCursor : null,
      };
    } catch {
      // Fallback
    }
  }
  return {
    productIds: ['fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a'],
    brands: ['York'],
    nextCursor: null,
  };
}

let currentCursor = null;

export default function (data) {
  // Simulate realistic user browsing flow with cursor-based infinite scroll
  const limit = 10;

  // 1. User browses product catalog via cursor
  const listUrl = currentCursor
    ? `${BASE_URL}/api/products?limit=${limit}&cursor=${encodeURIComponent(currentCursor)}`
    : `${BASE_URL}/api/products?limit=${limit}`;

  let productListRes;
  group('Browse Products List', () => {
    productListRes = http.get(listUrl, { tags: { name: 'GET /api/products' } });

    productListTrend.add(productListRes.timings.duration);

    check(productListRes, {
      'status is 200': (r) => r.status === 200,
      'has pagination info': (r) => {
        try {
          const body = r.json();
          return body.success === true && body.pagination !== undefined && 'nextCursor' in body.pagination;
        } catch {
          return false;
        }
      },
      'products list non-empty': (r) => {
        try {
          const body = r.json();
          return Array.isArray(body.data) && body.data.length > 0;
        } catch {
          return false;
        }
      },
    });

    if (productListRes.status === 200) {
      try {
        const body = productListRes.json();
        if (body.pagination && body.pagination.hasNextPage && body.pagination.nextCursor) {
          currentCursor = body.pagination.nextCursor;
        } else {
          currentCursor = null; // Reset to start from beginning
        }
      } catch {
        currentCursor = null;
      }
    }
  });

  // User reading/scrolling time (0.5 to 1.5 seconds)
  sleep(Math.random() * 1 + 0.5);

  // 2. User selects an item from the current page and views product details
  let productId = null;
  try {
    const body = productListRes.json();
    if (body.data && body.data.length > 0) {
      const randomItem = body.data[Math.floor(Math.random() * body.data.length)];
      productId = randomItem._id;
    }
  } catch {
    // Fallback to setup ID
  }

  if (!productId && data && data.productIds && data.productIds.length > 0) {
    productId = data.productIds[Math.floor(Math.random() * data.productIds.length)];
  }

  if (productId) {
    group('View Single Product Details', () => {
      const singleRes = http.get(`${BASE_URL}/api/products/${productId}`, {
        tags: { name: 'GET /api/products/:id' },
      });

      singleProductTrend.add(singleRes.timings.duration);

      check(singleRes, {
        'single product status is 200': (r) => r.status === 200,
        'received correct product id': (r) => {
          try {
            const resBody = r.json();
            return resBody.data && resBody.data._id === productId;
          } catch {
            return false;
          }
        },
      });
    });
  }

  // User reading details (0.5 to 1.5 seconds)
  sleep(Math.random() * 1 + 0.5);

  // 3. User occasionally filters by a popular brand (30% probability)
  if (Math.random() < 0.3) {
    const sampleBrands = (data && data.brands && data.brands.length > 0)
      ? data.brands
      : ['York', 'Peter England', 'Flying Machine', 'Roadster', 'WROGN'];
    const brand = sampleBrands[Math.floor(Math.random() * sampleBrands.length)];

    const filterUrl = currentCursor
      ? `${BASE_URL}/api/products?limit=10&brand=${encodeURIComponent(brand)}&cursor=${encodeURIComponent(currentCursor)}`
      : `${BASE_URL}/api/products?limit=10&brand=${encodeURIComponent(brand)}`;

    group('Filter Products by Brand', () => {
      const filterRes = http.get(filterUrl, { tags: { name: 'GET /api/products?brand' } });

      filteredListTrend.add(filterRes.timings.duration);

      check(filterRes, {
        'filter status is 200': (r) => r.status === 200,
      });

      if (filterRes.status === 200) {
        try {
          const body = filterRes.json();
          if (body.pagination && body.pagination.hasNextPage && body.pagination.nextCursor) {
            currentCursor = body.pagination.nextCursor;
          } else {
            currentCursor = null;
          }
        } catch {
          currentCursor = null;
        }
      }
    });
  }

  successfulCheckouts.add(1);
  sleep(1);
}

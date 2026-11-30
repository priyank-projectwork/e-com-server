import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost';

export const options = {
  // Stress test to find saturation point
  stages: [
    { duration: '30s', target: 20 },
    { duration: '1m', target: 60 },
    { duration: '1m', target: 120 },
    { duration: '1m', target: 180 }, // Stress peak
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'], // Allow up to 5% failure under extreme stress
    http_req_duration: ['p(95)<1000'], // 95% of requests under 1s
  },
};

export function setup() {
  const res = http.get(`${BASE_URL}/api/products?limit=50`);
  if (res.status === 200) {
    try {
      const json = res.json();
      return {
        nextCursor: json.pagination ? json.pagination.nextCursor : null,
      };
    } catch {
      // Fallback
    }
  }
  return { nextCursor: null };
}

let currentCursor = null;

export default function () {
  const url = currentCursor
    ? `${BASE_URL}/api/products?limit=15&cursor=${encodeURIComponent(currentCursor)}`
    : `${BASE_URL}/api/products?limit=15`;

  const res = http.get(url, {
    tags: { name: 'Stress_GetProducts' },
  });

  check(res, {
    'status is 200': (r) => r.status === 200,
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

  sleep(0.5);
}

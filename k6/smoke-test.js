import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost';

export const options = {
  vus: 2,
  duration: '10s',
  thresholds: {
    http_req_failed: ['rate<0.01'], // < 1% errors
    http_req_duration: ['p(95)<200'], // 95% of requests must complete below 200ms
    checks: ['rate>0.99'], // 99% check pass rate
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

export default function () {
  // 1. Test Paginated Products API (initial request: limit=10)
  const listRes = http.get(`${BASE_URL}/api/products?limit=10`, {
    tags: { name: 'GetProducts_Initial' },
  });

  check(listRes, {
    'list status is 200': (r) => r.status === 200,
    'pagination has nextCursor': (r) => {
      const body = r.json();
      return body.pagination && 'nextCursor' in body.pagination;
    },
    'data has 10 items': (r) => {
      const body = r.json();
      return body.data && body.data.length === 10;
    },
  });

  const listData = listRes.json();
  const sampleProductId =
    listData.data && listData.data.length > 0 ? listData.data[0]._id : null;

  // 2. Test Single Product API
  if (sampleProductId) {
    const singleRes = http.get(`${BASE_URL}/api/products/${sampleProductId}`, {
      tags: { name: 'GetSingleProduct' },
    });

    check(singleRes, {
      'single product status is 200': (r) => r.status === 200,
      'product ID matches': (r) => {
        const body = r.json();
        return body.data && body.data._id === sampleProductId;
      },
    });
  }

  // 3. Test Cursor Pagination API (limit=5 using nextCursor from previous response)
  const nextCursor = listData.pagination ? listData.pagination.nextCursor : null;
  const cursorUrl = nextCursor
    ? `${BASE_URL}/api/products?limit=5&cursor=${encodeURIComponent(nextCursor)}`
    : `${BASE_URL}/api/products?limit=5`;

  const cursorRes = http.get(cursorUrl, {
    tags: { name: 'GetProducts_Cursor' },
  });

  check(cursorRes, {
    'cursor page status is 200': (r) => r.status === 200,
    'cursor page data has 5 items': (r) => {
      const body = r.json();
      return body.data && body.data.length === 5;
    },
    'cursor pagination has nextCursor': (r) => {
      const body = r.json();
      return body.pagination && 'nextCursor' in body.pagination;
    },
  });

  sleep(1);
}

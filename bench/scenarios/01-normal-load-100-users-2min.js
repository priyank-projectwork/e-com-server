import { setup as commonSetup, executeEcomTraffic } from './helper.js';

export const options = {
  stages: [
    { duration: '20s', target: 20 },
    { duration: '30s', target: 20 },
    { duration: '20s', target: 100 },
    { duration: '30s', target: 100 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],    // Under 1% failures
    http_req_duration: ['p(95)<500'],  // 95% of requests under 500ms
  },
};

export const setup = commonSetup;

export default function (data) {
  executeEcomTraffic(data, 1);
}

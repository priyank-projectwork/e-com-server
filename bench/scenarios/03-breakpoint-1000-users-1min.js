import { setup as commonSetup, executeEcomTraffic } from './helper.js';

export const options = {
  stages: [
    { duration: '15s', target: 250 },
    { duration: '15s', target: 500 },
    { duration: '15s', target: 1000 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<800'],
  },
};

export const setup = commonSetup;

export default function (data) {
  // Zero sleep for maximum concurrency saturation
  executeEcomTraffic(data, 0);
}

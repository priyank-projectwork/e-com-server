import { setup as commonSetup, executeEcomTraffic } from './helper.js';

export const options = {
  stages: [
    { duration: '30s', target: 100 },
    { duration: '45s', target: 300 },
    { duration: '60s', target: 600 },
    { duration: '30s', target: 600 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

export const setup = commonSetup;

export default function (data) {
  executeEcomTraffic(data, 0.5);
}

import { setup as commonSetup, executeEcomTraffic } from './helper.js';

export const options = {
  stages: [
    { duration: '30s', target: 1000 },
    { duration: '30s', target: 2000 },
    { duration: '30s', target: 3000 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<1000'],
  },
};

export const setup = commonSetup;

export default function (data) {
  executeEcomTraffic(data, 0);
}

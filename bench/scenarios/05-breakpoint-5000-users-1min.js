import { setup as commonSetup, executeEcomTraffic } from './helper.js';

export const options = {
  stages: [
    { duration: '20s', target: 2000 },
    { duration: '20s', target: 5000 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<1500'],
  },
};

export const setup = commonSetup;

export default function (data) {
  executeEcomTraffic(data, 0);
}

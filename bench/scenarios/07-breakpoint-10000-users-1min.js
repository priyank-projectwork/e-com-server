import { setup as commonSetup, executeEcomTraffic } from './helper.js';

export const options = {
  stages: [
    { duration: '20s', target: 4000 },
    { duration: '20s', target: 10000 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<1500'],
    http_req_failed: ['rate<0.05'],
  },
};

export const setup = commonSetup;

export default function (data) {
  executeEcomTraffic(data, 0);
}

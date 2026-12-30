import http from 'k6/http';
import { check, sleep } from 'k6';

const baseUrl = (__ENV.BASE_URL || 'http://127.0.0.1').replace(/\/+$/, '');

export const options = {
  vus: 2,
  duration: '30s',
  thresholds: {
    checks: ['rate>0.99'],
    http_req_duration: ['p(95)<1000'],
    http_req_failed: ['rate<0.01']
  }
};

export default function () {
  const response = http.get(`${baseUrl}/students`, {
    tags: { app: 'student-api' }
  });

  check(response, {
    'GET /students returns 2xx': (result) => result.status >= 200 && result.status < 300
  });
  sleep(1);
}

export function handleSummary(data) {
  const summary = {
    http_reqs: data.metrics.http_reqs,
    http_req_duration: data.metrics.http_req_duration,
    http_req_failed: data.metrics.http_req_failed,
    checks: data.metrics.checks
  };
  const output = `${JSON.stringify(summary, null, 2)}\n`;

  return {
    'k6-results/student-summary.json': output,
    stdout: output
  };
}

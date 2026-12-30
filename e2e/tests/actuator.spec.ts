import { get } from 'node:http';
import { expect, test } from '@playwright/test';

// Sent as written: a browser or Playwright's request would tidy the path first.
function fetched(base: string, path: string): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    get({ hostname, port, path }, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve({ status: response.statusCode!, body }));
    }).on('error', reject);
  });
}

// Health and metrics are for who can reach the backend itself. Among these are paths that nginx
// and the backend could read differently.
for (const path of [
  '/actuator',
  '/actuator/prometheus',
  '/actuator/health/readiness',
  '//actuator/prometheus',
  '/%61ctuator/prometheus',
  '/api/../actuator/prometheus',
  '/api/%2e%2e/actuator/prometheus',
  '/api/..;/actuator/prometheus',
  '/api/..%2Factuator/prometheus',
  '/actuator;x/prometheus',
  '/api/live/..;/..;/actuator/prometheus',
]) {
  test(`${path} is not reachable through nginx`, async ({ baseURL }) => {
    const { status, body } = await fetched(baseURL!, path);

    expect([400, 404]).toContain(status);
    expect(body).not.toContain('jvm_memory');
    expect(body).not.toContain('"status":"UP"');
  });
}

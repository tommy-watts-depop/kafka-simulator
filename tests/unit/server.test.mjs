import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
let child, url;
before(async () => {
  child = spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timed out')), 5000);
    child.once('error', reject);
    child.stdout.on('data', data => { const match = String(data).match(/http:\/\/[^\s]+/); if (match) { clearTimeout(timer); resolve(match[0]); } });
  });
});
after(() => child?.kill('SIGTERM'));
test('preview serves the app with security headers and module MIME types', async () => {
  const response = await fetch(url); assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-security-policy'), /worker-src 'self'/);
  assert.match(await response.text(), /Kafka Flight Lab/);
  const worker = await fetch(`${url}/modules/apps/web/src/simulation.worker.js`);
  assert.equal(worker.status, 200); assert.match(worker.headers.get('content-type'), /javascript/);
});
test('preview refuses writes and traversal and does not expose the repository', async () => {
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${url}/%2e%2e%2fpackage.json`)).status, 403);
  assert.equal((await fetch(`${url}/package.json`)).status, 404);
  assert.equal((await fetch(`${url}/.git/config`)).status, 404);
});
test('HEAD returns metadata without a response body', async () => {
  const response = await fetch(url, { method: 'HEAD' });
  assert.equal(response.status, 200); assert.equal(await response.text(), '');
});

import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../server.ts';

test('honeypot routes return instant 402 and X-Forwarded-For cannot spoof fingerprint IP', async () => {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // 1. Documented /api/data-verify honeypot returns instant 402 JSON
    const r1 = await fetch(`${base}/api/data-verify`, {
      headers: { 'User-Agent': 'GPTBot/1.0', 'X-Forwarded-For': '203.0.113.99' },
    });
    assert.equal(r1.status, 402);
    const body1 = (await r1.json()) as { error: string };
    assert.equal(body1.error, 'Access Denied');

    // 2. Universal pixel anchor returns 402 image/png
    const r2 = await fetch(`${base}/api/v1/anchor.png`, {
      headers: { 'User-Agent': 'GPTBot/1.0', 'X-Forwarded-For': '198.51.100.42' },
    });
    assert.equal(r2.status, 402);
    assert.match(r2.headers.get('content-type') || '', /image\/png/);

    // 3. Rotating X-Forwarded-For from the same socket must NOT split into two fingerprints
    const dash = await fetch(`${base}/api/toll-dashboard`);
    assert.equal(dash.status, 200);
    const dashJson = (await dash.json()) as {
      total_bots_tracked: number;
      tracking: Record<string, { ip: string }>;
    };
    assert.equal(dashJson.total_bots_tracked, 1);
    const trackedIps = Object.values(dashJson.tracking).map((t) => t.ip);
    assert.ok(!trackedIps.includes('203.0.113.99'));
    assert.ok(!trackedIps.includes('198.51.100.42'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { createHash } = require('node:crypto');
const http = require('node:http');
const { validateMarker, verifyTarget } = require('../version-check');
const { targetsFrom } = require('../runner');
test('版本标记路径在目标目录内，文本和散列只能选择一种', () => {
  assert.throws(() => validateMarker({ path: '../secret', text: 'x' }));
  assert.throws(() => validateMarker({ path: 'about', text: 'x', sha256: '0'.repeat(64) }));
  assert.throws(() => validateMarker({ path: 'about', sha256: 'short' }));
  const t = targetsFrom([
    {
      version: 'A',
      baseUrl: 'http://localhost:8000',
      versionCheck: { path: 'v', sha256: 'A'.repeat(64) },
    },
  ])[0];
  assert.equal(t.versionCheck.sha256, 'a'.repeat(64));
});
test('核对实际字节、文字、HTTP 错误、重定向及声明版本', async (t) => {
  const bytes = Buffer.from('\uFEFF候选版本\r\n');
  const server = http.createServer((req, res) => {
    if (req.url === '/build') {
      res.writeHead(200);
      res.end(bytes);
    } else if (req.url === '/next') {
      res.writeHead(302, { Location: '/build' });
      res.end();
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(
    () =>
      new Promise((done) => {
        server.close(done);
        server.closeIdleConnections();
      })
  );
  const base = { version: '测试', baseUrl: 'http://127.0.0.1:' + server.address().port + '/' };
  const verify = (c) => verifyTarget({ ...base, versionCheck: c }, 1200);
  assert.equal((await verify(undefined)).state, 'unverified');
  const match = await verify({ path: 'build', text: '候选版本' });
  assert.equal(match.state, 'matched');
  assert.equal(match.bytes, bytes.length);
  assert.equal(
    (await verify({ path: 'build', sha256: createHash('sha256').update(bytes).digest('hex') }))
      .state,
    'matched'
  );
  const bad = await verify({ path: 'build', text: '旧包' });
  assert.equal(bad.state, 'blocked');
  assert.equal(bad.actualText, '候选版本');
  assert.equal((await verify({ path: 'missing', text: 'x' })).httpStatus, 404);
  assert.equal((await verify({ path: 'next', text: 'x' })).httpStatus, 302);
});

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { serve } = require('../studio');

async function verifyStopping(channel) {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'pm-partial-run-'));
  const initialPlan = {
    schema: 1,
    title: '只留下已执行结果',
    cases: ['first', 'second'].map((key, i) => ({
      case_id: 'STOP-' + (i + 1),
      requirement_id: 'REQ-' + (i + 1),
      scenario: '核对页面 ' + key,
      steps: [{action: 'visit', path: key}, {action: 'expectText', text: '已经返回'}],
    })),
  };
  let held, secondVisits = 0;
  const finishPage = response => {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
    response.end('<!doctype html><p>已经返回</p>');
  };
  const target = createServer((req, res) => {
    if (req.url === '/first') held = res;
    else {
      if (req.url === '/second') secondVisits++;
      finishPage(res);
    }
  });
  let app, browser;
  try {
    target.listen(0, '127.0.0.1');
    await once(target, 'listening');
    const version = '交接工位';
    const targets = [{version, baseUrl: 'http://127.0.0.1:' + target.address().port + '/'}];
    app = await serve({targets, channel, output: out, timeout: 15000, initialPlan});
    browser = await chromium.launch(channel === 'chromium' ? {} : {channel});
    const page = await browser.newPage();
    await page.goto(app.url);
    const arrival = once(target, 'request', {signal: AbortSignal.timeout(8000)});
    await page.locator('#run').click();
    const [first] = await arrival;
    assert.equal(first.url, '/first');
    await page.getByRole('button', {name:'当前用例完成后停止'}).click();
    await page.getByText(/正在等待当前用例完成/).waitFor({timeout:5000});
    await page.reload();
    await page.getByText(/正在等待当前用例完成/).waitFor({timeout:5000});
    assert.ok(await page.locator('#stopRun').isDisabled());
    finishPage(held);
    await page.getByText(/已停止，1 条版本用例未开始/).waitFor({timeout:8000});
    assert.equal(secondVisits, 0);
    const links = async label => {
      const href = await page.getByRole('link', {name:label, exact:true}).getAttribute('href');
      const response = await page.request.get(new URL(href, app.url).href);
      assert.ok(response.ok());
      return response;
    };
    const report = await (await links('report.json')).json();
    assert.deepEqual(report.interrupted.pending, [{version, case_id:'STOP-2'}]);
    assert.deepEqual(report.results.map(r => [r.case_id, r.result]), [['STOP-1','passed']]);
    assert.ok(report.results[0].screenshot in report.screenshotSha256);
    const runs = await (await links('runs.csv')).text();
    assert.match(runs, /STOP-1/);
    assert.doesNotMatch(runs, /STOP-2/);
    const html = await (await links('打开复验报告')).text();
    const markdown = await (await links('report.md')).text();
    for (const content of [html, markdown]) {
      assert.match(content, /停止后未开始的用例/);
      assert.match(content, /交接工位 · STOP-2/);
    }
    assert.deepEqual(await (await links('下载本轮计划')).json(), initialPlan);
    assert.ok((await (await links('下载完整证据包')).body()).length > 1000);
    console.log('Studio stopped between real browser cases and preserved partial evidence after refresh.');
  } finally {
    if (held && !held.writableEnded) finishPage(held);
    if (browser) await browser.close();
    if (app) await app.close();
    await new Promise(done => {
      target.close(done);
      target.closeIdleConnections();
    });
    await fs.rm(out, {recursive: true, force: true});
  }
}
verifyStopping(process.argv[2] || 'chromium').catch(error => {
  console.error(error);
  process.exitCode = 1;
});

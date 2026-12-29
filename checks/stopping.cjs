'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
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
  let held;
  const visits = [];
  const finishPage = response => {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
    response.end('<!doctype html><p>已经返回</p>');
  };
  const target = createServer((req, res) => {
    if (/^\/(baseline|candidate)\/(first|second)$/.test(req.url)) visits.push(req.url);
    if (req.url === '/baseline/first' && !held) held = res;
    else finishPage(res);
  });
  let app, browser;
  try {
    target.listen(0, '127.0.0.1');
    await once(target, 'listening');
    const targets = ['baseline', 'candidate'].map((key, index) => ({
      version: index ? '候选工位' : '基线工位',
      baseUrl: 'http://127.0.0.1:' + target.address().port + '/' + key + '/',
    }));
    const [baseline, candidate] = targets.map(t => t.version);
    const pending = [
      {version:baseline,case_id:'STOP-2'},
      {version:candidate,case_id:'STOP-1'},
      {version:candidate,case_id:'STOP-2'},
    ];
    app = await serve({targets, channel, output: out, timeout: 15000, initialPlan});
    browser = await chromium.launch(channel === 'chromium' ? {} : {channel});
    const page = await browser.newPage();
    await page.goto(app.url);
    const arrival = once(target, 'request', {signal: AbortSignal.timeout(8000)});
    await page.locator('#run').click();
    const [first] = await arrival;
    assert.equal(first.url, '/baseline/first');
    await page.getByRole('button', {name:'当前用例完成后停止'}).click();
    await page.getByText(/正在等待当前用例完成/).waitFor({timeout:5000});
    await page.reload();
    await page.getByText(/正在等待当前用例完成/).waitFor({timeout:5000});
    assert.ok(await page.locator('#stopRun').isDisabled());
    finishPage(held);
    await page.getByText(/已停止，3 条版本用例未开始/).waitFor({timeout:8000});
    assert.deepEqual(visits, ['/baseline/first']);
    const links = async label => {
      const href = await page.getByRole('link', {name:label, exact:true}).getAttribute('href');
      const response = await page.request.get(new URL(href, app.url).href);
      assert.ok(response.ok());
      return response;
    };
    const firstReport = await links('report.json');
    const report = await firstReport.json();
    assert.deepEqual(report.interrupted.pending, pending);
    assert.deepEqual(report.results.map(r => [r.case_id, r.result]), [['STOP-1','passed']]);
    assert.ok(report.results[0].screenshot in report.screenshotSha256);
    const runs = await (await links('runs.csv')).text();
    assert.match(runs, /STOP-1/);
    assert.doesNotMatch(runs, /STOP-2/);
    const html = await (await links('打开复验报告')).text();
    const markdown = await (await links('report.md')).text();
    for (const content of [html, markdown]) {
      assert.match(content, /停止后未开始的用例/);
      assert.match(content, /基线工位 · STOP-2/);
    }
    assert.deepEqual(await (await links('下载本轮计划')).json(), initialPlan);
    assert.ok((await (await links('下载完整证据包')).body()).length > 1000);
    const previousLink = await page.getByRole('link', {name:'打开复验报告'}).getAttribute('href');
    await page.locator('#title').fill('另一份正在修改的计划');
    await page.getByRole('button', {name:'续跑上一轮未开始的用例'}).click();
    await page.getByText('复验已结束，结果和截图已写入运行目录。').waitFor({timeout:15000});
    assert.deepEqual(visits, ['/baseline/first','/baseline/second','/candidate/first','/candidate/second']);
    assert.equal(await page.locator('#title').inputValue(), '另一份正在修改的计划');
    assert.match(await page.locator('#evidenceScope').innerText(), /当前计划已编辑/);
    const next = await (await links('report.json')).json();
    assert.equal(next.title, initialPlan.title);
    assert.deepEqual(next.continuation, { fromRunId: report.run_id, scheduled: pending });
    assert.deepEqual(next.results.map(({version, case_id}) => ({version, case_id})), pending);
    assert.ok(next.results.every(row => row.result === 'passed'));
    assert.deepEqual(next.comparisons.map(row => row.case_id), ['STOP-2']);
    const linkedOriginal = page.getByRole('link', {name:'打开续跑前的报告'});
    assert.equal(await linkedOriginal.getAttribute('href'), previousLink);
    assert.equal((await (await links('打开续跑前的报告')).text()), html);
    assert.match(await (await links('打开复验报告')).text(), /续跑范围/);
    assert.match(await (await links('report.md')).text(), /续跑范围/);
    const resumeEndpoint = new URL(previousLink.replace('report.html','resume'), app.url);
    const session = await (await page.request.get(new URL('session', app.url).href)).json();
    const rejected = await page.request.post(resumeEndpoint.href, {
      headers: {Origin: resumeEndpoint.origin, 'X-Journey-Token': session.token},
    });
    assert.equal(rejected.status(), 409);
    await app.close();
    app = null;
    const originalFolder = path.join(out, report.run_id);
    const originalReport = await fs.readFile(path.join(originalFolder, 'report.json'));
    const restoredOutput = path.join(out, 'restarted');
    const fresh = spawn(process.execPath, [
      path.resolve(__dirname, '../cli.js'), 'studio',
      '--resume-dir', originalFolder, '--output', restoredOutput, '--browser', channel,
    ], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    const freshExit = once(fresh, 'exit');
    const lines = createInterface({ input: fresh.stdout });
    try {
      const firstLine = await Promise.race([
        once(lines, 'line', {signal: AbortSignal.timeout(8000)}).then(([line]) => line),
        freshExit.then(([code]) => { throw Error('新工作台未启动 ' + code); }),
      ]);
      const freshAddress = firstLine.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      assert.ok(freshAddress);
      const restoredPage = await browser.newPage();
      await restoredPage.goto(freshAddress);
      const continueFromBundle = restoredPage.getByRole('button', {name:'续跑证据包中的未开始用例'});
      await continueFromBundle.waitFor();
      assert.equal(visits.length, 4);
      await continueFromBundle.click();
      await restoredPage.getByText('复验已结束，结果和截图已写入运行目录。').waitFor({timeout:15000});
      assert.deepEqual(visits.slice(4), ['/baseline/second','/candidate/first','/candidate/second']);
      const reportHref = await restoredPage.getByRole('link', {name:'report.json', exact:true}).getAttribute('href');
      const restoredReport = await (await restoredPage.request.get(new URL(reportHref, freshAddress).href)).json();
      assert.equal(restoredReport.continuation.fromRunId, report.run_id);
      assert.deepEqual(restoredReport.results.map(({version, case_id}) => ({version, case_id})), pending);
      assert.ok((await fs.readFile(path.join(originalFolder, 'report.json'))).equals(originalReport));
      await restoredPage.close();
    } finally {
      lines.close();
      if (fresh.exitCode === null) fresh.kill();
      await freshExit;
    }
    console.log('Live resume and a restarted workbench both ran only the three pending version cases.');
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

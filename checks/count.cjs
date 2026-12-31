'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright-core');
const { run } = require('../runner');
const { serve } = require('../studio');

async function verify(channel) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'journey-count-'));
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<section aria-label="待交班" id="pending"><ul>' +
      '<li><button>查看</button></li><li><button>查看全部</button></li>' +
      '<li hidden><button>查看</button></li><li style="opacity:0;width:0;height:0;overflow:hidden"></li>' +
      '</ul><button id="filter">筛到空</button><p id="notice">待筛选</p></section>' +
      '<section aria-label="全部"><ul><li><button>查看</button></li></ul></section>' +
      '<script>document.querySelector("#filter").onclick=()=>setTimeout(()=>{' +
      'document.querySelector("#pending ul").remove();' +
      'document.querySelector("#notice").textContent="筛选完成";}, 150);</script>');
  });
  let app, browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const targets = [{ version: '质检', baseUrl: 'http://127.0.0.1:' + server.address().port + '/' }];
    const within = [{ role: 'region', name: '待交班' }];
    const listCount = { action: 'expectRoleCount', role: 'listitem', within };
    const make = (case_id, steps) => ({
      case_id, requirement_id: 'HANDOFF', scenario: '核对筛选结果',
      steps: [{ action: 'visit', path: './' }, ...steps],
    });
    const plan = { schema: 1, title: '列表数量复验', cases: [
      make('VISIBLE', [
        { ...listCount, count: 2 },
        { ...listCount, role: 'button', name: '查看', count: 1 },
        { action: 'click', role: 'button', name: '筛到空', within },
        { action: 'expectText', text: '筛选完成', within },
        { ...listCount, count: 0 },
      ]),
      make('WRONG', [{ ...listCount, count: 3 }]),
      make('WRONG-ZERO', [{ ...listCount, name: '不存在', count: 1 }]),
      make('NO-SCOPE', [{ ...listCount, count: 0, within: [{ role: 'region', name: '不存在' }] }]),
    ] };
    const result = await run({ plan, targets, channel, timeout: 1200, output: temp });
    assert.deepEqual(result.report.results.map(item => item.result), ['passed', 'failed', 'failed', 'blocked']);
    assert.deepEqual(result.report.results[0].steps.flatMap(s => s.actualCount === undefined ? [] : [s.actualCount]), [2, 1, 0]);
    assert.equal(result.report.results[1].steps.at(-1).actualCount, 2);
    assert.equal(result.report.results[2].steps.at(-1).actualCount, 0);
    assert.equal(result.report.results[3].steps.at(-1).actualCount, undefined);
    assert.match(result.report.results[1].reason, /预期数量为 3，实际数量为 2/);
    for (const name of ['report.html', 'report.md']) {
      const body = await fs.readFile(path.join(result.dir, name), 'utf8');
      assert.match(body, /实际数量 0/);
      assert.match(body, /实际数量 2/);
    }
    app = await serve({ targets, channel, output: temp, timeout: 1200,
      initialPlan: { ...plan, cases: [make('EDITOR', [{ action: 'expectText', text: '待筛选' }])] } });
    browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
    const page = await browser.newPage();
    await page.goto(app.url);
    await page.getByText(/已载入启动时指定的计划/).waitFor();
    await page.locator('#newAction').selectOption('expectRoleCount');
    await page.locator('#addStep').click();
    await page.getByLabel('第 3 步 控件角色').selectOption('listitem');
    await page.getByLabel('第 3 步 预期数量').fill('0');
    await page.locator('#newAction').selectOption('expectCsvRowCount');
    await page.locator('#addStep').click();
    await page.getByLabel('第 4 步 下载控件角色').selectOption('link');
    await page.getByLabel('第 4 步 下载控件名称').fill('导出交班清单');
    await page.getByLabel('第 4 步 预期记录数').fill('0');
    await page.getByLabel('第 4 步 筛选列名（可选）').fill('记录号');
    await page.getByLabel('第 4 步 要匹配的完整值（可为空）').fill('007');
    await page.locator('#newAction').selectOption('expectCsvKeys');
    await page.locator('#addStep').click();
    await page.getByLabel('第 5 步 下载控件角色').selectOption('link');
    await page.getByLabel('第 5 步 下载控件名称').fill('导出交班清单');
    await page.getByLabel('第 5 步 标识列名').fill('记录号');
    await page.getByLabel('第 5 步 预期标识（每行一个，可留空）').fill('007\n\n008');
    await page.locator('#newAction').selectOption('expectNativeConfirm');
    await page.locator('#addStep').click();
    await page.getByLabel('第 6 步 触发控件名称').fill('提交编号 007');
    await page.getByLabel('第 6 步 完整确认提示').fill('提交编号 007？\n请核对范围。');
    assert.equal(await page.getByLabel('第 6 步 核对后的操作').inputValue(), 'dismiss');
    await page.getByLabel('第 6 步 核对后的操作').selectOption('accept');
    const download = page.waitForEvent('download');
    await page.locator('#save').click();
    const saved = JSON.parse(await fs.readFile(await (await download).path(), 'utf8'));
    assert.deepEqual(saved.cases[0].steps.slice(-4), [
      { action: 'expectRoleCount', role: 'listitem', count: 0 },
      { action: 'expectCsvRowCount', role: 'link', name: '导出交班清单', count: 0, column: '记录号', value: '007' },
      { action: 'expectCsvKeys', role: 'link', name: '导出交班清单', keyColumn: '记录号', expectedKeys: ['007','008'] },
      { action: 'expectNativeConfirm', role: 'button', name: '提交编号 007',
        message: '提交编号 007？\n请核对范围。', response: 'accept' },
    ]);
    console.log('Verified exact visible counts, optional name, zero, missing scope, report and editor export.');
  } finally {
    if (browser) await browser.close();
    if (app) await app.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const resolved = await fs.realpath(temp);
    const parent = await fs.realpath(os.tmpdir());
    if (path.dirname(resolved) === parent && path.basename(resolved).startsWith('journey-count-'))
      await fs.rm(resolved, { recursive: true, force: true });
  }
}
verify(process.argv[2] || 'chromium').catch(error => { console.error(error); process.exitCode = 1; });

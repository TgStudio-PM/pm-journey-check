'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { startDemo } = require('../demo');
const { serve } = require('../studio');
const sample = require('../example-plan.json');

async function verify(channel) {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'pm-studio-receipt-'));
  const demo = await startDemo();
  let app, browser;
  try {
    const initialPlan = {...sample, title: '接收人指定的计划'};
    app = await serve({targets: demo.targets, channel, output: out, timeout: 1200, initialPlan});
    browser = await chromium.launch(channel === 'chromium' ? {} : {channel});
    const connecting = await browser.newPage();
    let allowSession;
    const sessionGate = new Promise(resolve => { allowSession = resolve; });
    try {
      await connecting.route('**/session', async route => {
        await sessionGate;
        await route.continue();
      });
      await connecting.goto(app.url);
      await connecting.locator('#title').fill('连接期间修改的计划');
      allowSession();
      await connecting.waitForFunction(() => !document.getElementById('run').disabled);
      assert.equal(await connecting.locator('#title').inputValue(), '连接期间修改的计划');
      connecting.on('dialog', dialog => dialog.accept());
      await connecting.evaluate(() => {
        const original = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function () {
          if (this.name !== 'first.json') return original.call(this);
          await new Promise(resolve => { window.finishFirstImport = resolve; });
          const bytes = await original.call(this);
          window.firstImportRead = true;
          return bytes;
        };
      });
      const open = (name, title) => connecting.locator('#file').setInputFiles({
        name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({...sample, title})),
      });
      await open('first.json', '先选择的计划');
      await connecting.waitForFunction(() => !!window.finishFirstImport);
      await open('second.json', '后选择的计划');
      await connecting.getByText('已打开 second.json', {exact:true}).waitFor();
      await connecting.evaluate(() => window.finishFirstImport());
      await connecting.waitForFunction(() => window.firstImportRead);
      assert.equal(await connecting.locator('#title').inputValue(), '后选择的计划');
    } finally {
      allowSession();
      await connecting.close();
    }
    const page = await browser.newPage();
    page.on('dialog', dialog => dialog.accept());
    await page.goto(app.url);
    await page.getByText(/已载入启动时指定的计划/).waitFor();
    assert.equal(await page.locator('#title').inputValue(), initialPlan.title);
    assert.equal(await page.locator('#outcomes article').count(), 0);
    await page.getByRole('button', {name: '运行当前计划'}).click();
    const alternative = {...sample, title: '第二份计划', cases: [{...sample.cases[0], case_id: 'C-02'}]};
    await page.locator('#file').setInputFiles({name:'second.json', mimeType:'application/json',
      buffer: Buffer.from(JSON.stringify(alternative))});
    await page.waitForFunction(() => document.querySelectorAll('#outcomes article').length === 4);
    assert.ok(await page.locator('#retryStopped').isHidden());
    assert.match(await page.locator('#evidenceScope').innerText(), /已切换计划/);
    const link = page.getByRole('link', {name: '下载本轮计划'});
    const archive = await page.request.get(new URL(await link.getAttribute('href'), app.url).href);
    assert.deepEqual(await archive.json(), initialPlan);
    await page.locator('#run').click();
    await page.waitForFunction(() => document.querySelectorAll('#outcomes article').length === 2);
    assert.ok(await page.locator('#evidenceScope').isHidden());
    await page.locator('#scenario').fill('经办人修订了复验步骤说明');
    assert.match(await page.locator('#evidenceScope').innerText(), /当前计划已编辑/);
    const receipt = await page.request.get(new URL(await link.getAttribute('href'), app.url).href);
    assert.deepEqual(await receipt.json(), alternative);
    await page.locator('#run').click();
    await page.waitForFunction(() => !document.getElementById('run').disabled);
    assert.ok(await page.locator('#evidenceScope').isHidden());
    const current = await page.request.get(new URL(await link.getAttribute('href'), app.url).href);
    assert.equal((await current.json()).cases[0].scenario, '经办人修订了复验步骤说明');
    await page.reload();
    await page.waitForFunction(() => !document.getElementById('run').disabled);
    assert.equal(await page.locator('#scenario').inputValue(), '经办人修订了复验步骤说明');
    console.log('Studio kept historical evidence attached to the submitted plan and replayed the revised case.');
  } finally {
    if (browser) await browser.close();
    if (app) await app.close();
    await demo.close();
    await fs.rm(out, {recursive: true, force: true});
  }
}
verify(process.argv[2] || 'chromium').catch(e => {console.error(e); process.exitCode=1;});

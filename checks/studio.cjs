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
    const cases = [
      ['C-11', 'REQ-ALPHA', '导出原表'],
      ['C-12', 'REQ-BETA', '核对缺件'],
      ['C-13', 'REQ-ALPHA', '查看历史回执'],
    ].map(([case_id, requirement_id, scenario]) => ({
      ...sample.cases[0], case_id, requirement_id, scenario,
    }));
    await page.locator('#file').setInputFiles({
      name:'subset.json', mimeType:'application/json',
      buffer: Buffer.from(JSON.stringify({...sample, cases})),
    });
    await page.getByText('已打开 subset.json', {exact:true}).waitFor();
    await page.locator('#rangeMode').selectOption('subset');
    const filter = page.locator('#runFilter');
    const choices = page.locator('#runChoices input');
    const selectedCount = page.locator('#runSelectionStatus');
    const pickAll = page.getByRole('button', {name:'勾选筛选结果'});
    await filter.fill('req-alpha');
    assert.equal(await choices.count(), 2);
    await pickAll.click();
    await filter.fill('核对缺件');
    assert.equal(await choices.count(), 1);
    assert.equal(await choices.first().isChecked(), false);
    assert.match(await selectedCount.innerText(), /本轮已选 2 条/);
    await page.locator('#requirementPicker summary').click();
    await page.getByLabel('需求编号（每行一个）').fill('REQ-BETA\nREQ-ALP\nREQ-BETA');
    await page.getByRole('button', {name:'勾选这些需求的用例',exact:true}).click();
    assert.match(await page.locator('#requirementPickStatus').innerText(), /匹配 1 项需求，勾选 1 条用例.*REQ-ALP/);
    assert.ok(await choices.first().isChecked());
    assert.match(await selectedCount.innerText(), /本轮已选 3 条/);
    await filter.fill('C-11');
    await page.getByRole('button', {name:'取消筛选结果'}).click();
    await filter.fill('无匹配');
    assert.equal(await choices.count(), 0);
    assert.ok(await pickAll.isDisabled());
    assert.match(await selectedCount.innerText(), /本轮已选 2 条/);
    await page.locator('#run').click();
    await page.waitForFunction(() => !document.getElementById('run').disabled);
    assert.equal(await page.locator('#outcomes article').count(), 4);
    assert.doesNotMatch(await page.locator('#outcomes').innerText(), /C-11/);
    assert.match(await page.locator('#outcomes').innerText(), /C-12/);
    assert.match(await page.locator('#outcomes').innerText(), /C-13/);
    console.log('Studio preserved selected cases across filters and executed only the chosen subset.');
  } finally {
    if (browser) await browser.close();
    if (app) await app.close();
    await demo.close();
    await fs.rm(out, {recursive: true, force: true});
  }
}
verify(process.argv[2] || 'chromium').catch(e => {console.error(e); process.exitCode=1;});

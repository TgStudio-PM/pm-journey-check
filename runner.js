'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { validate, actions } = require('./plan');
const { writeReports } = require('./reports');
const { compare } = require('./comparison');
const { validateMarker, verifyTarget } = require('./version-check');

function targetsFrom(data) {
  if (!Array.isArray(data) || !data.length) throw Error('请至少配置一个目标版本');
  const versions = new Set();
  return data.map((t) => {
    if (
      typeof t?.version !== 'string' ||
      !t.version.trim() ||
      t.version !== t.version.trim() ||
      versions.has(t.version)
    )
      throw Error('每个目标需要唯一、非空的版本名称');
    versions.add(t.version);
    const address = new URL(t.baseUrl);
    if (
      !['http:', 'https:'].includes(address.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname) ||
      address.username ||
      address.password ||
      address.search ||
      address.hash
    )
      throw Error('目标地址须为本机 HTTP(S) 原型的入口目录');
    if (!address.pathname.endsWith('/')) address.pathname += '/';
    const target = { version: t.version, baseUrl: address.href };
    if (t.versionCheck !== undefined) target.versionCheck = validateMarker(t.versionCheck);
    return target;
  });
}
async function launch(channel) {
  const choices = channel === 'auto' ? ['chrome', 'msedge', 'chromium'] : [channel];
  if (choices.some((c) => !['chrome', 'msedge', 'chromium'].includes(c)))
    throw Error('浏览器可选 auto、chrome、msedge 或 chromium');
  for (const name of choices) {
    try {
      const browser = await chromium.launch({
        channel: name === 'chromium' ? undefined : name,
        headless: true,
      });
      return { browser, name };
    } catch (error) {
      if (choices.length === 1)
        throw Error('无法启动 ' + name + '，请检查浏览器安装。' + error.message.split('\n')[0]);
    }
  }
  throw Error('无法启动 Chrome、Edge 或 Playwright Chromium，请安装其中一个浏览器。');
}
async function scopeFor(page, scopes, timeout) {
  let root = page;
  for (const scope of scopes || []) {
    if (scope.role === 'row') {
      const options = { name: scope.cell, exact: true };
      const cell = page
        .getByRole('cell', options)
        .or(page.getByRole('rowheader', options))
        .or(page.getByRole('gridcell', options));
      root = root.getByRole('row').filter({ has: cell });
    } else root = root.getByRole(scope.role, { name: scope.name, exact: true });
    try {
      await root.waitFor({ state: 'visible', timeout });
    } catch (error) {
      const blocked = Error(
        '未能唯一定位操作范围「' + (scope.cell || scope.name) + '」。' + error.message
      );
      blocked.journeyResult = 'blocked';
      throw blocked;
    }
  }
  return root;
}
async function step(page, s, base, timeout) {
  const root = await scopeFor(page, s.within, timeout);
  const byLabel = () => root.getByLabel(s.label, { exact: true });
  const selection = () =>
    root
      .getByRole('combobox', { name: s.label, exact: true })
      .or(root.getByRole('listbox', { name: s.label, exact: true }))
      .or(byLabel());
  const byRole = () => root.getByRole(s.role, { name: s.name, exact: true });
  switch (s.action) {
    case 'visit': {
      const response = await page.goto(new URL(s.path, base).href, {
        waitUntil: 'domcontentloaded',
        timeout,
      });
      if (!response?.ok()) throw Error('页面未成功加载，HTTP ' + (response?.status() || '无响应'));
      return;
    }
    case 'click':
      await byRole().click({ timeout });
      return;
    case 'fill':
      await byLabel().fill(s.value, { timeout });
      return;
    case 'select':
      await selection().selectOption({ label: s.value }, { timeout });
      return;
    case 'check':
      await byLabel().check({ timeout });
      return;
    case 'uncheck':
      await byLabel().uncheck({ timeout });
      return;
    case 'back':
      await page.goBack({ waitUntil: 'domcontentloaded', timeout });
      return;
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout });
      return;
    case 'expectRole':
      await byRole().waitFor({ state: 'visible', timeout });
      return;
    case 'expectText':
      await root.getByText(s.text, { exact: true }).waitFor({ state: 'visible', timeout });
      return;
    case 'expectHidden':
      await byRole().waitFor({ state: 'hidden', timeout });
      return;
    case 'expectState': {
      const control = byRole();
      await control.waitFor({ state: 'visible', timeout });
      const deadline = Date.now() + timeout;
      do {
        const opts = { timeout: Math.max(1, deadline - Date.now()) };
        let actual;
        if (s.state === 'enabled' || s.state === 'disabled')
          actual = (await control.isEnabled(opts)) ? 'enabled' : 'disabled';
        else if (s.state === 'checked' || s.state === 'unchecked')
          actual = (await control.isChecked(opts)) ? 'checked' : 'unchecked';
        else
          actual = (await control.isEditable(opts))
            ? 'editable'
            : (await control.isEnabled(opts))
              ? 'readonly'
              : 'disabled';
        if (actual === s.state) return;
        if (Date.now() >= deadline) throw Error('预期控件为 ' + s.state + '，实际为 ' + actual);
        await new Promise((done) => setTimeout(done, 75));
      } while (true);
    }
    case 'expectPath':
      await page.waitForURL(new URL(s.path, base).href, { timeout, waitUntil: 'domcontentloaded' });
      return;
    case 'expectValue': {
      const field = selection();
      await field.waitFor({ state: 'visible', timeout });
      const deadline = Date.now() + timeout;
      let actual;
      do {
        actual = await field.inputValue({ timeout: Math.max(1, deadline - Date.now()) });
        if (actual === s.value) return;
        if (Date.now() < deadline) await new Promise((done) => setTimeout(done, 75));
      } while (Date.now() < deadline);
      throw Error('预期字段值为「' + s.value + '」，实际为「' + actual + '」');
    }
  }
}

async function runCase(browser, target, item, index, dir, timeout, capture) {
  const evidence = 'screenshots/' + index + '.png';
  const result = {
    case_id: item.case_id,
    requirement_id: item.requirement_id,
    scenario: item.scenario,
    version: target.version,
    result: 'blocked',
    evidence: '',
    screenshot: null,
    steps: [],
    reason: '',
    url: '',
  };
  let context, page;
  try {
    context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: 'zh-CN',
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    await context.route('**/*', (route) => {
      let targetUrl;
      try {
        targetUrl = new URL(route.request().url());
      } catch {
        return route.abort();
      }
      return targetUrl.origin === new URL(target.baseUrl).origin ? route.continue() : route.abort();
    });
    page = await context.newPage();
    for (const [i, s] of item.steps.entries()) {
      const entry = { number: i + 1, label: actions[s.action].label, step: s, status: 'blocked' };
      result.steps.push(entry);
      try {
        await step(page, s, target.baseUrl, timeout);
        entry.status = 'passed';
      } catch (error) {
        result.result =
          error.journeyResult || (s.action.startsWith('expect') ? 'failed' : 'blocked');
        entry.status = result.result;
        result.reason = error.message.replace(/\u001b\[[0-9;]*m/g, '').slice(0, 1800);
        break;
      }
      if (capture === 'steps' || (capture === 'checks' && s.action.startsWith('expect'))) {
        const shot = 'screenshots/' + index + '-S' + (i + 1) + '.png';
        try {
          await page.screenshot({ path: path.join(dir, shot), timeout, animations: 'disabled' });
          entry.screenshot = shot;
        } catch (error) {
          entry.captureError = error.message.split('\n')[0];
        }
      }
    }
    if (
      result.steps.length === item.steps.length &&
      result.steps.every((s) => s.status === 'passed')
    )
      result.result = 'passed';
    result.url = page.url();
    try {
      await page.screenshot({ path: path.join(dir, evidence), timeout, animations: 'disabled' });
      result.screenshot = evidence;
    } catch (error) {
      result.captureError = error.message.split('\n')[0];
    }
  } catch (error) {
    result.reason = error.message.split('\n')[0];
  } finally {
    if (context) await context.close().catch(() => {});
  }
  result.evidence = 'report.json · ' + index + (result.screenshot ? ' · ' + result.screenshot : '');
  return result;
}
async function run({
  plan,
  targets,
  output,
  channel = 'auto',
  timeout = 5000,
  capture = 'final',
  onProgress = () => {},
}) {
  validate(plan);
  const checked = targetsFrom(targets);
  if (!Number.isInteger(timeout) || timeout < 100 || timeout > 120000)
    throw Error('等待时间须在 100 至 120000 毫秒之间');
  if (!['final', 'checks', 'steps'].includes(capture))
    throw Error('截图范围可选 final、checks 或 steps');
  const { browser, name } = await launch(channel);
  try {
    await fs.mkdir(output, { recursive: true });
    const start = new Date(),
      dir = await fs.mkdtemp(
        path.join(path.resolve(output), start.toISOString().replace(/[:.]/g, '-') + '-')
      );
    await fs.mkdir(path.join(dir, 'screenshots'));
    const report = {
      schema: 1,
      title: plan.title,
      startedAt: start.toISOString(),
      browser: name,
      browserVersion: browser.version(),
      capture,
      targets: checked,
      targetChecks: [],
      results: [],
    };
    for (const [t, target] of checked.entries()) {
      const marker = await verifyTarget(target, timeout);
      report.targetChecks.push(marker);
      for (const [c, item] of plan.cases.entries()) {
        const id = 'T' + (t + 1) + '-C' + (c + 1);
        const result =
          marker.state === 'blocked'
            ? {
                case_id: item.case_id,
                requirement_id: item.requirement_id,
                scenario: item.scenario,
                version: target.version,
                result: 'blocked',
                reason: marker.detail,
                evidence: 'report.json · ' + id + ' · 目标版本核对',
                screenshot: null,
                url: '',
                steps: [],
              }
            : await runCase(browser, target, item, id, dir, timeout, capture);
        report.results.push({ id, ...result });
        onProgress({ version: target.version, case_id: item.case_id, result: result.result });
      }
    }
    report.finishedAt = new Date().toISOString();
    report.comparisons = compare(report);
    await writeReports(dir, plan, report);
    return { dir, report };
  } finally {
    await browser.close();
  }
}
module.exports = { run, targetsFrom };

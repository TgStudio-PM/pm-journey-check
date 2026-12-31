'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { validate, actions, alias, caseScope, isCsvDownload } = require('./plan');
const { writeReports } = require('./reports');
const { checkDownload } = require('./csv-download');
const { compare } = require('./comparison');
const { validateMarker, verifyTarget } = require('./version-check');

function endpoint(t) {
  if (!t || typeof t.baseUrl !== 'string') throw Error('请提供本机系统入口 baseUrl');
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
  const config = { baseUrl: address.href };
  if (t.versionCheck !== undefined) config.versionCheck = validateMarker(t.versionCheck);
  return config;
}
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
    const target = { version: t.version, ...endpoint(t) };
    if (t.apps !== undefined) {
      if (!t.apps || typeof t.apps !== 'object' || Array.isArray(t.apps))
        throw Error('apps 须按系统代号列出入口');
      target.apps = Object.fromEntries(
        Object.entries(t.apps).map(([key, value]) => [alias(key), endpoint(value)])
      );
    }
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
async function seeNativeConfirm(page, control, check, timeout) {
  let observed;
  const answer = page.waitForEvent('dialog', { timeout }).then(async (dialog) => {
    const type = dialog.type(), message = dialog.message();
    const matches = type === 'confirm' && message === check.message;
    const response = matches ? check.response : 'dismiss';
    if (response === 'accept') await dialog.accept();
    else await dialog.dismiss();
    observed = { type, message, response };
    return matches;
  });
  try {
    const [matches] = await Promise.all([answer, control.click({ timeout })]);
    if (!matches) throw Error('浏览器弹窗类型或文字与计划不符，已取消弹窗');
    return observed;
  } catch (error) {
    if (observed) error.nativeDialog = observed;
    throw error;
  }
}

async function step(page, s, base, timeout, saved) {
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
    case 'captureValue': {
      const field = selection();
      await field.waitFor({ state: 'visible', timeout });
      const value = await field.evaluate(
        (control) => {
          if (
            !['INPUT', 'TEXTAREA', 'SELECT'].includes(control.tagName) ||
            ['password', 'hidden', 'file'].includes(control.type)
          )
            throw Error('请选取用于交接的可见普通业务字段');
          return control.value;
        },
        undefined,
        { timeout }
      );
      if (!value.trim()) throw Error('来源字段为空，无法交接');
      saved.set(s.as, value);
      return;
    }
    case 'fillFrom':
      await byLabel().fill(saved.get(s.from), { timeout });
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
    case 'expectNativeConfirm':
      return { nativeDialog: await seeNativeConfirm(page, byRole(), s, timeout) };
    case 'expectCsvCell':
    case 'expectCsvRowCount':
    case 'expectCsvKeys':
      return { csvDownload: await checkDownload(page, byRole(), s, timeout) };
    case 'expectRoleCount': {
      const options = s.name ? { name: s.name, exact: true } : {};
      const matches = root.getByRole(s.role, options).filter({ visible: true });
      const deadline = Date.now() + timeout;
      for (;;) {
        const actualCount = await matches.count();
        if (actualCount === s.count) return { actualCount };
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          const error = Error('预期数量为 ' + s.count + '，实际数量为 ' + actualCount);
          error.actualCount = actualCount;
          throw error;
        }
        await new Promise((done) => setTimeout(done, Math.min(75, remaining)));
      }
    }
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
    case 'expectValueFrom':
    case 'expectValue': {
      const expected = s.action === 'expectValueFrom' ? saved.get(s.from) : s.value;
      const field = selection();
      await field.waitFor({ state: 'visible', timeout });
      const deadline = Date.now() + timeout;
      let actual;
      do {
        try {
          actual = await field.inputValue({ timeout: Math.max(1, deadline - Date.now()) });
        } catch (error) {
          if (actual !== undefined && error.name === 'TimeoutError') break;
          throw error;
        }
        if (actual === expected) return;
        if (Date.now() < deadline) await new Promise((done) => setTimeout(done, 75));
      } while (Date.now() < deadline);
      throw Error('预期字段值为「' + expected + '」，实际为「' + actual + '」');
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
  const saved = new Map();
  const origins = new Set([new URL(target.baseUrl).origin]);
  for (const s of item.steps) {
    if (s.app) origins.add(new URL(target.apps[s.app].baseUrl).origin);
  }
  try {
    context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: 'zh-CN',
      serviceWorkers: 'block',
      acceptDownloads: item.steps.some(s => isCsvDownload(s.action)),
    });
    await context.route('**/*', (route) => {
      let targetUrl;
      try {
        targetUrl = new URL(route.request().url());
      } catch {
        return route.abort();
      }
      return origins.has(targetUrl.origin) ? route.continue() : route.abort();
    });
    page = await context.newPage();
    for (const [i, s] of item.steps.entries()) {
      const entry = { number: i + 1, label: actions[s.action].label, step: s, status: 'blocked' };
      result.steps.push(entry);
      try {
        const details = await step(page, s, s.app ? target.apps[s.app].baseUrl : target.baseUrl, timeout, saved);
        Object.assign(entry, details);
        entry.status = 'passed';
      } catch (error) {
        if (Number.isSafeInteger(error.actualCount)) entry.actualCount = error.actualCount;
        if (error.csvDownload) entry.csvDownload = error.csvDownload;
        if (error.nativeDialog) entry.nativeDialog = error.nativeDialog;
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
  caseIds,
  continuation,
  onProgress = () => {},
  shouldStop = () => false,
}) {
  validate(plan);
  const scope = caseScope(plan, caseIds),
    chosen = new Set(scope.selected);
  const checked = targetsFrom(targets);
  const pendingByVersion = new Map();
  for (const { version, case_id } of continuation?.pending || []) {
    if (!pendingByVersion.has(version)) pendingByVersion.set(version, new Set());
    pendingByVersion.get(version).add(case_id);
  }
  const selected = plan.cases.map((item, index) => ({ item, index })).filter(({ item }) => chosen.has(item.case_id));
  const scheduled = checked.map((target) =>
    continuation
      ? selected.filter(({ item }) => pendingByVersion.get(target.version)?.has(item.case_id))
      : selected
  );
  const requested = checked.flatMap((target, index) => scheduled[index].map(({ item }) => ({
    version: target.version,
    case_id: item.case_id,
  })));
  if (continuation && requested.length !== continuation.pending.length)
    throw Error('续跑用例与原计划或目标版本不匹配');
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
      scope,
      targets: checked,
      targetChecks: [],
      results: [],
    };
    if (continuation) report.continuation = { fromRunId: continuation.fromRunId, scheduled: requested };
    targetsLoop: for (const [t, target] of checked.entries()) {
      if (shouldStop()) break;
      if (!scheduled[t].length) continue;
      const primary = await verifyTarget(target, timeout);
      report.targetChecks.push(primary);
      const appChecks = new Map();
      for (const { item, index } of scheduled[t]) {
        if (shouldStop()) break targetsLoop;
        let marker = primary;
        for (const app of new Set(item.steps.map((s) => s.app).filter(Boolean))) {
          if (!appChecks.has(app)) {
            const check =
              target.apps && Object.hasOwn(target.apps, app)
                ? await verifyTarget({ ...target.apps[app], version: target.version }, timeout)
                : { version: target.version, state: 'blocked', detail: '本版本未配置此系统入口' };
            const named = { ...check, app, detail: app + ' · ' + check.detail };
            appChecks.set(app, named);
            report.targetChecks.push(named);
          }
          if (marker.state !== 'blocked' && appChecks.get(app).state === 'blocked')
            marker = appChecks.get(app);
        }
        const id = 'T' + (t + 1) + '-C' + (index + 1);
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
    const pending = requested.slice(report.results.length);
    if (pending.length) report.interrupted = {pending};
    report.finishedAt = new Date().toISOString();
    report.comparisons = compare(report);
    await writeReports(dir, plan, report);
    return { dir, report };
  } finally {
    await browser.close();
  }
}
module.exports = { run, targetsFrom };

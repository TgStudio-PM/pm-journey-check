'use strict';
const fs = require('node:fs/promises'),
  path = require('node:path');
const { createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { ZipFile } = require('yazl');
const { html } = require('./html-report');
const { createHash } = require('node:crypto');
const { describeStep, describeNativeDialog } = require('./plan');
const { csvObservation } = require('./csv-download');
function revision(item) {
  function ordered(value) {
    if (Array.isArray(value)) return value.map(ordered);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, ordered(value[k])])
      );
    return value;
  }
  const steps = ordered(item.steps);
  const behavior = JSON.stringify([item.requirement_id, item.case_id, item.scenario, steps]);
  return createHash('sha256').update(behavior, 'utf8').digest('hex');
}
function csv(rows) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            let s = String(value);
            if (/^\s*[=+@-]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(',')
      )
      .join('\r\n') +
    '\r\n'
  );
}
function escape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/([\\`*_{}\[\]()|])/g, '\\$1')
    .replace(/[\r\n]+/g, ' ');
}
function markdown(report) {
  const out = [
    '# ' + escape(report.title),
    '',
    '浏览器　' + escape(report.browser) + ' ' + escape(report.browserVersion),
    '',
    '执行时间　' + report.startedAt,
    '',
    '本次记录浏览器实际执行的步骤、断言和到达的页面。业务签收由需求负责人核对。',
    '',
    '[本轮复验计划](plan.json) 包含所选用例的完整步骤，可重新载入工作台。',
    '',
  ];
  if (report.scope?.omitted.length)
    out.push(
      '本轮仅复验　' + report.scope.selected.map(escape).join('、'),
      '',
      '本轮未执行　' + report.scope.omitted.map(escape).join('、'),
      ''
    );
  if (report.continuation)
    out.push(
      '## 续跑范围',
      '',
      '接续批次　' + escape(report.continuation.fromRunId),
      '',
      ...report.continuation.scheduled.map(({version, case_id}) =>
        '- ' + escape(version) + ' · ' + escape(case_id)),
      ''
    );
  if (report.interrupted)
    out.push(
      '## 停止后未开始的用例',
      '',
      ...report.interrupted.pending.map(({version, case_id}) =>
        '- ' + escape(version) + ' · ' + escape(case_id)),
      ''
    );
  if (report.targetChecks?.length) {
    out.push('## 目标版本核对', '');
    for (const target of report.targetChecks) {
      out.push('- ' + escape(target.version) + ' · ' + escape(target.detail));
      if (target.url) out.push('  - 版本文件　' + escape(target.url));
      if (target.sha256) out.push('  - 实际 SHA-256　' + target.sha256);
      if (target.expectedSha256) out.push('  - 预期 SHA-256　' + target.expectedSha256);
      if (target.expectedText !== undefined)
        out.push('  - 预期文字　' + escape(target.expectedText));
      if (target.actualText !== undefined) out.push('  - 实际文字　' + escape(target.actualText));
    }
    out.push('');
  }
  if (report.comparisons?.length) {
    out.push(
      '## 同一路径的版本对照',
      '',
      '| 用例 | 基线 | 对照版 | 本轮观察 |',
      '| --- | --- | --- | --- |'
    );
    for (const c of report.comparisons)
      out.push(
        '| ' +
          [c.case_id, c.baseline + ' · ' + c.before, c.candidate + ' · ' + c.after, c.outcome]
            .map(escape)
            .join(' | ') +
          ' |'
      );
    out.push('');
  }
  for (const r of report.results) {
    out.push(
      '## ' + escape(r.version) + ' · ' + escape(r.case_id) + ' · ' + r.result,
      '',
      '需求　' + escape(r.requirement_id) + '　场景　' + escape(r.scenario),
      '',
      '到达页面　' + escape(r.url || '未进入页面'),
      '',
      '| 步骤 | 操作 | 目标或预期 | 执行结果 |',
      '| --- | --- | --- | --- |'
    );
    for (const s of r.steps) {
      const description = describeStep(s.step);
      const observation = csvObservation(s.csvDownload);
      const nativeDialog = describeNativeDialog(s.nativeDialog);
      out.push(
        '| ' +
          s.number +
          ' | ' +
          escape(s.label) +
          ' | ' +
          escape(description) +
          (Number.isSafeInteger(s.actualCount) ? ' · 实际数量 ' + s.actualCount : '') +
          (s.csvDownload ? ' · 下载 ' + escape(s.csvDownload.name) + ' · SHA-256 ' + s.csvDownload.sha256 : '') +
          (observation ? ' · ' + escape(observation) : '') +
          (nativeDialog ? ' · ' + escape(nativeDialog) : '') +
          ' | ' +
          s.status +
          (s.screenshot ? ' [画面](' + s.screenshot + ')' : '') +
          ' |'
      );
    }
    if (r.reason) out.push('', '停止原因　' + escape(r.reason));
    if (r.screenshot) out.push('', '[查看实际页面](' + r.screenshot + ')');
    else if (r.captureError) out.push('', '截图未保存　' + escape(r.captureError));
    out.push('');
  }
  return out.join('\n');
}
async function writeReports(dir, plan, report) {
  const selected = new Set(report.scope.selected);
  const replayPlan = { ...plan, cases: plan.cases.filter(item => selected.has(item.case_id)) };
  await fs.writeFile(path.join(dir, 'plan.json'), JSON.stringify(replayPlan, null, 2) + '\n');
  const revisions = new Map(plan.cases.map((c) => [c.case_id, revision(c)]));
  const runId = path.basename(dir);
  report.run_id = runId;
  for (const r of report.results) r.case_revision = revisions.get(r.case_id);
  await fs.writeFile(
    path.join(dir, 'cases.csv'),
    csv([
      ['case_id', 'requirement_id', 'scenario', 'case_revision'],
      ...plan.cases.map((c) => [c.case_id, c.requirement_id, c.scenario, revisions.get(c.case_id)]),
    ])
  );
  await fs.writeFile(
    path.join(dir, 'runs.csv'),
    csv([
      ['case_id', 'version', 'result', 'evidence', 'case_revision', 'run_id'],
      ...report.results.map((r) => [
        r.case_id,
        r.version,
        r.result,
        r.evidence,
        r.case_revision,
        runId,
      ]),
    ])
  );
  await fs.writeFile(path.join(dir, 'report.md'), markdown(report));
  await fs.writeFile(path.join(dir, 'report.html'), html(report));
  const zip = new ZipFile();
  const artifacts = ['report.html', 'report.md', 'report.json', 'cases.csv', 'runs.csv', 'plan.json'];
  for (const r of report.results) {
    if (r.screenshot) artifacts.push(r.screenshot);
    for (const s of r.steps) if (s.screenshot) artifacts.push(s.screenshot);
  }
  report.screenshotSha256 = {};
  for (const file of artifacts.filter((name) => name.startsWith('screenshots/'))) {
    report.screenshotSha256[file] = createHash('sha256')
      .update(await fs.readFile(path.join(dir, file)))
      .digest('hex');
  }
  await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  for (const file of artifacts) zip.addFile(path.join(dir, file), file);
  const archive = path.join(dir, 'journey-evidence.zip');
  const stream = zip.outputStream;
  zip.on('error', (error) => stream.destroy(error));
  const finished = pipeline(stream, createWriteStream(archive + '.tmp', { flags: 'wx' }));
  zip.end();
  await finished;
  await fs.rename(archive + '.tmp', archive);
}
module.exports = { csv, markdown, writeReports, revision };

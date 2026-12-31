'use strict';
const { describeStep, describeNativeDialog } = require('./plan');
const { csvObservation } = require('./csv-download');
function text(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}
function localImage(file) {
  return typeof file === 'string' && /^screenshots\/T\d+-C\d+(?:-S\d+)?\.png$/.test(file)
    ? file
    : null;
}
function screenshot(file, label) {
  return localImage(file) ? '<a href="' + file + '">' + text(label) + '</a>' : '';
}
function section(r) {
  const rows = r.steps
    .map((s) => {
      const args = describeStep(s.step);
      const observation = csvObservation(s.csvDownload);
      const nativeDialog = describeNativeDialog(s.nativeDialog);
      return (
        '<tr><td>' +
        s.number +
        '</td><td>' +
        text(s.label) +
        '</td><td>' +
        text(args) +
        '</td><td>' +
        text(s.status) +
        '</td><td>' +
        (Number.isSafeInteger(s.actualCount) ? '<p>实际数量 ' + s.actualCount + '</p>' : '') +
        (s.csvDownload ? '<p>' + text(s.csvDownload.name) + ' · ' + s.csvDownload.bytes +
          ' 字节<br>SHA-256 ' + text(s.csvDownload.sha256) + '</p>' : '') +
        (observation ? '<p>' + text(observation) + '</p>' : '') +
        (nativeDialog ? '<p>' + text(nativeDialog) + '</p>' : '') +
        screenshot(s.screenshot, '查看步骤画面') +
        '</td></tr>'
      );
    })
    .join('');
  return (
    '<details id="' +
    text(r.id) +
    '" ' +
    (r.result === 'passed' ? '' : 'open') +
    '><summary>' +
    text(r.version) +
    ' · ' +
    text(r.case_id) +
    ' · ' +
    text(r.result) +
    '</summary><p>' +
    text(r.scenario) +
    '　需求 ' +
    text(r.requirement_id) +
    '</p><p>实际页面　' +
    text(r.url || '未进入页面') +
    '</p><div class="scroll"><table><thead><tr><th>步骤</th><th>操作</th><th>目标或预期</th><th>结果</th><th>证据</th></tr></thead><tbody>' +
    rows +
    '</tbody></table></div>' +
    (r.reason ? '<pre>' + text(r.reason) + '</pre>' : '') +
    '<p>' +
    screenshot(r.screenshot, '查看最终画面') +
    '</p></details>'
  );
}
function html(report) {
  const checks = report.targetChecks?.length
    ? '<h2>目标版本核对</h2><ul>' +
      report.targetChecks
        .map(
          (c) =>
            '<li>' +
            text(c.version) +
            ' · ' +
            text(c.detail) +
            (c.url ? '<br>文件　' + text(c.url) : '') +
            (c.actualText !== undefined ? '<br>实际文字　' + text(c.actualText) : '') +
            (c.expectedText !== undefined ? '<br>预期文字　' + text(c.expectedText) : '') +
            (c.sha256 ? '<br>实际 SHA-256　' + text(c.sha256) : '') +
            '</li>'
        )
        .join('') +
      '</ul>'
    : '';
  const comparisons = report.comparisons || [];
  const table = comparisons.length
    ? '<h2>同一路径的版本对照</h2><div class="scroll"><table><thead><tr><th>用例</th><th>基线</th><th>对照版</th><th>本轮观察</th><th>执行记录</th></tr></thead><tbody>' +
      comparisons
        .map(
          (c) =>
            '<tr><td>' +
            text(c.case_id) +
            '</td><td>' +
            text(c.baseline) +
            ' · ' +
            text(c.before) +
            '</td><td>' +
            text(c.candidate) +
            ' · ' +
            text(c.after) +
            '</td><td>' +
            text(c.outcome) +
            '</td><td><a href="#' +
            text(c.baselineId) +
            '">基线</a> / <a href="#' +
            text(c.candidateId) +
            '">对照版</a></td></tr>'
        )
        .join('') +
      '</tbody></table></div>'
    : '';
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    text(report.title) +
    '</title><style>body{margin:0 auto;max-width:1100px;padding:24px;font:16px/1.6 system-ui,sans-serif;color:#243c3b;background:#f6f9f7}h1{font-size:1.8rem}h2{font-size:1.25rem}table{width:100%;border-collapse:collapse;background:white}td,th{text-align:left;border:1px solid #cdd8d2;padding:7px;overflow-wrap:anywhere}details{background:white;border:1px solid #c9d4d0;border-radius:6px;margin:10px 0;padding:12px;scroll-margin-top:16px}details:target{border:2px solid #397460}summary{cursor:pointer;font-weight:bold}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#075b49}.scroll{overflow:auto}</style><main><h1>' +
    text(report.title) +
    '</h1><p>' +
    text(report.startedAt) +
    ' · ' +
    text(report.browser) +
    ' ' +
    text(report.browserVersion) +
    '</p><p>本轮记录 ' +
    report.results.length +
    ' 条版本用例。截图相对于本报告目录保存。可下载<a href="plan.json" download>本轮复验计划</a>在工作台重新运行。</p>' +
    (report.scope?.omitted.length
      ? '<p>本轮仅复验　' +
        text(report.scope.selected.join('、')) +
        '<br>本轮未执行　' +
        text(report.scope.omitted.join('、')) +
        '</p>'
      : '') +
    (report.continuation
      ? '<h2>续跑范围</h2><p>接续批次　' + text(report.continuation.fromRunId) + '</p><ul>' +
        report.continuation.scheduled.map(({version, case_id}) =>
          '<li>' + text(version) + ' · ' + text(case_id) + '</li>').join('') +
        '</ul>'
      : '') +
    (report.interrupted
      ? '<h2>停止后未开始的用例</h2><ul>' +
        report.interrupted.pending.map(({version, case_id}) =>
          '<li>' + text(version) + ' · ' + text(case_id) + '</li>').join('') +
        '</ul>'
      : '') +
    checks +
    table +
    '<h2>操作与实际结果</h2>' +
    report.results.map(section).join('') +
    '</main></html>'
  );
}
module.exports = { html };

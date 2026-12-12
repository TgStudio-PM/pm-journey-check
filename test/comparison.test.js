'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { compare } = require('../comparison'),
  { html } = require('../html-report');
function result(version, id, result, stop) {
  return {
    version,
    id: version + '-' + id,
    case_id: id,
    requirement_id: 'R',
    scenario: '保存后刷新',
    result,
    steps: [1, 2, 3]
      .map((number) => ({
        number,
        status: number === stop ? result : 'passed',
        step: { action: 'expectText', text: '<例外>' },
        label: '核对可见文本',
      }))
      .slice(0, stop || 3),
  };
}
test('两版结论保留原阻点和新阻点，阻塞不归因为回归', () => {
  const targets = [{ version: '基线' }, { version: '候选' }, { version: '复验' }];
  const results = [
    result('基线', 'A', 'failed', 2),
    result('候选', 'A', 'failed', 3),
    result('复验', 'A', 'passed'),
    result('基线', 'B', 'passed'),
    result('候选', 'B', 'blocked', 1),
    result('复验', 'B', 'failed', 2),
  ];
  const rows = compare({ targets, results });
  assert.deepEqual(
    rows.map((c) => c.outcome),
    ['通过原失败步骤，后续仍失败', '有阻塞，待复验', '基线失败，本版通过', '本版出现失败']
  );
  assert.equal(rows[0].baselineStop, 2);
  assert.equal(rows[0].candidateStop, 3);
});
test('单个版本只报告实际执行，HTML 保留原文为普通文本', () => {
  const r = result('A', 'C', 'failed', 1);
  r.reason = '<img src=x>';
  r.screenshot = 'screenshots/T1-C1.png';
  const report = { title: '<校验>', browser: 'chrome', targets: [{ version: 'A' }], results: [r] };
  assert.deepEqual(compare(report), []);
  const page = html(report);
  assert.ok(page.includes('&lt;img src=x&gt;'));
  assert.ok(!page.includes('<img src=x>'));
  assert.ok(page.includes('href="screenshots/T1-C1.png"'));
});

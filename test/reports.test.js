'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { csv, markdown } = require('../reports');
test('导出的 UTF-8 CSV 转义换行、引号并保留非 ASCII', () => {
  const result = csv([
    ['ID', '说明'],
    ['001', '备注,"甲"\n乙'],
    ['=1+1', ''],
  ]);
  assert.equal(result.charCodeAt(0), 0xfeff);
  assert.ok(result.includes('"备注,""甲""\n乙"'));
  assert.ok(result.includes('"\'=1+1"'));
});
test('报告包含实际步骤及中断原因，截图路径可直接打开', () => {
  const report = {
    title: '复验',
    browser: 'chrome',
    browserVersion: 'test',
    startedAt: '2026-01-01',
    results: [
      {
        id: 'T1-C1',
        version: 'v1',
        case_id: 'C1',
        requirement_id: 'R1',
        scenario: '重新进入',
        result: 'failed',
        url: 'http://localhost/detail',
        reason: '预期不同',
        steps: [
          {
            number: 1,
            label: '核对字段值',
            step: { action: 'expectValue', value: 'a' },
            status: 'failed',
          },
        ],
        screenshot: 'screenshots/T1-C1.png',
      },
    ],
  };
  const md = markdown(report);
  assert.match(md, /预期不同/);
  assert.match(md, /screenshots\/T1-C1.png/);
  assert.match(md, /核对字段值/);
});

'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { validate, describeStep } = require('../plan'),
  { revision } = require('../reports');
const plan = require('../examples/scoped-plan.json');
test('多层表格/行/弹窗范围和控件状态可被计划及报告识别', () => {
  validate(plan);
  const click = plan.cases[0].steps[2];
  assert.match(describeStep(click), /单元格「A-17」所在行/);
});
test('空行定位、非法范围或在导航步骤中使用范围被拒绝', () => {
  for (const fn of [
    (c) => (c.steps[2].within[1].cell = ''),
    (c) => (c.steps[0].within = []),
    (c) => (c.steps[2].within[0].role = 'unknown'),
    (c) => (c.steps[4].state = 'maybe'),
  ]) {
    const p = structuredClone(plan);
    fn(p.cases[0]);
    assert.throws(() => validate(p), /第 .* 步/);
  }
});
test('相同嵌套定位的键序不影响路径版本', () => {
  const a = plan.cases[0],
    b = structuredClone(a);
  b.steps[2].within[1] = { cell: 'A-17', role: 'row' };
  assert.equal(revision(a), revision(b));
});

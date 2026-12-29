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

test('数量为非负整数，可省略名称，用例版本反映数量变化', () => {
  const planWithCount = structuredClone(plan);
  const item = planWithCount.cases[0];
  const count = { action: 'expectRoleCount', role: 'row', count: 0 };
  item.steps.push(count);
  validate(planWithCount);
  assert.equal(describeStep(count), '控件角色「row」，预期数量「0」');
  const baseline = revision(item);
  count.count = 1;
  assert.notEqual(revision(item), baseline);
  for (const value of [undefined, null, '0', -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    count.count = value;
    assert.throws(() => validate(planWithCount), /预期数量须为非负整数/);
  }
  count.count = 0;
  count.name = 23;
  assert.throws(() => validate(planWithCount), /可见名称须为文本/);
  delete count.name;
  count.role = 'separator';
  assert.throws(() => validate(planWithCount), /控件角色不在可选范围内/);
});

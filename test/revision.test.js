'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { revision } = require('../reports');
const item = {
  requirement_id: 'R',
  case_id: 'C',
  scenario: '保存',
  steps: [
    { action: 'visit', path: 'index.html' },
    { action: 'expectText', text: '已保存' },
  ],
};
test('操作相同时 JSON 键顺序不改变标识', () => {
  const copy = structuredClone(item);
  copy.steps[0] = { path: 'index.html', action: 'visit' };
  assert.equal(revision(item), revision(copy));
});
test('预期结果、步骤顺序或关联需求变化会产生新的路径版本', () => {
  for (const change of [
    (c) => (c.steps[1].text = '完成'),
    (c) => c.steps.reverse(),
    (c) => (c.requirement_id = 'R2'),
  ]) {
    const copy = structuredClone(item);
    change(copy);
    assert.notEqual(revision(item), revision(copy));
  }
});

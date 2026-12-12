'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { caseScope } = require('../plan'),
  { args } = require('../cli'),
  plan = require('../example-plan.json');
test('单点复验选择采用计划顺序、拒绝空范围和不存在的编号', () => {
  assert.deepEqual(caseScope(plan), { selected: ['C-01', 'C-02'], omitted: [] });
  assert.deepEqual(caseScope(plan, ['C-02']), { selected: ['C-02'], omitted: ['C-01'] });
  assert.deepEqual(caseScope(plan, ['C-02', 'C-01']).selected, ['C-01', 'C-02']);
  for (const ids of [[], ['C-01', 'C-01'], ['无此用例'], 'C-01'])
    assert.throws(() => caseScope(plan, ids));
  assert.deepEqual(args(['demo', '--case', 'C-02', '--case', 'C-01']).options.caseIds, [
    'C-02',
    'C-01',
  ]);
  assert.equal(args(['studio', '--plan', '交接目录/plan.json', '--targets', 'targets.json']).options.plan, '交接目录/plan.json');
  assert.throws(() => args(['studio', '--case', 'C-01']));
  assert.equal(args(['studio', '--open', '--browser', 'msedge']).options.open, true);
  assert.throws(() => args(['studio', '--open', '--open']));
  assert.throws(() => args(['run', '--open']));
});

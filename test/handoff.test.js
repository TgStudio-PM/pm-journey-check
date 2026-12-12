'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate, describeStep } = require('../plan');
const { targetsFrom } = require('../runner');
const sample = require('../examples/handoff-plan.json');
test('回执核对可从具名本地应用读取并使用本用例业务编号', () => {
  validate(sample);
  assert.match(describeStep(sample.cases[0].steps[4]), /receipt/);
  const target = {
    version: 'A',
    baseUrl: 'http://localhost:3001/',
    apps: { receipt: { baseUrl: 'http://localhost:3002' } },
  };
  assert.equal(targetsFrom([target])[0].apps.receipt.baseUrl, 'http://localhost:3002/');
  target.apps.receipt.baseUrl = 'https://example.com';
  assert.throws(() => targetsFrom([target]), /本机/);
});
test('拒绝未记录、跨用例、重复的保存名称与无效系统代号', () => {
  const make = () => structuredClone(sample);
  const orphan = make();
  orphan.cases[0].steps.splice(3, 1);
  assert.throws(() => validate(orphan), /尚未记下/);
  const duplicated = make();
  duplicated.cases[0].steps.splice(3, 0, duplicated.cases[0].steps[3]);
  assert.throws(() => validate(duplicated), /重复/);
  const separate = make();
  separate.cases.push({ ...orphan.cases[0], case_id: 'C-05' });
  assert.throws(() => validate(separate), /C-05.*尚未记下/);
  const invalid = make();
  invalid.cases[0].steps[4].app = 'http://localhost';
  assert.throws(() => validate(invalid), /系统代号/);
});

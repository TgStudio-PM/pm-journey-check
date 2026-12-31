'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { validate } = require('../plan'),
  { targetsFrom } = require('../runner'),
  { args } = require('../cli');
const sample = require('../example-plan.json');
test('读取计划时保留 UTF-8 原文并拒绝损坏字节', () => {
  const { readJSON } = require('../plan');
  assert.deepEqual(readJSON(Buffer.from('\uFEFF{"title":"复验�"}')), { title: '复验�' });
  const broken = Buffer.concat([Buffer.from('{"title":"'), Buffer.from([0xff]), Buffer.from('"}')]);
  assert.throws(() => readJSON(broken), /UTF-8/);
  assert.throws(() => readJSON(Buffer.from('{')), SyntaxError);
});
test('示例计划每条用例有入口和显式核对步骤', () => assert.equal(validate(sample).cases.length, 2));
test('不完整的步骤定位到用例及步号', () => {
  const p = structuredClone(sample);
  p.cases[0].steps[2].name = ' ';
  assert.throws(() => validate(p), /C-01 第 3 步/);
});
test('重复编号和只有操作没有断言的计划拒绝运行', () => {
  const p = structuredClone(sample);
  p.cases[1].case_id = p.cases[0].case_id;
  assert.throws(() => validate(p), /重复/);
  p.cases.pop();
  p.cases[0].steps = [{ action: 'visit', path: 'index.html' }];
  assert.throws(() => validate(p), /核对步骤/);
});
test('目标为本机目录，入口限制为相对路径', () => {
  assert.equal(
    targetsFrom([{ version: 'A', baseUrl: 'http://127.0.0.1:8000/proto' }])[0].baseUrl,
    'http://127.0.0.1:8000/proto/'
  );
  for (const url of ['https://example.com/', 'file:///path', 'http://localhost:8080/?foo=1'])
    assert.throws(() => targetsFrom([{ version: 'A', baseUrl: url }]));
  for (const value of ['https://example.com', '../parent.html', '//example.com', '\\outside']) {
    const p = structuredClone(sample);
    p.cases[0].steps[0].path = value;
    assert.throws(() => validate(p));
  }
});
test('CLI 只接受声明的选项', () => {
  assert.equal(args(['demo', '--browser', 'msedge']).options.browser, 'msedge');
  for (const v of [
    ['run', '--plan', 'a'],
    ['demo', '--browser'],
    ['demo', '--output', 'a', '--output', 'b'],
  ])
    assert.throws(() => args(v));
});

test('导出记录清单使用逐行精确标识，拒绝重复、空行和非文本', () => {
  const p = structuredClone(sample);
  const check = {action:'expectCsvKeys', role:'link', name:'导出', keyColumn:'记录号'};
  p.cases[0].steps.push(check);
  for (const expected of [undefined, null, '7', [7], [''], ['  '], ['A\nB'], ['007','007']]) {
    check.expectedKeys = expected;
    assert.throws(() => validate(p), /预期标识/);
  }
  check.expectedKeys = ['007', '7'];
  validate(p);
  check.expectedKeys = [];
  validate(p);
});

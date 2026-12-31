'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const { checkCell, countRows, checkKeys } = require('../csv-download');
const check = {keyColumn:'记录号', keyValue:'007', column:'说明'};
test('下载表按精确文本查找唯一记录，保留引号、换行与空值', () => {
  const csv = '\uFEFF记录号,说明\r\n7,其他\r\n007,"第一行,甲\r\n第""二""行"\r\n8,';
  assert.deepEqual(checkCell(csv,check), {line:3,actual:'第一行,甲\n第"二"行'});
  assert.deepEqual(checkCell(csv,{...check,keyValue:'8'}), {line:5,actual:''});
});
test('缺列、重复记录和格式错误不能作为依据', () => {
  for (const [data, expected] of [
    ['记录号,备注\n007,ok', /缺少列/],
    ['说明,说明', /重复列名/],
    ['记录号,说明\n007,ok\n007,again', /匹配多行/],
    ['记录号,说明\n7,ok', /找不到/],
    ['记录号,说明\n007,ok\n8', /列数/],
    ['记录号,说明\n007,"missing', /引号/],
  ]) assert.throws(() => checkCell(data,check), expected);
});

test('记录数按 CSV 记录核对，保留空单元格、前导零和跨行引文', () => {
  const csv = '\uFEFF记录号,说明\r\n7,其他\r\n007,"第一行,甲\r\n第""二""行"\r\n\r\n,\r\n8,';
  assert.deepEqual(countRows(csv,{}), {matchedRows:4,totalRows:4});
  assert.deepEqual(countRows(csv,{column:'记录号',value:'007'}), {matchedRows:1,totalRows:4});
  assert.deepEqual(countRows(csv,{column:'说明',value:''}), {matchedRows:2,totalRows:4});
  assert.deepEqual(countRows('记录号,说明\n',{}), {matchedRows:0,totalRows:0});
  assert.deepEqual(countRows('说明\n""\n',{}), {matchedRows:1,totalRows:1});
});
test('记录数零命中不能掩盖表头或行结构错误', () => {
  for (const [csv, expected] of [
    ['', /缺少表头/],
    ['批次,批次', /重复列名/],
    ['记录号,说明\n短行', /第 2 行列数/],
    ['记录号,说明\n007,"未闭合', /引号/],
  ]) assert.throws(() => countRows(csv,{}), expected);
  assert.throws(() => countRows('记录号,说明',{column:'批次',value:'A'}), /缺少列/);
});

test('导出条数相同也要找出额外、重复、缺失与空标识', () => {
  const csv = '记录号,说明\n007,A\n007,B\n9,清单外\n,缺编号';
  const check = {keyColumn:'记录号', expectedKeys:['007','008','009','010']};
  assert.equal(countRows(csv,{}).matchedRows, check.expectedKeys.length);
  assert.deepEqual(checkKeys(csv, check), {
    matchedKeys:1,totalRows:4,missingKeys:['008','009','010'],
    unexpectedRows:1,repeatedRows:1,blankRows:1,
  });
  assert.deepEqual(checkKeys('记录号,说明\n008,A\n007,B',{...check,expectedKeys:['007','008']}), {
    matchedKeys:2,totalRows:2,missingKeys:[],unexpectedRows:0,repeatedRows:0,blankRows:0,
  });
  assert.deepEqual(checkKeys('记录号,说明\n',{...check,expectedKeys:[]}), {
    matchedKeys:0,totalRows:0,missingKeys:[],unexpectedRows:0,repeatedRows:0,blankRows:0,
  });
});

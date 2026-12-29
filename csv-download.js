'use strict';
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');

// Same quoted-field and line-number rules as the workflow's acceptance-audit CSV reader.
function readCSV(source) {
  const input = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows = [];
  let cells = [],
    cell = '',
    state = 'plain',
    line = 1,
    start = 1;
  function endRow() {
    cells.push(cell);
    if (cells.some((value) => value.trim())) rows.push({ line: start, cells });
    cells = [];
    cell = '';
    state = 'plain';
    start = line + 1;
  }
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (state === 'quoted') {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else state = 'closed';
      } else {
        cell += ch;
        if (ch === '\n') line++;
      }
    } else if (ch === ',') {
      cells.push(cell);
      cell = '';
      state = 'plain';
    } else if (ch === '\n') {
      endRow();
      line++;
    } else if (ch === '"' && cell === '' && state === 'plain') {
      state = 'quoted';
    } else {
      if (state === 'closed' || ch === '"') throw Error('第 ' + line + ' 行的引号格式有误');
      cell += ch;
    }
  }
  if (state === 'quoted') throw Error('第 ' + start + ' 行有未闭合的引号');
  endRow();
  return rows;
}

function checkCell(source, check) {
  const [header, ...rows] = readCSV(source);
  const names = header?.cells || [];
  if (new Set(names).size !== names.length) throw Error('下载 CSV 有重复列名');
  const key = names.indexOf(check.keyColumn), col = names.indexOf(check.column);
  if (key < 0 || col < 0) throw Error('下载 CSV 缺少列「' + (key < 0 ? check.keyColumn : check.column) + '」');
  let match;
  for (const row of rows) {
    if (row.cells.length !== names.length) throw Error('下载 CSV 第 ' + row.line + ' 行列数与表头不一致');
    if (row.cells[key] !== check.keyValue) continue;
    if (match) throw Error('下载 CSV 的「' + check.keyValue + '」匹配多行');
    match = row;
  }
  if (!match) throw Error('下载 CSV 找不到「' + check.keyColumn + '」为「' + check.keyValue + '」的记录');
  return { line: match.line, actual: match.cells[col] };
}

async function checkDownload(page, control, check, timeout) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout }),
    control.click({ timeout }),
  ]);
  let timer;
  try {
    const path = await Promise.race([
      download.path(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('CSV 下载未在等待时间内完成')), timeout);
      }),
    ]);
    const info = await fs.stat(path);
    if (info.size > 4 * 1024 * 1024) throw Error('本步支持最多 4 MiB 的 CSV');
    const bytes = await fs.readFile(path);
    const evidence = { name: download.suggestedFilename(), bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex') };
    try {
      let source;
      try { source = new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
      catch { throw Error('下载 CSV 无法按 UTF-8 读取'); }
      Object.assign(evidence, checkCell(source, check));
      if (evidence.actual !== check.value)
        throw Error('下载 CSV 第 ' + evidence.line + ' 行「' + check.column + '」预期为「' +
          check.value + '」，实际为「' + evidence.actual + '」');
    } catch (error) {
      error.csvDownload = evidence;
      throw error;
    }
    return evidence;
  } finally {
    clearTimeout(timer);
    await download.cancel().catch(() => {});
    await download.delete().catch(() => {});
  }
}
function cellObservation(evidence) {
  if (!Number.isSafeInteger(evidence?.line) || typeof evidence.actual !== 'string') return '';
  return 'CSV 第 ' + evidence.line + ' 行，实际值 ' + JSON.stringify(evidence.actual);
}
module.exports = { readCSV, checkCell, checkDownload, cellObservation };

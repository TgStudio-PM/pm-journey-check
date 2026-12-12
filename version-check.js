'use strict';
const { createHash } = require('node:crypto');
const { relativePath } = require('./plan');

function validateMarker(check) {
  if (!check || typeof check !== 'object' || Array.isArray(check)) throw Error('版本核对配置无效');
  relativePath(check.path);
  if (Object.keys(check).some((k) => !['path', 'text', 'sha256'].includes(k)))
    throw Error('版本核对含未知字段');
  const hasText = Object.hasOwn(check, 'text'),
    hasHash = Object.hasOwn(check, 'sha256');
  if (hasText === hasHash) throw Error('版本核对需要 text 或 sha256 之一');
  if (hasText && (typeof check.text !== 'string' || !check.text.trim()))
    throw Error('请提供预期版本文字');
  if (hasHash && (typeof check.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(check.sha256)))
    throw Error('预期 SHA-256 须为 64 位十六进制');
  return hasText
    ? { path: check.path, text: check.text }
    : { path: check.path, sha256: check.sha256.toLowerCase() };
}
const clean = (value) =>
  value
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();
async function verifyTarget(target, timeout) {
  if (!target.versionCheck)
    return { version: target.version, state: 'unverified', detail: '使用计划声明的版本名称' };
  const check = target.versionCheck,
    url = new URL(check.path, target.baseUrl);
  const record = {
    version: target.version,
    url: url.href,
    state: 'blocked',
    detail: '',
    checkedAt: new Date().toISOString(),
  };
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(timeout) });
    record.httpStatus = response.status;
    if (!response.ok) {
      await response.body?.cancel();
      record.detail = '版本文件未成功读取，HTTP ' + response.status;
      return record;
    }
    const hash = createHash('sha256'),
      chunks = [];
    const maxTextBytes =
      check.text === undefined ? 0 : Math.max(4096, Buffer.byteLength(check.text, 'utf8') + 2048);
    let size = 0;
    for await (const part of response.body || []) {
      size += part.length;
      hash.update(part);
      if (check.text !== undefined && size <= maxTextBytes) chunks.push(Buffer.from(part));
    }
    record.bytes = size;
    record.sha256 = hash.digest('hex');
    let matched;
    if (check.sha256 !== undefined) {
      record.expectedSha256 = check.sha256;
      matched = record.sha256 === check.sha256;
    } else {
      record.expectedText = check.text;
      const actual =
        size <= maxTextBytes
          ? new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
          : null;
      matched = actual !== null && clean(actual) === clean(check.text);
      record.actualText =
        actual === null ? '（文件超出版本文字范围）' : clean(actual).slice(0, 240);
    }
    record.state = matched ? 'matched' : 'blocked';
    record.detail = matched ? '版本文件匹配' : '版本文件与预期不同，业务步骤未执行';
  } catch (error) {
    record.detail = '版本文件核对失败。' + error.message;
  }
  return record;
}
module.exports = { validateMarker, verifyTarget };

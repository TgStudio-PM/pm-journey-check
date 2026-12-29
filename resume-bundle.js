'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { validate, readJSON } = require('./plan');
const { targetsFrom } = require('./runner');
const { csv, revision } = require('./reports');
const { readCSV } = require('./csv-download');

function pairKey({ version, case_id } = {}) {
  return JSON.stringify([version, case_id]);
}
function pairKeys(rows) {
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object'))
    throw Error('证据包缺少版本用例记录');
  return rows.map(pairKey);
}

function checkCaseRevisions(plan, source) {
  const [header, ...records] = readCSV(source);
  const names = header?.cells || [];
  const identifier = names.indexOf('case_id');
  const version = names.indexOf('case_revision');
  if (identifier < 0 || version < 0 || new Set(names).size !== names.length ||
      records.some(({ cells }) => cells.length !== names.length)) {
    throw Error('证据包的 cases.csv 格式有误');
  }
  const revisions = new Set(records.map(({ cells }) => JSON.stringify([cells[identifier], cells[version]])));
  for (const item of plan.cases) {
    // Use the exporter's normalization for identifiers that are quoted for spreadsheets.
    const [{ cells }] = readCSV(csv([[item.case_id, revision(item)]]));
    if (!revisions.has(JSON.stringify(cells))) throw Error('计划中的用例与证据包版本不一致 ' + item.case_id);
  }
}

function compatibleEndpoint(original, requested) {
  return isDeepStrictEqual(original.versionCheck, requested.versionCheck) &&
    (original.baseUrl === requested.baseUrl || Boolean(original.versionCheck));
}
function bindTargets(original, requested) {
  const incoming = new Map(targetsFrom(requested).map(target => [target.version, target]));
  if (incoming.size !== original.length) throw Error('指定的版本范围与证据包不一致');
  return original.map((oldTarget) => {
    const newTarget = incoming.get(oldTarget.version);
    const oldApps = Object.entries(oldTarget.apps || {});
    const newApps = newTarget?.apps || {};
    const sameSystems = oldApps.length === Object.keys(newApps).length &&
      oldApps.every(([alias, original]) => Object.hasOwn(newApps, alias) && compatibleEndpoint(original, newApps[alias]));
    if (!newTarget || !sameSystems || !compatibleEndpoint(oldTarget, newTarget)) {
      throw Error('指定的目标配置与证据包不一致。更换入口时需沿用原版本核对文件。');
    }
    return newTarget;
  });
}
async function resumeBundle(directory, requestedTargets) {
  const [planBytes, reportBytes, casesBytes] = await Promise.all(
    ['plan.json', 'report.json', 'cases.csv'].map(name => fs.readFile(path.join(directory, name)))
  );
  const plan = validate(readJSON(planBytes)), report = readJSON(reportBytes);
  if (report?.schema !== 1 || typeof report.run_id !== 'string' || !/^[\w-]+$/.test(report.run_id))
    throw Error('无法读取证据包批次号');
  if (!Array.isArray(report.interrupted?.pending) || !report.interrupted.pending.length)
    throw Error('证据包没有停止时尚未开始的用例');
  const originalTargets = targetsFrom(report.targets);
  const targets = requestedTargets === undefined ? originalTargets : bindTargets(originalTargets, requestedTargets);

  const ids = plan.cases.map(item => item.case_id);
  if (!isDeepStrictEqual(ids, report.scope?.selected))
    throw Error('证据包中的计划与本轮所选用例不一致');
  checkCaseRevisions(plan, new TextDecoder('utf-8', { fatal: true }).decode(casesBytes));

  const possible = targets.flatMap(({ version }) => ids.map(case_id => pairKey({ version, case_id })));
  const scheduled = report.continuation ? pairKeys(report.continuation.scheduled) : possible;
  const requested = new Set(scheduled);
  const completed = pairKeys(report.results), pending = pairKeys(report.interrupted.pending);
  const versions = new Map(plan.cases.map(item => [item.case_id, revision(item)]));
  if (report.results.some(row => !['passed', 'failed', 'blocked'].includes(row.result) ||
      row.case_revision !== versions.get(row.case_id))) {
    throw Error('证据包的执行记录的用例版本或结论不一致');
  }
  if (!isDeepStrictEqual(possible.filter(key => requested.has(key)), scheduled) ||
      !isDeepStrictEqual(scheduled, [...completed, ...pending])) {
    throw Error('证据包的执行与续跑范围不一致');
  }
  return {
    plan, targets,
    continuation: {
      fromRunId: report.run_id,
      pending: report.interrupted.pending.map(({ version, case_id }) => ({ version, case_id })),
    },
  };
}

module.exports = { resumeBundle };

'use strict';
function firstStop(result) {
  return result.steps.find((step) => step.status !== 'passed')?.number ?? null;
}
function outcome(a, b) {
  if (a.result === 'blocked' || b.result === 'blocked') return '有阻塞，待复验';
  if (a.result === 'passed') return b.result === 'passed' ? '两版均通过' : '本版出现失败';
  if (b.result === 'passed') return '基线失败，本版通过';
  const before = firstStop(a),
    after = firstStop(b);
  if (before !== null && after !== null && after > before) return '通过原失败步骤，后续仍失败';
  if (before !== null && after !== null && after < before) return '本版更早失败';
  return '两版同一步未通过';
}
function compare(report) {
  if (report.targets.length < 2) return [];
  const [baseline, ...others] = report.targets;
  const byVersion = new Map(report.targets.map((t) => [t.version, new Map()]));
  for (const r of report.results) byVersion.get(r.version).set(r.case_id, r);
  const rows = [];
  for (const target of others) {
    for (const [id, a] of byVersion.get(baseline.version)) {
      const b = byVersion.get(target.version).get(id);
      if (!b) continue;
      rows.push({
        case_id: id,
        requirement_id: a.requirement_id,
        scenario: a.scenario,
        baseline: baseline.version,
        candidate: target.version,
        before: a.result,
        after: b.result,
        baselineStop: firstStop(a),
        candidateStop: firstStop(b),
        outcome: outcome(a, b),
        baselineId: a.id,
        candidateId: b.id,
      });
    }
  }
  return rows;
}
module.exports = { compare };

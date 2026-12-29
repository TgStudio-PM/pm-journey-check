'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { resumeBundle } = require('../resume-bundle');
const { csv, revision } = require('../reports');
const sample = require('../example-plan.json');

test('续跑证据包核对旧计划、目标、已执行范围及用例版本', async (t) => {
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(temporaryRoot, 'pm-resume-bundle-'));
  t.after(async () => {
    const checkedDir = await fs.realpath(dir);
    assert.equal(path.dirname(checkedDir), temporaryRoot);
    assert.ok(path.basename(checkedDir).startsWith('pm-resume-bundle-'));
    await fs.rm(checkedDir, { recursive: true, force: true });
  });
  const plan = structuredClone(sample);
  // Spreadsheet-safe ids and multiple versions must keep their original identities.
  plan.cases[0].case_id = '-first';
  const [first, second] = plan.cases;
  const targets = [
    { version: '基线', baseUrl: 'http://127.0.0.1:8201/' },
    { version: '候选', baseUrl: 'http://127.0.0.1:8202/' },
  ];
  const paired = (version, item) => ({ version, case_id: item.case_id });
  const done = (version, item) => ({ ...paired(version, item), result: 'passed', case_revision: revision(item) });
  const report = {
    schema: 1, run_id: 'stop-01', targets,
    scope: { selected: plan.cases.map(item => item.case_id) },
    results: [done('基线', first)],
    interrupted: { pending: [paired('基线', second), ...plan.cases.map(item => paired('候选', item))] },
  };
  async function writeInputs(activePlan = plan, activeReport = report) {
    await Promise.all([
      fs.writeFile(path.join(dir, 'plan.json'), JSON.stringify(activePlan)),
      fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(activeReport)),
      fs.writeFile(path.join(dir, 'cases.csv'), csv([
        ['case_id', 'requirement_id', 'scenario', 'case_revision'],
        ...plan.cases.map(item => [item.case_id, item.requirement_id, item.scenario, revision(item)]),
      ])),
    ]);
  }
  await writeInputs();
  const restored = await resumeBundle(dir, targets);
  assert.deepEqual(restored.plan, plan);
  assert.deepEqual(restored.continuation, { fromRunId: 'stop-01', pending: report.interrupted.pending });
  await assert.rejects(resumeBundle(dir, [targets[0], { ...targets[1], baseUrl: 'http://127.0.0.1:8300/' }]), /配置.*不一致/);

  const changed = structuredClone(plan);
  changed.cases[1].scenario = '本地改写';
  await writeInputs(changed);
  await assert.rejects(resumeBundle(dir), /用例.*版本不一致/);

  const repeated = structuredClone(report);
  repeated.interrupted.pending[0] = paired('基线', first);
  await writeInputs(plan, repeated);
  await assert.rejects(resumeBundle(dir), /范围不一致/);

  const later = {
    ...report, run_id: 'stop-02',
    continuation: { fromRunId: 'stop-01', scheduled: report.interrupted.pending },
    results: [done('基线', second)],
    interrupted: { pending: report.interrupted.pending.slice(1) },
  };
  await writeInputs(plan, later);
  assert.deepEqual((await resumeBundle(dir)).continuation, {
    fromRunId: 'stop-02', pending: later.interrupted.pending,
  });

  const verifiedTargets = targets.map(target => ({ ...target, versionCheck: {path:'version.txt', text:target.version} }));
  const moved = verifiedTargets.map((target, i) => ({ ...target, baseUrl: 'http://127.0.0.1:' + (9000 + i) + '/' }));
  const verifiedReport = { ...later, targets: verifiedTargets };
  await writeInputs(plan, verifiedReport);
  assert.deepEqual((await resumeBundle(dir, [...moved].reverse())).targets, moved);
  await assert.rejects(resumeBundle(dir, [
    moved[0], { ...moved[1], versionCheck: {path:'version.txt', text:'不同版本'} },
  ]), /目标配置与证据包不一致/);
  later.results[0].case_revision = 'wrong';
  await writeInputs(plan, later);
  await assert.rejects(resumeBundle(dir), /执行记录的用例版本/);
});

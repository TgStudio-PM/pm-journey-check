'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../runner');
const { startDemo } = require('../demo');
const plan = require('../example-plan.json');

async function verify(channel) {
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'pm-journey-demo-'));
  const demo = await startDemo();
  try {
    const { dir, report } = await run({
      plan,
      targets: demo.targets,
      channel,
      output,
      timeout: 1800,
      capture: 'checks',
    });
    assert.deepEqual(
      report.results.map((r) => r.result),
      ['passed', 'failed', 'passed', 'passed']
    );
    assert.deepEqual(
      report.comparisons.map((c) => c.outcome),
      ['两版均通过', '基线失败，本版通过']
    );
    const failed = report.results[1];
    assert.equal(failed.steps.at(-1).step.action, 'expectValue');
    for (const r of report.results) {
      assert.equal(r.case_revision.length, 64);
      assert.ok((await fs.stat(path.join(dir, r.screenshot))).size > 0);
      for (const step of r.steps.filter(
        (s) => s.status === 'passed' && s.step.action.startsWith('expect')
      ))
        assert.ok((await fs.stat(path.join(dir, step.screenshot))).size > 0);
    }
    const manifest = JSON.parse(await fs.readFile(path.join(dir, 'report.json'), 'utf8'));
    assert.deepEqual(manifest.comparisons, report.comparisons);
    assert.match(await fs.readFile(path.join(dir, 'report.html'), 'utf8'), /基线失败，本版通过/);
    assert.ok((await fs.stat(path.join(dir, 'journey-evidence.zip'))).size > 0);
    const handoff = require('../examples/handoff-plan.json');
    assert.notEqual(
      new URL(demo.targets[0].baseUrl).origin,
      new URL(demo.targets[0].apps.receipt.baseUrl).origin
    );
    const linked = await run({
      plan: handoff,
      targets: demo.targets,
      channel,
      output,
      timeout: 1800,
    });
    assert.deepEqual(
      linked.report.results.map((r) => r.result),
      ['failed', 'passed']
    );
    assert.deepEqual(
      linked.report.targetChecks.map((c) => c.state),
      Array(4).fill('matched')
    );
    assert.match(linked.report.results[0].reason, /A-17.*A-16/);
    const brokenTarget = structuredClone(demo.targets[1]);
    brokenTarget.apps.receipt.versionCheck.text = 'older-receipt';
    const partial = await run({
      plan: { ...handoff, cases: [...handoff.cases, plan.cases[0]] },
      targets: [brokenTarget],
      channel,
      output,
      timeout: 1800,
    });
    assert.deepEqual(
      partial.report.results.map((r) => r.result),
      ['blocked', 'passed']
    );
    assert.equal(partial.report.results[0].steps.length, 0);
    const subset = await run({
      plan,
      caseIds: ['C-02'],
      targets: [demo.targets[1]],
      channel,
      output,
      timeout: 1800,
    });
    assert.deepEqual(subset.report.scope, { selected: ['C-02'], omitted: ['C-01'] });
    assert.deepEqual(
      subset.report.results.map((r) => [r.id, r.result]),
      [['T1-C2', 'passed']]
    );
    assert.match(
      await fs.readFile(path.join(subset.dir, 'report.html'), 'utf8'),
      /本轮未执行　C-01/
    );
    assert.match(await fs.readFile(path.join(subset.dir, 'cases.csv'), 'utf8'), /C-01/);
    assert.doesNotMatch(await fs.readFile(path.join(subset.dir, 'runs.csv'), 'utf8'), /C-01/);
    const replay = JSON.parse(await fs.readFile(path.join(subset.dir, 'plan.json'), 'utf8'));
    assert.deepEqual(replay, { ...plan, cases: [plan.cases[1]] });
    const { revision } = require('../reports');
    assert.equal(revision(replay.cases[0]), subset.report.results[0].case_revision);
    const afterHandoff = await run({ plan: replay, targets: [demo.targets[1]], channel, output, timeout: 1800 });
    assert.deepEqual(afterHandoff.report.results.map(r => [r.case_id, r.result]), [['C-02', 'passed']]);
    const blockedPlan = JSON.parse(await fs.readFile(path.join(partial.dir, 'plan.json'), 'utf8'));
    assert.deepEqual(blockedPlan.cases[0].steps, handoff.cases[0].steps);
    console.log(
      'Verified baseline defect, candidate behavior, assertion screenshots, HTML report and evidence archive.'
    );
  } finally {
    await demo.close();
    const absolute = path.resolve(output);
    if (
      path.dirname(absolute) !== path.resolve(os.tmpdir()) ||
      !path.basename(absolute).startsWith('pm-journey-demo-')
    )
      throw Error('Refusing to clean a path outside the demo test directory');
    await fs.rm(absolute, { recursive: true, force: true });
  }
}
verify(process.argv[2] || 'auto').catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

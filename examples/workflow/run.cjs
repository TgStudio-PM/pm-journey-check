#!/usr/bin/env node
'use strict';

// Optional cross-project walkthrough. The journey runner itself remains standalone.
const path = require('node:path');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const assert = require('node:assert/strict');
const { run } = require('../../runner');
const { startDemo } = require('../../demo');
const exec = promisify(execFile);
const plan = require('../../example-plan.json');
const question = '退回借阅单怎样重新提交并保留草稿？';

async function walkthrough(parent, output, channel = 'auto') {
  const project = (name) => path.join(parent, name);
  const research = project('pm-research-notebook');
  const tools = path.join(project('PM-product-workflow'), 'tools');
  let spec = path.join(tools, 'spec-review');
  let audit = path.join(tools, 'acceptance-audit');
  try {
    await fs.access(tools);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    // v0.1.0 checkouts keep these two tools in sibling repositories.
    spec = project('pm-spec-review');
    audit = project('pm-acceptance-audit');
  }
  for (const repo of [research, spec, audit]) {
    try {
      await fs.access(path.join(repo, 'cli.js'));
    } catch {
      throw Error(
        '未找到配套工具 ' + path.relative(parent, repo) +
          '。请按演练说明准备仓库，或用 --projects 指定父目录。'
      );
    }
  }
  const Notebook = require(path.join(research, 'notebook.js'));
  await fs.mkdir(output, { recursive: true });
  const dir = await fs.mkdtemp(path.join(path.resolve(output), 'workflow-'));
  const artifact = (name) => path.join(dir, name);
  const fixture = (name) => path.join(__dirname, name);
  async function cli(repo, args) {
    try {
      return await exec(process.execPath, [path.join(repo, 'cli.js'), ...args], {
        cwd: dir,
        encoding: 'utf8',
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      });
    } catch (error) {
      throw Error(path.basename(repo) + ' · ' + (error.stderr || error.message));
    }
  }
  await cli(research, [
    'init',
    question,
    artifact('input-notebook.json'),
    fixture('interview.md'),
    fixture('review-notes.md'),
  ]);
  await cli(research, [
    'prepare',
    artifact('input-notebook.json'),
    artifact('research-task.md'),
    'S1',
    'S2',
  ]);
  await cli(research, [
    'add',
    artifact('input-notebook.json'),
    fixture('candidates.json'),
    artifact('draft-notebook.json'),
    '--task',
    artifact('research-task.md'),
  ]);
  const book = Notebook.validate(
    JSON.parse(await fs.readFile(artifact('draft-notebook.json'), 'utf8'))
  );
  assert.equal(book.findings.length, 3);
  assert.ok(book.findings.every((f) => f.status === 'open'));
  // These are explicitly supplied fictional decisions, separate from candidate generation.
  const decisions = JSON.parse(await fs.readFile(fixture('decisions.json'), 'utf8'));
  for (const decision of decisions.decisions) {
    const f = book.findings.find((f) => f.claim === decision.claim);
    assert.ok(f, '缺少决定对应的候选');
    const previous = structuredClone(f);
    Object.assign(f, { status: 'confirmed', ruleId: decision.ruleId, decision: decision.decision });
    Notebook.keepHistory(previous, f, '采用本演练随附的已确认决定。');
  }
  await fs.writeFile(
    artifact('confirmed-notebook.json'),
    JSON.stringify(Notebook.validate(book), null, 2)
  );
  await cli(research, [
    'brief',
    artifact('confirmed-notebook.json'),
    artifact('research-brief.md'),
  ]);
  await cli(research, [
    'rules',
    artifact('confirmed-notebook.json'),
    artifact('BUSINESS_RULES.md'),
  ]);
  const finalRules = await fs.readFile(artifact('BUSINESS_RULES.md'), 'utf8');
  assert.ok(!finalRules.includes('跨馆签收规则还有待访谈'));
  await cli(spec, [
    'files',
    fixture('baseline.md'),
    artifact('BUSINESS_RULES.md'),
    '--before-label',
    '演练基线',
    '--after-label',
    '演练候选',
    '--format',
    'bundle',
    '--out',
    artifact('review.json'),
  ]);
  await cli(spec, ['report', artifact('review.json'), '--out', artifact('spec-review.md')]);
  await cli(spec, [
    'report',
    artifact('review.json'),
    '--format',
    'csv',
    '--out',
    artifact('requirements.csv'),
  ]);
  const demo = await startDemo();
  let result;
  try {
    result = await run({
      plan,
      targets: demo.targets,
      output: artifact('browser'),
      channel,
      timeout: 1800,
      capture: 'checks',
    });
  } finally {
    await demo.close();
  }
  assert.deepEqual(
    result.report.results.map((r) => r.result),
    ['passed', 'failed', 'passed', 'passed']
  );
  await fs.copyFile(artifact('requirements.csv'), path.join(result.dir, 'requirements.csv'));
  const args = [
    result.dir,
    '演练候选',
    'json',
    '--compare-to',
    '演练基线',
    '--evidence-dir',
    result.dir,
  ];
  const diagnosis = JSON.parse((await cli(audit, args)).stdout);
  assert.equal(diagnosis.evidenced, 2);
  assert.equal(diagnosis.attachments.matched, 2);
  assert.deepEqual(diagnosis.issues, []);
  const recovered = diagnosis.comparison.entries.find((c) => c.caseId === 'C-02');
  assert.equal(recovered.match, '相同路径版本');
  assert.equal(recovered.observation, '本版复验通过');
  await fs.writeFile(artifact('audit.json'), JSON.stringify(diagnosis, null, 2) + '\n');
  await fs.writeFile(
    artifact('audit.md'),
    (
      await cli(audit, [
        result.dir,
        '演练候选',
        'md',
        '--compare-to',
        '演练基线',
        '--evidence-dir',
        result.dir,
      ])
    ).stdout
  );
  const relative = path.relative(dir, result.dir).split(path.sep).join('/');
  const summary = [
    '# 退回借阅单复验',
    '',
    '本演练使用虚构材料及随附的两项明确决定。跨馆签收留为待确认。',
    '',
    '| 阶段 | 本次结果 | 输出 |',
    '| --- | --- | --- |',
    '| 调研 | 3 条候选中 2 条按随附决定确认，1 条待确认 | [调研评审稿](research-brief.md) |',
    '| 规则 | 已确认判断导出为 BR-001、BR-002 | [业务规则](BUSINESS_RULES.md) |',
    '| 变更评审 | 逐条对照基线，保留版本与行号 | [评审稿](spec-review.md) |',
    '| 页面复验 | 基线 C-02 刷新后未恢复，候选版按同一操作路径通过 | [浏览器结果](' +
      relative +
      '/report.html) |',
    '| 验收记录 | 候选版两条用例均有执行依据，发现 0 项数据问题 | [验收报告](audit.md) |',
    '',
    '演练中的基线按本轮确认的口径复验。本次机器结果可供负责人核对。',
    '',
  ];
  await fs.writeFile(artifact('README.md'), summary.join('\n'));
  return dir;
}
async function main(args) {
  const options = {
    projects: path.resolve(__dirname, '../../..'),
    output: path.resolve('journey-results'),
    browser: 'auto',
  };
  if (args.includes('--help')) {
    console.log(
      'node examples/workflow/run.cjs [--projects 仓库父目录] [--output 结果目录] [--browser auto|chrome|msedge|chromium]'
    );
    return;
  }
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !Object.hasOwn(options, key) || !args[i + 1])
      throw Error('参数有误，请查看 --help');
    options[key] = args[i + 1];
  }
  const dir = await walkthrough(path.resolve(options.projects), options.output, options.browser);
  console.log('完整演练通过。打开 ' + path.join(dir, 'README.md') + ' 查看各阶段结果。');
}
if (require.main === module)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
module.exports = { walkthrough };

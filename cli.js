#!/usr/bin/env node
'use strict';
const fs = require('node:fs/promises'),
  path = require('node:path');
const { run } = require('./runner'),
  { startDemo } = require('./demo');
const { readJSON } = require('./plan');
const help = `本地原型路径复验
  node cli.js studio [--open] [--plan plan.json] [--targets targets.json] [--output journey-results] [--browser auto]
  node cli.js studio --resume-dir 解压后的证据目录 [--targets targets.json] [--open]
  node cli.js demo [--plan examples/handoff-plan.json] [--output journey-results] [--browser auto]
  node cli.js run --plan plan.json --targets targets.json [--output journey-results] [--browser auto] [--timeout 5000]

studio 启动可视工作台。未提供 targets 时会连接内置虚构演练原型。
run 在本机独立浏览器中执行每个版本、每条用例，保存报告和截图。run/demo 可重复使用 --case 编号 只复验选定用例。
退出码：0 全部核对通过，1 至少一条用例失败或阻塞，2 参数、环境或启动失败。`;
function args(argv) {
  const [command, ...rest] = argv,
    options = {};
  if (['-h', '--help', undefined].includes(command)) return { command: 'help', options };
  if (!['studio', 'demo', 'run'].includes(command)) throw Error('未知命令');
  const allowed =
    command === 'run'
      ? ['plan', 'targets', 'output', 'browser', 'timeout']
      : command === 'studio'
        ? ['targets', 'plan', 'output', 'browser', 'timeout', 'resume-dir']
        : ['plan', 'output', 'browser', 'timeout'];
  for (let i = 0; i < rest.length; ) {
    if (command === 'studio' && rest[i] === '--open' && !options.open) {
      options.open = true;
      i++;
      continue;
    }
    const key = rest[i].slice(2),
      value = rest[i + 1];
    if (
      rest[i] === '--case' &&
      ['run', 'demo'].includes(command) &&
      value &&
      !value.startsWith('--')
    ) {
      (options.caseIds ||= []).push(value);
      i += 2;
      continue;
    }
    if (
      !rest[i].startsWith('--') ||
      !(allowed.includes(key) || key === 'capture') ||
      !value ||
      value.startsWith('--') ||
      Object.hasOwn(options, key)
    )
      throw Error('参数有误 ' + rest[i]);
    options[key] = value;
    i += 2;
  }
  if (command === 'run' && (!options.plan || !options.targets))
    throw Error('run 需要 --plan 和 --targets');
  if (options['resume-dir'] && options.plan)
    throw Error('已经从证据包读取计划，请移除 --plan');
  return { command, options };
}
async function main(argv) {
  const { command, options } = args(argv);
  if (command === 'help') {
    console.log(help);
    return 0;
  }
  const load = async (file) => readJSON(await fs.readFile(file));
  const output = path.resolve(options.output || 'journey-results'),
    channel = options.browser || 'auto';
  const capture = options.capture || 'final';
  const timeout =
    options.timeout === undefined ? (command === 'demo' ? 1200 : 5000) : Number(options.timeout);
  const configuredTargets = options.targets ? await load(options.targets) : undefined;
  const restored = options['resume-dir']
    ? await require('./resume-bundle').resumeBundle(options['resume-dir'], configuredTargets)
    : null;
  const demo = options.targets || restored ? null : await startDemo();
  try {
    const targets = restored?.targets ?? demo?.targets ?? configuredTargets;
    if (command === 'studio') {
      const { serve } = require('./studio');
      const initialPlan = restored ? restored.plan : options.plan ? await load(options.plan) : undefined;
      const initialResume = restored?.continuation;
      const studio = await serve({ targets, channel, output, timeout, capture, initialPlan, initialResume });
      console.log('请在浏览器打开 ' + studio.url + ' 。按 Ctrl+C 结束。');
      if (options.open) {
        const program =
          process.platform === 'win32'
            ? 'explorer.exe'
            : process.platform === 'darwin'
              ? 'open'
              : 'xdg-open';
        const opener = require('node:child_process').spawn(program, [studio.url], {
          stdio: 'ignore',
          detached: true,
          windowsHide: true,
        });
        opener.on('error', () => console.log('请手动打开上方本机地址。'));
        opener.unref();
      }
      await new Promise((done) => {
        process.once('SIGINT', done);
        process.once('SIGTERM', done);
      });
      await studio.close();
      return 0;
    }
    const plan = await load(options.plan || path.join(__dirname, 'example-plan.json'));
    const result = await run({
      plan,
      targets,
      channel,
      timeout,
      capture,
      caseIds: options.caseIds,
      output,
      onProgress: (p) => console.log(p.version + ' / ' + p.case_id + ' / ' + p.result),
    });
    console.log('报告 ' + path.join(result.dir, 'report.md'));
    return result.report.results.every((r) => r.result === 'passed') ? 0 : 1;
  } finally {
    if (demo) await demo.close();
  }
}
if (require.main === module)
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 2;
    });
module.exports = { args, main };

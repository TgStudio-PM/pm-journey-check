'use strict';
const http = require('node:http'),
  fs = require('node:fs/promises'),
  path = require('node:path');
const { randomUUID } = require('node:crypto');
const { run, targetsFrom } = require('./runner'),
  { validate, caseScope, readJSON } = require('./plan');
const files = new Map([
  ['/', 'index.html'],
  ['/editor.js', 'editor.js'],
  ['/style.css', 'style.css'],
  ['/plan.js', 'plan.js'],
  ['/example-plan.json', 'example-plan.json'],
]);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.png': 'image/png',
  '.zip': 'application/zip',
};
async function serve(config) {
  const targets = targetsFrom(config.targets);
  const initialPlan = config.initialPlan === undefined ? undefined : validate(config.initialPlan);
  const jobs = new Map(),
    token = randomUUID();
  let origin = '',
    active = null,
    running = null,
    lastJob = null,
    lastPlan = null,
    lastCaseIds;
  function send(res, status, type, body, headers = {}) {
    res.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(body);
  }
  const json = (res, status, obj) => send(res, status, types['.json'], JSON.stringify(obj));
  function authorized(req) {
    return req.headers.origin === origin && req.headers['x-journey-token'] === token;
  }
  async function getPlan(req) {
    const parts = [];
    let bytes = 0;
    for await (const part of req) {
      bytes += part.length;
      if (bytes > 2000000) throw Error('计划超过 2 MB');
      parts.push(part);
    }
    const data = readJSON(Buffer.concat(parts));
    if (data && Object.hasOwn(data, 'plan')) {
      const plan = validate(data.plan),
        scope = caseScope(plan, data.caseIds);
      return { plan, caseIds: data.caseIds, scope };
    }
    const plan = validate(data);
    return { plan, scope: caseScope(plan) };
  }
  function startRun(plan, caseIds, scope, continuation) {
    const id = randomUUID(),
      job = {
        id,
        title: plan.title,
        status: 'running',
        total: continuation?.pending.length ?? targets.length * scope.selected.length,
        scope,
        progress: [],
        previousJob: continuation?.previousJob,
      };
    jobs.set(id, job);
    active = id;
    lastJob = id;
    lastPlan = plan;
    lastCaseIds = caseIds;
    running = run({
      ...config,
      targets,
      plan,
      caseIds,
      continuation,
      onProgress: (p) => job.progress.push(p),
      shouldStop: () => Boolean(job.stopRequested),
    })
      .then((result) => {
        job.status = 'done';
        job.directory = result.dir;
        job.runId = result.report.run_id;
        job.comparisons = result.report.comparisons;
        job.interrupted = result.report.interrupted;
        job.targetChecks = result.report.targetChecks;
        job.results = result.report.results.map((r) => ({
          case_id: r.case_id,
          version: r.version,
          result: r.result,
          reason: r.reason,
          screenshot: r.screenshot,
        }));
      })
      .catch((e) => {
        job.status = 'error';
        job.error = e.message;
      })
      .finally(() => {
        active = null;
        running = null;
      });
    return id;
  }
  function startContinuation(plan, continuation) {
    const caseIds = [...new Set(continuation.pending.map((row) => row.case_id))];
    return startRun(plan, caseIds, caseScope(plan, caseIds), continuation);
  }
  const server = http.createServer(async (req, res) => {
    try {
      if (req.headers.host !== new URL(origin).host) {
        json(res, 403, { error: '主机不匹配' });
        return;
      }
      const url = new URL(req.url, origin);
      if (req.method === 'GET' && files.has(url.pathname)) {
        const name = files.get(url.pathname);
        send(res, 200, types[path.extname(name)], await fs.readFile(path.join(__dirname, name)));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/session') {
        const initialResume = !lastJob && config.initialResume ? {
          fromRunId: config.initialResume.fromRunId,
          count: config.initialResume.pending.length,
        } : undefined;
        json(res, 200, { token, targets, lastJob, lastPlan, lastCaseIds,
          initialPlan: lastPlan ? undefined : initialPlan, initialResume });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/resume-bundle') {
        if (!authorized(req)) {
          json(res, 403, { error: '请从本地工作台继续' });
        } else if (lastJob || !config.initialResume) {
          json(res, 409, { error: '已开始其他批次，请刷新查看最新记录' });
        } else {
          const id = startContinuation(initialPlan, config.initialResume);
          json(res, 202, { id });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/runs') {
        if (!authorized(req)) {
          json(res, 403, { error: '请从本地工作台启动' });
          return;
        }
        if (active) {
          json(res, 409, { error: '当前已有复验任务正在执行' });
          return;
        }
        const { plan, caseIds, scope } = await getPlan(req);
        if (active) {
          json(res, 409, { error: '当前已有复验任务正在执行' });
          return;
        }
        const id = startRun(plan, caseIds, scope);
        json(res, 202, { id });
        return;
      }
      const resume = /^\/runs\/([a-f\d-]+)\/resume$/.exec(url.pathname);
      if (req.method === 'POST' && resume) {
        if (!authorized(req)) {
          json(res, 403, { error: '请从本地工作台继续' });
          return;
        }
        const previous = jobs.get(resume[1]);
        if (active || lastJob !== resume[1] || !previous?.interrupted?.pending.length) {
          json(res, 409, { error: '此批次已更新或没有未开始的用例，请刷新查看最新记录' });
          return;
        }
        const id = startContinuation(lastPlan, {
          previousJob: previous.id,
          fromRunId: previous.runId,
          pending: previous.interrupted.pending,
        });
        json(res, 202, { id });
        return;
      }
      const stop = /^\/runs\/([a-f\d-]+)\/stop$/.exec(url.pathname);
      if (req.method === 'POST' && stop) {
        if (!authorized(req)) {
          json(res, 403, { error: '请从本地工作台操作' });
        } else if (stop[1] !== active || jobs.get(active)?.status !== 'running') {
          json(res, 409, { error: '这轮复验已结束' });
        } else {
          jobs.get(active).stopRequested = true;
          json(res, 202, { requested: true });
        }
        return;
      }
      const match =
        /^\/runs\/([a-f\d-]+)(?:\/(journey-evidence\.zip|report\.html|report\.md|report\.json|plan\.json|cases\.csv|runs\.csv|screenshots\/T\d+-C\d+(?:-S\d+)?\.png))?$/.exec(
          url.pathname
        );
      if (req.method === 'GET' && match && jobs.has(match[1])) {
        const job = jobs.get(match[1]),
          file = match[2];
        if (!file) {
          const { directory, ...status } = job;
          json(res, 200, status);
          return;
        }
        if (!job.directory) {
          json(res, 409, { error: '结果尚未生成' });
          return;
        }
        const data = await fs.readFile(path.join(job.directory, file));
        send(
          res,
          200,
          types[path.extname(file)],
          data,
          /\.(png|html)$/.test(file)
            ? {}
            : { 'Content-Disposition': 'attachment; filename="' + file + '"' }
        );
        return;
      }
      json(res, 404, { error: '找不到页面' });
    } catch (error) {
      json(res, error.code === 'ENOENT' ? 404 : 400, { error: error.message });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  return {
    url: origin + '/',
    close: async () => {
      await new Promise((done) => {
        server.close(done);
        server.closeIdleConnections();
      });
      if (running) await running;
    },
  };
}
module.exports = { serve };

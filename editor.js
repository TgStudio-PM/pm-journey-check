'use strict';
const el = (id) => document.getElementById(id);
const blankCase = (id) => ({
  case_id: id,
  requirement_id: '',
  scenario: '',
  steps: [
    { action: 'visit', path: 'index.html' },
    { action: 'expectText', text: '' },
  ],
});
let plan = { schema: 1, title: '原型路径复验', cases: [blankCase('C-01')] },
  selected = 0,
  dirty = false,
  session = null;
const current = () => plan.cases[selected];
let runSelection = new Set(),
  previousStops = [];
function visibleRunCases() {
  const query = el('runFilter').value.trim().toLowerCase();
  return plan.cases.filter(c =>
    [c.case_id, c.requirement_id, c.scenario].some(value => value.toLowerCase().includes(query))
  );
}
function selectionStatus(visible) {
  const checked = visible.filter(c => runSelection.has(c)).length;
  el('selectVisibleRuns').disabled = checked === visible.length;
  el('clearVisibleRuns').disabled = checked === 0;
  el('runSelectionStatus').textContent = (visible.length ? '找到 ' + visible.length + ' 条用例' :
    '没有符合条件的用例') + '，本轮已选 ' + runSelection.size + ' 条。';
}
function showRunChoices() {
  const visible = visibleRunCases();
  el('runChoices').replaceChildren(
    ...visible.map((c) => {
      const line = document.createElement('label'),
        box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = runSelection.has(c);
      box.onchange = () => {
        if (box.checked) runSelection.add(c);
        else runSelection.delete(c);
        selectionStatus(visible);
      };
      line.append(box, [c.case_id, c.requirement_id, c.scenario || '待填写场景'].filter(Boolean).join(' · '));
      return line;
    })
  );
  selectionStatus(visible);
}
function executionChoices() {
  runSelection = new Set(plan.cases.filter(c => runSelection.has(c)));
  el('runCases').hidden = el('rangeMode').value !== 'subset';
  showRunChoices();
  el('retryStopped').hidden = !plan.cases.some((c) => previousStops.includes(c.case_id));
}
function selectFilteredRuns(select) {
  for (const c of visibleRunCases()) {
    if (select) runSelection.add(c);
    else runSelection.delete(c);
  }
  showRunChoices();
}
el('pickRequirements').onclick = () => {
  const ids = new Set(el('runRequirementIds').value.split('\n').map(id => id.trim()).filter(Boolean));
  const status = el('requirementPickStatus');
  if (!ids.size) {
    status.textContent = '请输入至少一个需求编号。';
    return;
  }
  const matched = new Set();
  let count = 0;
  for (const item of plan.cases) {
    if (!ids.has(item.requirement_id)) continue;
    matched.add(item.requirement_id);
    runSelection.add(item);
    count++;
  }
  const missing = [...ids].filter(id => !matched.has(id));
  status.textContent = '匹配 ' + matched.size + ' 项需求，勾选 ' + count + ' 条用例。' +
    (missing.length ? ' 计划内没有对应的用例：' + missing.join('、') + '。' : '');
  showRunChoices();
};
el('runRequirementIds').oninput = () => { el('requirementPickStatus').textContent = ''; };
el('runFilter').oninput = showRunChoices;
el('selectVisibleRuns').onclick = () => selectFilteredRuns(true);
el('clearVisibleRuns').onclick = () => selectFilteredRuns(false);
el('rangeMode').onchange = executionChoices;
el('retryStopped').onclick = () => {
  el('rangeMode').value = 'subset';
  runSelection = new Set(plan.cases.filter((c) => previousStops.includes(c.case_id)));
  executionChoices();
  message('已按上一轮记录勾选编号。可调整后按当前计划重新执行。');
};
const message = (text) => {
  el('status').textContent = text;
};
function nextId() {
  const used = new Set(plan.cases.map((c) => c.case_id));
  let n = 1;
  while (used.has('C-' + String(n).padStart(2, '0'))) n++;
  return 'C-' + String(n).padStart(2, '0');
}
let edition = 0, evidence = null;
function showEvidenceScope() {
  const label = el('evidenceScope');
  label.hidden = !evidence || (evidence.plan === plan && evidence.edition === edition);
  if (!label.hidden) {
    const reason = evidence.plan === plan ? '当前计划已编辑' : '已切换计划';
    label.textContent = reason + '。以下记录属于「' + evidence.title + '」提交时的版本，可下载本轮计划核对。';
  }
}
function change() {
  dirty = true;
  edition++;
  showEvidenceScope();
}
function caseList() {
  executionChoices();
  el('cases').replaceChildren(
    ...plan.cases.map((c, i) => {
      const button = document.createElement('button');
      button.textContent = c.case_id + ' · ' + (c.scenario || '待填写场景');
      button.setAttribute('aria-current', String(i === selected));
      button.onclick = () => {
        selected = i;
        render();
      };
      return button;
    })
  );
}
function stepButton(text, label, click, disabled = false) {
  const node = document.createElement('button');
  node.textContent = text;
  node.setAttribute('aria-label', label);
  node.onclick = click;
  node.disabled = disabled;
  return node;
}
function renderSteps() {
  const steps = current().steps;
  el('steps').replaceChildren(
    ...steps.map((s, i) => {
      const li = document.createElement('li'),
        bar = document.createElement('div'),
        name = document.createElement('strong'),
        tools = document.createElement('div');
      bar.className = 'bar';
      tools.className = 'tools';
      name.textContent = i + 1 + '. ' + JourneyPlan.actions[s.action].label;
      const reorder = (delta) => {
        [steps[i], steps[i + delta]] = [steps[i + delta], steps[i]];
        change();
        renderSteps();
      };
      tools.append(
        stepButton('上移', '上移第 ' + (i + 1) + ' 步', () => reorder(-1), i === 0),
        stepButton('下移', '下移第 ' + (i + 1) + ' 步', () => reorder(1), i === steps.length - 1),
        stepButton('移除', '移除第 ' + (i + 1) + ' 步', () => {
          steps.splice(i, 1);
          change();
          renderSteps();
        })
      );
      bar.append(name, tools);
      li.append(bar);
      const fields = document.createElement('div');
      fields.className = 'fields';
      for (const [key, title] of JourneyPlan.actions[s.action].fields) {
        const label = document.createElement('label'),
          input = document.createElement(
            ['role', 'state', 'response'].includes(key) ? 'select' :
              ['expectedKeys', 'message'].includes(key) ? 'textarea' : 'input'
          );
        if (key === 'role') {
          for (const role of JourneyPlan.rolesFor(s.action)) input.add(new Option(role, role));
        }
        if (key === 'state')
          for (const state of JourneyPlan.states) input.add(new Option(state, state));
        if (key === 'count') {
          input.type = 'number';
          input.min = '0';
          input.step = '1';
        }
        if (key === 'response')
          for (const [response, label] of Object.entries(JourneyPlan.confirmResponses))
            input.add(new Option(label, response));
        if (key === 'expectedKeys' || key === 'message') input.rows = 4;
        input.value = key === 'expectedKeys' ? (s[key] || []).join('\n') : (s[key] ?? '');
        input.setAttribute('aria-label', '第 ' + (i + 1) + ' 步 ' + title);
        input.oninput = () => {
          if (key === 'count') {
            if (input.value === '') delete s.count;
            else s.count = input.valueAsNumber;
          } else if (key === 'expectedKeys') {
            s.expectedKeys = input.value.split('\n').filter(value => value.trim());
          } else if (key === 'name' && s.action === 'expectRoleCount' && input.value === '') {
            delete s.name;
          } else s[key] = input.value;
          change();
        };
        label.append(title, input);
        fields.append(label);
      }
      li.append(fields);
      if (['visit', 'expectPath'].includes(s.action)) {
        const label = document.createElement('label'),
          input = document.createElement('input');
        input.value = s.app || '';
        input.placeholder = '留空使用主系统';
        input.setAttribute('aria-label', '第 ' + (i + 1) + ' 步 系统代号');
        input.oninput = () => {
          if (input.value) s.app = input.value;
          else delete s.app;
          change();
        };
        label.append('系统代号（可选）', input);
        fields.append(label);
      }
      if (JourneyPlan.canScope(s.action)) li.append(scopeEditor(s, i));
      return li;
    })
  );
}
function scopeEditor(step, index) {
  const details = document.createElement('details'),
    title = document.createElement('summary'),
    body = document.createElement('div');
  const count = step.within?.length || 0;
  title.textContent = '限定操作范围' + (count ? ' · ' + count + ' 层' : '（可选）');
  details.append(title, body);
  const refresh = () => {
    body.replaceChildren();
    title.textContent =
      '限定操作范围' + (step.within?.length ? ' · ' + step.within.length + ' 层' : '（可选）');
    for (const [n, scope] of (step.within || []).entries()) {
      const group = document.createElement('div'),
        label = document.createElement('label'),
        role = document.createElement('select');
      group.className = 'fields';
      for (const value of JourneyPlan.scopeRoles) role.add(new Option(value, value));
      role.value = scope.role;
      label.append('第 ' + (n + 1) + ' 层范围角色', role);
      const valueLabel = document.createElement('label'),
        value = document.createElement('input');
      const field = scope.role === 'row' ? 'cell' : 'name';
      value.value = scope[field];
      valueLabel.append(field === 'cell' ? '行内唯一单元格文字' : '范围完整名称', value);
      value.oninput = () => {
        scope[field] = value.value;
        change();
      };
      role.onchange = () => {
        step.within[n] = {
          role: role.value,
          [role.value === 'row' ? 'cell' : 'name']: value.value,
        };
        change();
        refresh();
      };
      const remove = stepButton(
        '移除范围',
        '移除第 ' + (index + 1) + ' 步第 ' + (n + 1) + ' 层范围',
        () => {
          step.within.splice(n, 1);
          if (!step.within.length) delete step.within;
          change();
          refresh();
        }
      );
      group.append(label, valueLabel, remove);
      body.append(group);
    }
    body.append(
      stepButton('添加范围', '为第 ' + (index + 1) + ' 步添加范围', () => {
        (step.within ||= []).push({ role: 'dialog', name: '' });
        change();
        refresh();
      })
    );
  };
  refresh();
  return details;
}
function render() {
  el('title').value = plan.title;
  el('caseId').value = current().case_id;
  el('reqId').value = current().requirement_id;
  el('scenario').value = current().scenario;
  el('dropCase').disabled = plan.cases.length === 1;
  caseList();
  renderSteps();
}
for (const [id, key] of [
  ['caseId', 'case_id'],
  ['reqId', 'requirement_id'],
  ['scenario', 'scenario'],
])
  el(id).oninput = () => {
    current()[key] = el(id).value;
    change();
    caseList();
  };
el('title').oninput = () => {
  plan.title = el('title').value;
  change();
};
for (const [action, definition] of Object.entries(JourneyPlan.actions))
  el('newAction').add(new Option(definition.label, action));
el('addStep').onclick = () => {
  const action = el('newAction').value,
    s = { action };
  for (const [key] of JourneyPlan.actions[action].fields) {
    if (key === 'count' || (action === 'expectRoleCount' && key === 'name')) continue;
    s[key] =
      key === 'role' ? 'button' : key === 'state' ? 'enabled' :
        key === 'path' ? 'index.html' : key === 'expectedKeys' ? [] : key === 'response' ? 'dismiss' : '';
  }
  current().steps.push(s);
  change();
  renderSteps();
  el('steps').lastElementChild?.querySelector('input,select')?.focus();
};
el('addCase').onclick = () => {
  plan.cases.push(blankCase(nextId()));
  selected = plan.cases.length - 1;
  change();
  render();
  el('reqId').focus();
};
el('copy').onclick = () => {
  const copy = structuredClone(current());
  copy.case_id = nextId();
  plan.cases.push(copy);
  selected = plan.cases.length - 1;
  change();
  render();
};
el('dropCase').onclick = () => {
  if (!confirm('移除当前用例及其步骤？')) return;
  plan.cases.splice(selected, 1);
  selected = Math.min(selected, plan.cases.length - 1);
  change();
  render();
};
el('import').onclick = () => el('file').click();
el('file').onchange = async () => {
  const input = el('file');
  const file = input.files[0];
  if (!file) return;
  try {
    const bytes = await file.arrayBuffer();
    if (input.files[0] !== file) return;
    const next = JourneyPlan.validate(JourneyPlan.readJSON(bytes));
    if (dirty && !confirm('替换当前未保存的计划？')) return;
    plan = next;
    showEvidenceScope();
    runSelection.clear();
    previousStops = [];
    el('runFilter').value = '';
    el('runRequirementIds').value = '';
    el('requirementPickStatus').textContent = '';
    el('rangeMode').value = 'all';
    selected = 0;
    dirty = false;
    render();
    message('已打开 ' + file.name);
  } catch (e) {
    if (input.files[0] === file) message('无法导入。' + e.message);
  } finally {
    if (input.files[0] === file) input.value = '';
  }
};
el('save').onclick = () => {
  try {
    JourneyPlan.validate(plan);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' })
    );
    a.download = 'journey-plan.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    dirty = false;
    message('计划已导出。');
  } catch (e) {
    message(e.message);
  }
};
function linkPreviousReport(previousJob) {
  if (!previousJob) return;
  const link = document.createElement('a');
  link.href = '/runs/' + previousJob + '/report.html';
  link.textContent = '打开续跑前的报告';
  link.target = '_blank';
  link.rel = 'noopener';
  el('artifacts').append(link);
}
function offerResume(url, submitted, notice, label) {
  const resume = el('resumeRun');
  resume.hidden = false;
  resume.textContent = label;
  resume.onclick = () => launchRun(url, submitted, notice);
}
function showResults(job) {
  previousStops = evidence.plan !== plan ? [] : [
    ...new Set(
      job.results
        .filter((r) => r.result === 'failed' || r.result === 'blocked')
        .map((r) => r.case_id)
    ),
  ];
  executionChoices();
  if (job.scope?.omitted.length)
    el('job').textContent += ' 本轮未执行　' + job.scope.omitted.join('、');
  const folder = '/runs/' + job.id + '/';
  el('artifacts').replaceChildren(
    ...[
      'report.html',
      'journey-evidence.zip',
      'plan.json',
      'report.md',
      'report.json',
      'cases.csv',
      'runs.csv',
    ].map((file) => {
      const a = document.createElement('a');
      a.href = folder + file;
      a.textContent =
        { 'journey-evidence.zip': '下载完整证据包', 'report.html': '打开复验报告', 'plan.json': '下载本轮计划' }[file] || file;
      if (file === 'report.html') {
        a.target = '_blank';
        a.rel = 'noopener';
      }
      return a;
    })
  );
  linkPreviousReport(job.previousJob);
  if (job.interrupted?.pending.length) {
    offerResume(
      '/runs/' + job.id + '/resume',
      evidence,
      '正在按上一轮提交的计划继续未开始的版本用例。',
      '续跑上一轮未开始的用例'
    );
  }
  if (job.targetChecks?.length) {
    const ul = document.createElement('ul');
    for (const c of job.targetChecks) {
      const li = document.createElement('li');
      li.textContent = c.version + ' · ' + c.detail;
      ul.append(li);
    }
    el('artifacts').append(ul);
  }
  if (job.comparisons?.length) {
    const list = document.createElement('ul');
    for (const c of job.comparisons) {
      const li = document.createElement('li');
      li.textContent = c.case_id + ' · ' + c.baseline + ' → ' + c.candidate + ' · ' + c.outcome;
      list.append(li);
    }
    el('artifacts').append(list);
  }
  el('outcomes').replaceChildren(
    ...job.results.map((r) => {
      const box = document.createElement('article'),
        title = document.createElement('b');
      box.dataset.result = r.result;
      title.textContent = r.version + ' / ' + r.case_id + ' / ' + r.result;
      box.append(title);
      if (r.reason) {
        const detail = document.createElement('pre');
        detail.textContent = r.reason;
        box.append(detail);
      }
      if (r.screenshot) {
        const link = document.createElement('a');
        link.href = folder + r.screenshot;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = '查看实际页面';
        box.append(document.createElement('br'), link);
      }
      return box;
    })
  );
}
async function json(url, options) {
  const response = await fetch(url, options),
    data = await response.json();
  if (!response.ok) throw Error(data.error || String(response.status));
  return data;
}
async function follow(id) {
  const stop = el('stopRun');
  let requestingStop = false;
  const requestStop = async () => {
    requestingStop = true;
    stop.disabled = true;
    try {
      await json('/runs/' + id + '/stop', {
        method: 'POST',
        headers: { 'X-Journey-Token': session.token },
      });
    } catch (error) {
      requestingStop = false;
      if (stop.onclick === requestStop && !stop.hidden) message(error.message);
    }
  };
  stop.onclick = requestStop;
  try {
    let job;
    do {
      job = await json('/runs/' + id);
      stop.hidden = job.status !== 'running';
      stop.disabled = requestingStop || Boolean(job.stopRequested);
      el('job').textContent =
        job.title + ' · 已记录 ' + job.progress.length + ' / ' + job.total + ' 条版本用例。' +
        (job.status === 'running' && job.stopRequested ? ' 正在等待当前用例完成。' : '');
      if (job.status === 'running') await new Promise((resolve) => setTimeout(resolve, 450));
    } while (job.status === 'running');
    if (job.status === 'error') {
      linkPreviousReport(job.previousJob);
      throw Error(job.error);
    }
    showResults(job);
    if (job.interrupted) {
      const count = job.interrupted.pending.length;
      el('job').textContent += ' 已停止，' + count + ' 条版本用例未开始。';
      message('已保存停止前的结果、截图与原计划。');
    } else {
      message('复验已结束，结果和截图已写入运行目录。');
    }
  } finally {
    stop.hidden = true;
    stop.onclick = null;
  }
}
async function launchRun(url, submitted, notice, payload) {
  const resume = el('resumeRun');
  el('run').disabled = true;
  resume.disabled = true;
  try {
    const job = await json(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Journey-Token': session.token },
      body: payload,
    });
    evidence = submitted;
    resume.hidden = true;
    resume.onclick = null;
    showEvidenceScope();
    el('artifacts').replaceChildren();
    el('outcomes').replaceChildren();
    message(notice);
    await follow(job.id);
  } catch (e) {
    message(e.message);
  } finally {
    el('run').disabled = !session;
    resume.disabled = false;
  }
}
el('run').onclick = () => {
  try {
    JourneyPlan.validate(plan);
    const caseIds =
      el('rangeMode').value === 'all' ? undefined : [...runSelection].map((c) => c.case_id);
    JourneyPlan.caseScope(plan, caseIds);
    return launchRun(
      '/runs',
      { plan, edition, title: plan.title },
      '正在使用当前计划快照执行复验。',
      JSON.stringify({ plan, caseIds })
    );
  } catch (error) {
    message(error.message);
  }
};
window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});
async function start() {
  render();
  if (location.protocol === 'file:') {
    message('可离线编写计划。需要运行时，在项目目录执行 npm start。');
    return;
  }
  const startingPlan = plan;
  const startingEdition = edition;
  try {
    const [connection, sample] = await Promise.all([json('/session'), json('/example-plan.json')]);
    const loadedPlan = JourneyPlan.validate(connection.lastPlan || connection.initialPlan || sample);
    session = connection;
    const keepEditor = plan !== startingPlan || edition !== startingEdition;
    if (!keepEditor) {
      plan = loadedPlan;
      if (session.lastCaseIds) {
        el('rangeMode').value = 'subset';
        runSelection = new Set(plan.cases.filter((c) => session.lastCaseIds.includes(c.case_id)));
      }
      selected = 0;
      render();
    }
    el('targets').replaceChildren(
      ...session.targets.map((t) => {
        const li = document.createElement('li');
        li.textContent = [
          t.version + ' · ' + t.baseUrl,
          ...Object.entries(t.apps || {}).map(([name, app]) => name + ' · ' + app.baseUrl),
        ].join(' / ');
        return li;
      })
    );
    if (session.lastJob) {
      evidence = { plan: loadedPlan, edition, title: loadedPlan.title };
      showEvidenceScope();
      message('正在恢复上一轮执行状态。');
      try {
        await follow(session.lastJob);
      } catch (error) {
        message(error.message);
      }
    } else if (session.initialResume) {
      offerResume(
        '/resume-bundle',
        { plan: loadedPlan, edition, title: loadedPlan.title },
        '正在按证据包中的原计划续跑。',
        '续跑证据包中的未开始用例'
      );
      message('已读取批次 ' + session.initialResume.fromRunId + '，有 ' +
        session.initialResume.count + ' 条版本用例尚未开始。请核对目标后续跑。');
    } else if (keepEditor) message('已连接本地执行器，当前计划已保留。');
    else if (session.initialPlan) message('已载入启动时指定的计划，请核对目标版本后运行。');
    else message('已载入示例计划。使用自己的原型时可导入匹配的计划。');
    el('run').disabled = false;
  } catch (e) {
    message('未连接本地执行器，可继续编写并保存计划。');
  }
}
start();

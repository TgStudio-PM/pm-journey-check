/* Shared validation for the offline plan editor and the local runner. */
(function () {
  'use strict';
  const actions = {
    visit: { label: '打开相对路径', fields: [['path', '相对路径']] },
    click: {
      label: '点击按钮或链接',
      fields: [
        ['role', '控件角色'],
        ['name', '可见名称'],
      ],
    },
    fill: {
      label: '填写字段',
      fields: [
        ['label', '字段标签'],
        ['value', '填写值'],
      ],
    },
    captureValue: {
      label: '记下字段值',
      fields: [
        ['label', '来源字段'],
        ['as', '保存名称'],
      ],
    },
    fillFrom: {
      label: '填入已记下的值',
      fields: [
        ['label', '目标字段'],
        ['from', '保存名称'],
      ],
    },
    expectValueFrom: {
      label: '核对两个字段一致',
      fields: [
        ['label', '待核对字段'],
        ['from', '保存名称'],
      ],
    },
    select: {
      label: '选择下拉项',
      fields: [
        ['label', '字段标签'],
        ['value', '选项显示名称'],
      ],
    },
    check: { label: '勾选复选框', fields: [['label', '字段标签']] },
    uncheck: { label: '取消勾选', fields: [['label', '字段标签']] },
    back: { label: '浏览器返回', fields: [] },
    reload: { label: '刷新当前页', fields: [] },
    expectCsvCell: {
      label: '下载 CSV 并核对单元格',
      fields: [
        ['role', '下载控件角色'], ['name', '下载控件名称'], ['keyColumn', '标识列名'],
        ['keyValue', '记录标识值'], ['column', '待核对列名'], ['value', '预期单元格文字'],
      ],
    },
    expectCsvRowCount: {
      label: '下载 CSV 并核对记录数',
      fields: [
        ['role', '下载控件角色'], ['name', '下载控件名称'], ['count', '预期记录数'],
        ['column', '筛选列名（可选）'], ['value', '要匹配的完整值（可为空）'],
      ],
    },
    expectCsvKeys: {
      label: '下载 CSV 并核对记录清单',
      fields: [
        ['role', '下载控件角色'], ['name', '下载控件名称'], ['keyColumn', '标识列名'],
        ['expectedKeys', '预期标识（每行一个，可留空）'],
      ],
    },
    expectText: { label: '核对可见文本', fields: [['text', '完整可见文本']] },
    expectValue: {
      label: '核对字段值',
      fields: [
        ['label', '字段标签'],
        ['value', '预期值'],
      ],
    },
    expectRole: {
      label: '核对控件可见',
      fields: [
        ['role', '控件角色'],
        ['name', '可见名称'],
      ],
    },
    expectRoleCount: {
      label: '核对可见项目数量',
      fields: [
        ['role', '控件角色'],
        ['name', '可见名称（可选）'],
        ['count', '预期数量'],
      ],
    },
    expectNativeConfirm: {
      label: '核对浏览器确认框',
      fields: [
        ['role', '触发控件角色'], ['name', '触发控件名称'],
        ['message', '完整确认提示'], ['response', '核对后的操作'],
      ],
    },
    expectHidden: {
      label: '核对控件不可见',
      fields: [
        ['role', '控件角色'],
        ['name', '可见名称'],
      ],
    },
    expectState: {
      label: '核对控件状态',
      fields: [
        ['role', '控件角色'],
        ['name', '可见名称'],
        ['state', '预期状态'],
      ],
    },
    expectPath: { label: '核对页面路径', fields: [['path', '相对路径']] },
  };
  const roles = [
    'button',
    'link',
    'heading',
    'tab',
    'checkbox',
    'radio',
    'textbox',
    'combobox',
    'menuitem',
    'option',
    'treeitem',
    'switch',
    'spinbutton',
    'cell',
    'rowheader',
  ];
  const countRoles = [...roles, 'row', 'listitem', 'article'];
  const isCsvDownload = (action) => ['expectCsvCell', 'expectCsvRowCount', 'expectCsvKeys'].includes(action);
  function rolesFor(action) {
    if (isCsvDownload(action) || action === 'expectNativeConfirm') return ['button', 'link'];
    if (action === 'expectRoleCount') return countRoles;
    return roles;
  }
  const confirmResponses = { accept: '确认', dismiss: '取消' };
  const states = ['enabled', 'disabled', 'editable', 'readonly', 'checked', 'unchecked'];
  const scopeRoles = ['dialog', 'table', 'region', 'group', 'form', 'row'];
  const canScope = (action) => !['visit', 'back', 'reload', 'expectPath'].includes(action);
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  function alias(name) {
    if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(name))
      throw Error('系统代号须以字母开头，使用不超过 40 个字母、数字、下划线或连字符');
    return name;
  }
  function required(v, label) {
    if (typeof v !== 'string' || !v.trim()) throw Error('请填写' + label);
  }
  function keys(object, allowed, label) {
    const extra = Object.keys(object).filter((k) => !allowed.includes(k));
    if (extra.length) throw Error(label + '含无法识别的字段 ' + extra.join('、'));
  }
  function relativePath(value) {
    required(value, '路径');
    if (
      value !== value.trim() ||
      /^[a-z][a-z0-9+.-]*:/i.test(value) ||
      value.startsWith('/') ||
      value.includes('\\') ||
      /[\u0000-\u001f\u007f]/.test(value)
    )
      throw Error('路径须相对于目标入口目录，例如 index.html 或 review/detail.html');
    const base = 'http://localhost/prototype-root/';
    const url = new URL(value, base);
    if (!url.href.startsWith(base)) throw Error('路径超出目标入口目录');
  }
  function validate(plan) {
    if (!isObject(plan) || plan.schema !== 1) throw Error('计划版本须为 schema 1');
    keys(plan, ['schema', 'title', 'cases'], '计划');
    required(plan.title, '计划名称');
    if (!Array.isArray(plan.cases) || !plan.cases.length) throw Error('至少需要一条验收用例');
    const ids = new Set();
    for (const [i, c] of plan.cases.entries()) {
      if (!isObject(c)) throw Error('第 ' + (i + 1) + ' 条用例格式错误');
      keys(c, ['case_id', 'requirement_id', 'scenario', 'steps'], '用例');
      for (const [key, label] of [
        ['case_id', '用例编号'],
        ['requirement_id', '需求编号'],
        ['scenario', '场景说明'],
      ])
        required(c[key], label);
      if (c.case_id !== c.case_id.trim() || c.requirement_id !== c.requirement_id.trim())
        throw Error('编号首尾含空白');
      if (ids.has(c.case_id)) throw Error('用例编号重复 ' + c.case_id);
      ids.add(c.case_id);
      if (!Array.isArray(c.steps) || !c.steps.length || c.steps[0]?.action !== 'visit')
        throw Error(c.case_id + ' 的第一步须打开路径');
      if (
        !c.steps.some(
          (step) => typeof step?.action === 'string' && step.action.startsWith('expect')
        )
      )
        throw Error(c.case_id + ' 至少需要一个核对步骤');
      const saved = new Set();
      for (const [j, s] of c.steps.entries()) {
        try {
          if (!isObject(s) || !Object.hasOwn(actions, s.action)) throw Error('未知操作');
          const fields = actions[s.action].fields;
          keys(
            s,
            [
              'action',
              ...fields.map(([key]) => key),
              ...(canScope(s.action) ? ['within'] : []),
              ...(['visit', 'expectPath'].includes(s.action) ? ['app'] : []),
            ],
            '步骤'
          );
          for (const [key, label] of fields) {
            if (key === 'value' && ['fill', 'expectValue', 'expectCsvCell'].includes(s.action)) {
              if (typeof s[key] !== 'string') throw Error('字段值须为文本');
            } else if (key === 'expectedKeys') {
              const expected = s.expectedKeys;
              if (!Array.isArray(expected) || expected.some(value =>
                typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)))
                throw Error('预期标识须为列表，每项须为一行非空文本');
              if (new Set(expected).size !== expected.length) throw Error('预期标识不能重复');
            } else if (key === 'count') {
              if (!Number.isSafeInteger(s.count) || s.count < 0)
                throw Error('预期数量须为非负整数');
            } else if (s.action === 'expectCsvRowCount' && (key === 'column' || key === 'value')) {
              if (s[key] !== undefined && typeof s[key] !== 'string')
                throw Error('筛选列名和匹配值须为文本');
            } else if (s.action === 'expectRoleCount' && key === 'name') {
              if (s.name !== undefined && typeof s.name !== 'string')
                throw Error('可见名称须为文本');
            } else required(s[key], label);
          }
          if (s.path !== undefined) relativePath(s.path);
          if (s.app !== undefined) alias(s.app);
          if (s.from !== undefined && !saved.has(s.from))
            throw Error('本条用例尚未记下「' + s.from + '」');
          if (s.as !== undefined) {
            if (saved.has(s.as) || s.as !== s.as.trim()) throw Error('保存名称重复或首尾含空白');
            saved.add(s.as);
          }
          if (s.action === 'expectCsvRowCount' && !s.column && s.value)
            throw Error('请填写筛选列名，或清空匹配值');
          if (isCsvDownload(s.action) && !['button', 'link'].includes(s.role))
            throw Error('下载控件须为按钮或链接');
          if (s.role !== undefined && !rolesFor(s.action).includes(s.role))
            throw Error('控件角色不在可选范围内');
          if (s.action === 'expectNativeConfirm' && !Object.hasOwn(confirmResponses, s.response))
            throw Error('确认框操作须选择确认或取消');
          if (s.state !== undefined && !states.includes(s.state)) throw Error('预期控件状态无效');
          if (s.within !== undefined) {
            if (!Array.isArray(s.within)) throw Error('操作范围须为列表');
            for (const scope of s.within) {
              if (!isObject(scope) || !scopeRoles.includes(scope.role)) throw Error('范围角色无效');
              const field = scope.role === 'row' ? 'cell' : 'name';
              keys(scope, ['role', field], '操作范围');
              required(scope[field], scope.role === 'row' ? '定位行的单元格内容' : '范围名称');
            }
          }
        } catch (error) {
          throw Error(c.case_id + ' 第 ' + (j + 1) + ' 步 · ' + error.message);
        }
      }
    }
    return plan;
  }
  function describeNativeDialog(dialog) {
    if (!dialog) return '';
    return '实际浏览器弹窗 ' + dialog.type + '「' + dialog.message + '」 · 已' +
      confirmResponses[dialog.response];
  }
  function describeStep(step) {
    const scope = (step.within || [])
      .map((s) =>
        s.role === 'row' ? '单元格「' + s.cell + '」所在行' : s.role + '「' + s.name + '」'
      )
      .join(' → ');
    const fields = actions[step.action]?.fields || [];
    return [
      scope ? '范围 ' + scope : '',
      step.app ? '系统「' + step.app + '」' : '',
      ...fields
        .filter(([key]) => {
          if (step.action === 'expectRoleCount' && key === 'name') return !!step.name;
          return !(step.action === 'expectCsvRowCount' && !step.column && ['column', 'value'].includes(key));
        })
        .map(([key, label]) => label + '「' +
          (key === 'expectedKeys' ? JSON.stringify(step[key]) :
            key === 'response' ? (confirmResponses[step[key]] || '') : (step[key] ?? '')) + '」'),
    ]
      .filter(Boolean)
      .join('，');
  }
  function caseScope(plan, ids) {
    const planned = plan.cases.map((c) => c.case_id);
    if (ids === undefined) return { selected: planned, omitted: [] };
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
      throw Error('本轮至少选择一条用例，编号不可重复');
    const known = new Set(planned),
      selected = new Set(ids);
    for (const id of ids) if (!known.has(id)) throw Error('计划中找不到本轮用例 ' + id);
    return {
      selected: planned.filter((id) => selected.has(id)),
      omitted: planned.filter((id) => !selected.has(id)),
    };
  }
  function readJSON(bytes) {
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw Error('JSON 无法按 UTF-8 读取，请核对文件编码。');
    }
    return JSON.parse(text);
  }
  const api = {
    readJSON,
    caseScope,
    alias,
    actions,
    roles,
    rolesFor,
    isCsvDownload,
    confirmResponses,
    states,
    scopeRoles,
    canScope,
    validate,
    describeStep,
    describeNativeDialog,
    relativePath,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.JourneyPlan = api;
})();

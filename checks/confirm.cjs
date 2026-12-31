'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../runner');

const content = '<!doctype html><meta charset="utf-8"><button id="submit">提交编号 007</button>' +
  '<button id="alert">显示普通提示</button><button id="none">只显示页面状态</button><p id="result"></p>' +
  '<script>' +
  'submit.onclick = async () => {' +
  'if (confirm("确认提交编号 007？")) { await fetch("/commit",{method:"POST"}); result.textContent="已提交"; }' +
  'else result.textContent="已取消提交"; };' +
  'document.getElementById("alert").onclick = () => window.alert("确认提交编号 007？");' +
  'none.onclick = () => {result.textContent="无确认框";};' +
  '</script>';

async function verify(browser) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'journey-confirm-'));
  let commits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/commit' && req.method === 'POST') {
      commits++;
      res.end('ok');
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(content);
    }
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const trigger = { action:'expectNativeConfirm', role:'button', name:'提交编号 007',
      message:'确认提交编号 007？', response:'accept' };
    const make = (id, check, text) => ({
      case_id:id, requirement_id:'SUBMIT', scenario:'核对原生确认框',
      steps: [{action:'visit',path:'./'}, {...trigger,...check}, ...(text ? [{action:'expectText',text}] : [])],
    });
    const cases = [
      make('ACCEPT', {}, '已提交'),
      make('CANCEL', {response:'dismiss'}, '已取消提交'),
      make('WRONG', {message:'另一份记录'}),
      make('ALERT', {name:'显示普通提示'}),
      make('ABSENT', {name:'只显示页面状态'}),
    ];
    const {report,dir} = await run({plan:{schema:1,title:'确认框验收',cases},
      targets:[{version:'本机样例',baseUrl:'http://127.0.0.1:'+server.address().port+'/'}],
      output:folder,channel:browser,timeout:1500});
    assert.equal(commits, 1);
    assert.deepEqual(report.results.map(item => item.result), ['passed','passed','failed','failed','failed']);
    const expected = {type:'confirm',message:trigger.message,response:'dismiss'};
    assert.deepEqual(report.results.map(result => result.steps[1].nativeDialog), [
      {...expected,response:'accept'}, expected, expected, {...expected,type:'alert'}, undefined,
    ]);
    for (const file of ['report.html','report.md']) {
      const body = await fs.readFile(path.join(dir,file),'utf8');
      assert.ok(body.includes('实际浏览器弹窗 confirm「确认提交编号 007？」 · 已确认'));
      assert.ok(body.includes('实际浏览器弹窗 alert「确认提交编号 007？」 · 已取消'));
    }
    console.log('Verified native confirmation, cancellation, mismatch, missing dialog and evidence with only one actual submission.');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const target = await fs.realpath(folder);
    const parent = await fs.realpath(os.tmpdir());
    if (path.dirname(target) === parent && path.basename(target).startsWith('journey-confirm-'))
      await fs.rm(target,{recursive:true,force:true});
  }
}
verify(process.argv[2] || 'chromium').catch(error => { console.error(error); process.exitCode=1; });

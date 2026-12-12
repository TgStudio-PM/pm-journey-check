'use strict';
const http = require('node:http');
function page(title, body) {
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    title +
    '</title><style>body{font:16px/1.65 system-ui,sans-serif;background:#f5f7f6;color:#20343c;margin:0}header{background:#23483f;color:white;padding:16px 5vw}main{max-width:820px;margin:36px auto;padding:25px;background:white;border:1px solid #ccd7d2}label{display:grid;margin:12px 0;gap:5px}input,textarea,button{font:inherit;padding:6px;border:1px solid #afbdb8;border-radius:4px}button{background:#2c644e;color:white;cursor:pointer}a{color:#185f54}</style><header>样书借阅 · 本地演练</header><main><h1>' +
    title +
    '</h1>' +
    body +
    '</main></html>'
  );
}
async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
}
function receiptServer() {
  return http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const match = /^\/(baseline|candidate)\/(index\.html|build-info\.txt)$/.exec(pathname);
    if (!match) {
      res.writeHead(404);
      res.end();
      return;
    }
    const [, build, resource] = match;
    if (resource === 'build-info.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('receipt-' + build);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    const records = { 'A-16': 'A-16', 'A-17': build === 'candidate' ? 'A-17' : 'A-16' };
    res.end(
      page(
        '馆藏回执查询',
        '<form><label>查询借阅单号<input id="lookup"></label><button>查询回执</button></form>' +
          '<p role="status"></p><section hidden aria-label="馆藏回执"><label>回执所列借阅单号<input readonly></label></section>' +
          '<script>const records=' +
          JSON.stringify(records) +
          ';document.querySelector("form").onsubmit=(e)=>{' +
          'e.preventDefault();const key=document.querySelector("#lookup").value,found=Object.hasOwn(records,key);' +
          'document.querySelector("section").hidden=!found;document.querySelector("[readonly]").value=found?records[key]:"";' +
          'document.querySelector("[role=status]").textContent=found?"已找到回执":"没有对应回执";};</script>'
      )
    );
  });
}
async function startDemo() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const versionFile = /^\/(baseline|candidate)\/build-info\.txt$/.exec(url.pathname);
    if (versionFile) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('borrow-' + versionFile[1] + '\n');
      return;
    }
    const match = /^\/(baseline|candidate)\/(index|inbox|detail|ledger)\.html$/.exec(url.pathname);
    if (!match) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const [, build, route] = match;
    let html;
    if (route === 'index')
      html = page(
        '借阅员工作台',
        '<a href="inbox.html">我的待办</a> · <a href="ledger.html">只读借阅台账</a>'
      );
    if (route === 'inbox')
      html = page('我的待办', '<p>退回待补充</p><a href="detail.html">处理样书借阅单 A-17</a>');
    if (route === 'ledger')
      html = page(
        '只读借阅台账',
        '<table aria-label="借阅记录"><thead><tr><th>编号</th><th>操作</th></tr></thead><tbody>' +
          ['A-16', 'A-17']
            .map(
              (id) =>
                '<tr><td>' + id + '</td><td><button data-id="' + id + '">查看</button></td></tr>'
            )
            .join('') +
          '</tbody></table><dialog id="detail" aria-label="借阅详情"><label>借阅编号<input readonly id="code"></label><button id="close">关闭</button></dialog>' +
          '<script>const detail=document.getElementById("detail"),code=document.getElementById("code");for(const button of document.querySelectorAll("[data-id]"))button.onclick=()=>{code.value=button.dataset.id;detail.showModal()};document.getElementById("close").onclick=()=>detail.close()</script>'
      );
    if (route === 'detail')
      html = page(
        '处理退回借阅单',
        '<label>原借阅编号<input readonly value="A-17"></label><label>补充说明<textarea id="note"></textarea></label><button id="save">保存草稿</button> <button id="send">重新提交</button><p id="message" role="status"></p><script>const note=document.getElementById("note"),message=document.getElementById("message");' +
          (build === 'candidate' ? 'note.value=sessionStorage.getItem("borrow-note") || "";' : '') +
          'document.getElementById("save").onclick=()=>{sessionStorage.setItem("borrow-note",note.value);message.textContent="草稿已保存"};document.getElementById("send").onclick=()=>{message.textContent=note.value.trim()?"已重新提交 A-17":"请填写补充说明"};</script>'
      );
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  });
  const root = await listen(server);
  const receipt = receiptServer();
  let receiptRoot;
  try {
    receiptRoot = await listen(receipt);
  } catch (error) {
    await new Promise((done) => server.close(done));
    throw error;
  }
  const apps = (build) => ({
    receipt: {
      baseUrl: receiptRoot + '/' + build + '/',
      versionCheck: { path: 'build-info.txt', text: 'receipt-' + build },
    },
  });
  return {
    targets: [
      {
        version: '演练基线',
        apps: apps('baseline'),
        baseUrl: root + '/baseline/',
        versionCheck: { path: 'build-info.txt', text: 'borrow-baseline' },
      },
      {
        version: '演练候选',
        apps: apps('candidate'),
        baseUrl: root + '/candidate/',
        versionCheck: { path: 'build-info.txt', text: 'borrow-candidate' },
      },
    ],
    close: () =>
      Promise.all(
        [server, receipt].map(
          (s) =>
            new Promise((done) => {
              s.close(done);
              s.closeIdleConnections();
            })
        )
      ),
  };
}
module.exports = { startDemo };

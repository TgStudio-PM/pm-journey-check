'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os'), path = require('node:path'), http = require('node:http');
const { createHash } = require('node:crypto');
const { run } = require('../runner');

async function verify(channel) {
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'journey-csv-'));
  const file = Buffer.from('\uFEFF记录号,最近复检不良数\r\n007,0\r\nEMPTY,\r\nMARKUP,<批次>\r\nUNSELECTED-RECORD-X,2\r\n');
  const emptyFile = Buffer.from('记录号,最近复检不良数\r\n');
  const server = http.createServer((req, res) => {
    if (req.url === '/handoff.csv' || req.url === '/empty.csv') {
      res.writeHead(200, {'Content-Type':'text/csv', 'Content-Disposition':'attachment; filename="handoff.csv"'});
      res.end(req.url === '/empty.csv' ? emptyFile : file);
    } else {
      res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
      res.end('<a href="/handoff.csv" download>导出交班清单</a><a href="/empty.csv" download>导出空清单</a>');
    }
  });
  try {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const step = {action:'expectCsvCell', role:'link', name:'导出交班清单', keyColumn:'记录号', keyValue:'007',
      column:'最近复检不良数', value:'0'};
    const makeCase = (id, value, keyValue = '007') => ({case_id:id, requirement_id:'QUALITY', scenario:'核对原表不良件数',
      steps:[{action:'visit',path:'./'},{...step,value,keyValue}]});
    const count = (id, expected, column, value) => ({
      case_id: id, requirement_id: 'QUALITY', scenario: '核对导出的记录范围',
      steps: [{ action: 'visit', path: './' }, {
        action: 'expectCsvRowCount', role: 'link', name: '导出交班清单', count: expected,
        ...(column ? { column, value } : {}),
      }],
    });
    const result = await run({plan:{schema:1,title:'交班表',cases:[
      makeCase('A','0'), makeCase('B','1'), makeCase('C','','EMPTY'), makeCase('D','<批次>','MARKUP'),
      makeCase('E','0','MISSING'),
      count('F',4), count('G',1,'记录号','007'), count('H',0,'记录号','7'), count('I',2,'记录号','007'),
      count('J',0,'缺失列','007'),
      {case_id:'K',requirement_id:'QUALITY',scenario:'条数相同但导出了清单外的记录',
        steps:[{action:'visit',path:'./'}, {action:'expectCsvKeys', role:'link', name:'导出交班清单',
          keyColumn:'记录号', expectedKeys:['007','EMPTY','MARKUP','REQUIRED']}]},
      {case_id:'L',requirement_id:'QUALITY',scenario:'空表不应有数据行',
        steps:[{action:'visit',path:'./'}, {action:'expectCsvKeys', role:'link', name:'导出空清单',
          keyColumn:'记录号', expectedKeys:[]}]},

    ]},
      targets:[{version:'工位',baseUrl:'http://127.0.0.1:'+server.address().port+'/'}],channel,output,timeout:3000});
    assert.deepEqual(result.report.results.map(r => r.result), ['passed','failed','passed','passed','failed','passed','passed','passed','failed','failed','failed','passed']);
    const digest = createHash('sha256').update(file).digest('hex');
    const fileEvidence = { name: 'handoff.csv', bytes: file.length, sha256: digest };
    assert.deepEqual(result.report.results.map(record => record.steps.at(-1).csvDownload), [
      { ...fileEvidence, line: 2, actual: '0' },
      { ...fileEvidence, line: 2, actual: '0' },
      { ...fileEvidence, line: 3, actual: '' },
      { ...fileEvidence, line: 4, actual: '<批次>' },
      fileEvidence,
      { ...fileEvidence, matchedRows: 4, totalRows: 4 },
      { ...fileEvidence, matchedRows: 1, totalRows: 4 },
      { ...fileEvidence, matchedRows: 0, totalRows: 4 },
      { ...fileEvidence, matchedRows: 1, totalRows: 4 },
      fileEvidence,
      { ...fileEvidence, matchedKeys: 3, totalRows: 4, missingKeys: ['REQUIRED'],
        unexpectedRows: 1, repeatedRows: 0, blankRows: 0 },
      { ...fileEvidence, bytes: emptyFile.length, sha256: createHash('sha256').update(emptyFile).digest('hex'),
        matchedKeys: 0, totalRows: 0, missingKeys: [], unexpectedRows: 0, repeatedRows: 0, blankRows: 0 },
    ]);
    const reason = result.report.results[1].reason;
    assert.match(reason,/预期为「1」，实际为「0」/);
    for (const report of ['report.html','report.md']) {
      const body = await fs.readFile(path.join(result.dir,report),'utf8');
      assert.ok(body.includes(digest));
      assert.match(body, /CSV 第 2 行，实际值 (?:&quot;|")0(?:&quot;|")/);
      assert.match(body, /CSV 第 3 行，实际值 (?:&quot;|"|&#34;){2}/);
      assert.match(body, /CSV 第 4 行，实际值 (?:&quot;|")&lt;批次&gt;(?:&quot;|")/);
      assert.match(body, /CSV 匹配 0 条，共 4 条数据记录/);
      assert.match(body, /CSV 匹配 1 条，共 4 条数据记录/);
      assert.match(body, /预期匹配 2 条，实际匹配 1 条/);
      assert.match(body, /CSV 标识匹配 3 项，共 4 条数据记录，缺失 1 项/);
      assert.match(body, /CSV 标识匹配 0 项，共 0 条数据记录，缺失 0 项/);
      assert.match(body, /清单外 1 条/);
      assert.ok(!body.includes('CSV 第 undefined 行'));
      assert.ok(!body.includes('UNSELECTED-RECORD-X'));
    }
    assert.ok(!(await fs.readdir(result.dir)).includes('handoff.csv'));
    console.log('Verified real CSV download, matching and mismatched evidence, and digest in handoff reports.');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(output,{recursive:true,force:true});
  }
}
verify(process.argv[2] || 'chromium').catch(error => { console.error(error); process.exitCode=1; });

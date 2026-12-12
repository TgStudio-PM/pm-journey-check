'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
function csv(rows) {
  return '\uFEFF'+rows.map(row=>row.map(value=>{
    let s=String(value);
    if(/^\s*[=+@-]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }).join(',')).join('\r\n')+'\r\n';
}
function escape(value) {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replace(/([\\`*_{}\[\]()|])/g,'\\$1').replace(/[\r\n]+/g,' ');
}
function markdown(report) {
  const out=['# '+escape(report.title),'','浏览器　'+escape(report.browser)+' '+escape(report.browserVersion),'','执行时间　'+report.startedAt,'',
    '本次记录浏览器实际执行的步骤、断言和到达的页面。业务签收由需求负责人核对。',''];
  for(const r of report.results){
    out.push('## '+escape(r.version)+' · '+escape(r.case_id)+' · '+r.result,'',
      '需求　'+escape(r.requirement_id)+'　场景　'+escape(r.scenario),'','到达页面　'+escape(r.url || '未进入页面'),'',
      '| 步骤 | 操作 | 目标或预期 | 执行结果 |','| --- | --- | --- | --- |');
    for(const s of r.steps){
      const description=Object.entries(s.step).filter(([k])=>k!=='action').map(([k,v])=>k+'='+v).join('，');
      out.push('| '+s.number+' | '+escape(s.label)+' | '+escape(description)+' | '+s.status+' |');
    }
    if(r.reason)out.push('','停止原因　'+escape(r.reason));
    if(r.screenshot)out.push('','[查看实际页面]('+r.screenshot+')');
    else if(r.captureError)out.push('','截图未保存　'+escape(r.captureError));
    out.push('');
  }
  return out.join('\n');
}
async function writeReports(dir,plan,report) {
  await fs.writeFile(path.join(dir,'cases.csv'),csv([['case_id','requirement_id','scenario'],...plan.cases.map(c=>[c.case_id,c.requirement_id,c.scenario])]));
  await fs.writeFile(path.join(dir,'runs.csv'),csv([['case_id','version','result','evidence'],...report.results.map(r=>[r.case_id,r.version,r.result,r.evidence])]));
  await fs.writeFile(path.join(dir,'report.md'),markdown(report));
  // Publish the machine-readable completion record after the related artifacts.
  await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
}
module.exports={csv,markdown,writeReports};

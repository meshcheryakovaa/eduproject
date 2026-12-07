'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/../src/app.js','utf8');
const pure=src.split('// Application')[0];
vm.runInNewContext(pure+`
function mockRow(teacher,room,values,hours=20){
  let l='¦'+'Дисциплина'.padEnd(30)+'='+String(hours).padStart(4)+' '+Array(45).fill('  -').join('')+' '.repeat(48)+'¦';
  l=setField(l,'teacher',teacher);l=setField(l,'room',room);
  for(const [w,v] of values)l=setWeek(l,w,String(v));
  return {text:l};
}
assert.deepEqual(parseClipboard('1\\t2\\r\\n3\\t4\\r\\n'),[['1','2'],['3','4']]);
assert.deepEqual(parseClipboard('1\\t\\r\\n\\t4'),[['1',''],['','4']]);
assert.deepEqual(parseClipboard(''),[['']]);
assert.deepEqual(parseClipboard(encodeClipboard([['a"b','2'],['','-']])),[['a"b','2'],['','-']]);
assert.throws(()=>parseClipboard('1\\t2\\n3'),/прямоугольную/);
assert.deepEqual(clipboardTargets([['7']],{x:1,y:0,width:2,height:2},[4,4]).map(x=>x.value),['7','7','7','7']);
assert.deepEqual(clipboardTargets([['1','2'],['3','4']],{x:0,y:0,width:1,height:1},[4,4]).map(x=>x.value),['1','2','3','4']);
assert.throws(()=>clipboardTargets([['1','2']],{x:3,y:0,width:1,height:1},[4]),/границы/);
assert.deepEqual(periodBounds('year'),[0,44]);
assert.deepEqual(periodBounds('autumn'),[0,17]);
assert.deepEqual(periodBounds('spring'),[18,44]);
assert.equal(periodWeeks('autumn').length,18);
assert.equal(periodWeeks('spring').length,27);
assert.equal(periodWeeks('spring')[0],18);
assert.equal(periodWeeks('spring').at(-1),44);
assert.deepEqual(periodSemesters('spring'),[1]);
assert.deepEqual(periodOverlap(0,44,'spring'),[18,44]);
assert.equal(periodOverlap(0,17,'spring'),null);
assert.equal(FIXED_WEEK_LABELS.length,52);
assert.equal(N,45);
assert.equal(FIXED_WEEK_LABELS[51].date,'24–31');
assert.equal(FIXED_WEEK_LABELS[51].month,'Август');
assert.deepEqual(fixedMonthSpans(Array.from({length:52},(_,i)=>i)).map(x=>x.span),[5,4,4,5,4,4,5,4,4,5,4,4]);
assert.equal(FIXED_WEEK_LABELS[0].date,'1–7');
assert.equal(FIXED_WEEK_LABELS[17].date,'29–4');
assert.equal(FIXED_WEEK_LABELS[18].month,'Январь');
assert.equal(FIXED_WEEK_LABELS[44].date,'6–12');
assert.deepEqual(fixedMonthSpans(Array.from({length:18},(_,i)=>i)).map(x=>x.span),[5,4,4,5]);
assert.deepEqual(fixedMonthSpans(Array.from({length:27},(_,i)=>i+18)).map(x=>x.span),[4,4,5,4,4,5,1]);
const p={groups:[{header:0,name:'A',rows:[1,2],totals:[3]},{header:4,name:'B',rows:[5,6],totals:[]}],lines:[
  {text:''},mockRow('Иванов И.И.','43',[ [0,2],[18,1] ]),
  mockRow('Петров П.П.','43',[ [0,3] ]),
  mockRow('Иванов И.И.','43',[ [0,99] ]),
  {text:''},mockRow('иванов И.И.','44',[ [0,4],[44,2] ]),
  mockRow('Иванов И.И.-2','430',[ [0,9] ])
]};
const before=JSON.stringify(p);
for(const g of p.groups)g.warnings=new Set();
p.groups[0].warnings.add(0);p.unknown=[4];
const issues=collectPlanIssues(p,(i,w)=>i===1&&w===0?{allowed:false,label:'Каникулы'}:null);
assert.equal(issues.filter(x=>x.kind==='graph').length,1);
assert.equal(issues.find(x=>x.kind==='graph').i,1);
assert.equal(issues.find(x=>x.kind==='balance').i,3);
assert.equal(issues.find(x=>x.kind==='balance').week,1);
assert.match(issues.find(x=>x.kind==='balance').description,/5 пар/);
assert.equal(issues.filter(x=>x.kind==='hours').length,4);
assert.equal(issues.find(x=>x.kind==='source').i,4);
assert.equal(issues[0].severity,'error');
delete p.unknown;
for(const g of p.groups)delete g.warnings;
for(const g of p.groups)g.warnings=new Set();
const owner=i=>p.groups.find(g=>g.rows.includes(i)||g.totals.includes(i));
const getLine=i=>p.lines[i].text;
const cells=[{i:1,k:'0',v:'7'},{i:5,k:'18',v:'3'}];
const batch=stageGridEdits(cells,c=>c.v,false,getLine,owner,()=>true);
assert.equal(batch.changed,2);assert.equal(week(batch.changes.get(1),0),'7');
assert.equal(week(batch.changes.get(5),18),'3');assert.equal(week(getLine(1),0),'2');
assert.equal(batch.groups.get(owner(5)).has(18),true);
assert.throws(()=>stageGridEdits(cells,c=>c.v,false,getLine,owner,c=>c.i!==5),/запрещено/);
assert.equal(week(getLine(1),0),'2');
assert.equal(owner(1).warnings.size,0);
const cleared=stageGridEdits([{i:1,k:'0'}],'',true,getLine,owner,()=>false);
assert.equal(week(cleared.changes.get(1),0),'-');
for(const g of p.groups)delete g.warnings;
assert.deepEqual(entityRows(p,'teacher','иванов и.и.'),[1,5]);
assert.deepEqual(entityRows(p,'room','43'),[1,2]);
assert.equal(entityRows(p,'teacher').length,4);
assert.equal(entityRows(p,'room').length,4);
assert.equal(entityEntries(p,'teacher').length,3);
assert.equal(entityEntries(p,'teacher').find(x=>x.id==='иванов и.и.').count,2);
assert.equal(entityEntries(p,'room').find(x=>x.id==='43').count,2);
assert.equal(entityRows(p,'teacher','missing').length,0);
assert.deepEqual(entityRows(p,'group'),[1,2,5,6]);
const t=workloadPreviewData(p,'teacher',' Иванов И.И. ');
assert.equal(t.groupCount,2);assert.equal(t.rows.length,2);
assert.equal(t.weeks[0],6);assert.equal(t.weeks[18],1);assert.equal(t.weeks[44],2);
assert.equal(t.pairs,9);assert.equal(t.autumn,6);assert.equal(t.spring,3);assert.equal(t.planned,40);
const r=workloadPreviewData(p,'room','43');
assert.equal(r.rows.length,2);assert.equal(r.groupCount,1);assert.equal(r.pairs,6);
assert.equal(workloadPreviewData(p,'teacher','').valueOf?.(),null);
`.replace("assert.equal(workloadPreviewData(p,'teacher','').valueOf?.(),null);","assert.equal(workloadPreviewData(p,'teacher',''),null);assert.equal(workloadPreviewData(p,'room','missing').rows.length,0);assert.equal(JSON.stringify(p),before);"),{assert});
console.log('Workload preview tests passed');

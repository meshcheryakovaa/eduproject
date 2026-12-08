const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const pure=script.slice(0,script.indexOf('let weeks='))+
  script.slice(script.indexOf('function indexWeek('),script.indexOf('function dateFor('));
const run=new Function('assert',pure+String.raw`
let prefs={...defaults};
const lesson=(slot,subgroup,teacher,room,start='08:30',end='10:00')=>({subject:'Предмет',time:slot,subgroup,teachers:[{teacher_name:teacher}],auditories:[{auditory_name:room}],time_start:start,time_end:end});
const sample=[{timetable:[{week_number:1,date_start:'2-09-2024',date_end:'7-09-2024',groups:[{group_name:'g1',course:1,days:[{weekday:1},{weekday:2,lessons:[lesson(1,1,'t1','r1'),lesson(1,2,'t2','r2','08:40','10:00')]}]},{group_name:'g2',days:[{weekday:2,lessons:[lesson(1,0,'t1','r1')]}]}]}]}];
const weeks=normalize(sample),meta=collect(weeks);
assert.equal(weeks.length,1);assert.equal(meta.total,3);
assert.deepEqual(meta.names,{groups:['g1','g2'],teachers:['t1','t2'],rooms:['r1','r2']});
const idx=indexWeek(weeks[0]);
const rows=rowPlan(idx,['g1','g2'],[1,2]);
assert.equal(rows.length,12);assert.equal(rows[6].cells[0].length,2);assert.equal(rows[6].multiple,true);
prefs.hideEmpty=true;assert.equal(rowPlan(idx,['g1','g2'],[1,2]).length,1);
assert.deepEqual(cleanAliases({groups:{g1:'Группа 1',g2:'g2',g3:''}}).groups,{g1:'Группа 1'});
assert.equal(cleanPrefs({paper:'invalid',groupsPer:99}).paper,'A4');
assert.equal(cleanPrefs({groupsPer:99}).groupsPer,12);
assert.equal(defaults.layout,'compact');assert.equal(defaults.orientation,'portrait');assert.equal(defaults.groupsPer,9);assert.equal(defaults.daysPer,6);assert.equal(defaults.font,3.1);assert.equal(cleanPrefs({font:1}).font,3);assert.equal(cleanPrefs({paper:'A3'}).layout,'standard');assert.equal(cleanPrefs({layout:'compact',font:3.1}).font,3.1);
assert.throws(()=>normalize({timetable:[]}));
`);
run(assert);
console.log('EduPrint: syntax, imports, dictionaries, parallel lessons and row plan OK');

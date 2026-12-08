const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const pure=script.slice(0,script.indexOf('let weeks='))+
  script.slice(script.indexOf('function indexWeek('),script.indexOf('function dateFor('));
const run=new Function('assert','Buffer',pure+String.raw`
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
assert.equal(previousFriday('13-01-2025'),'10 января 2025 год');
assert.equal(previousFriday('14-01-2025'),'10 января 2025 год');
assert.equal(previousFriday('2026-01-01'),'26 декабря 2025 год');
assert.equal(previousFriday('04.01.2027'),'1 января 2027 год');
assert.equal(previousFriday('31.02.2026'),'');
assert.equal(approvalForWeek(defaultApproval,'13-01-2025').endsWith('10 января 2025 год'),true);
assert.equal(approvalForWeek('Дата: {date}','13-01-2025'),'Дата: 10 января 2025 год');
assert.equal(cleanPrefs({approvalHeight:65}).approvalHeight,65);
assert.equal(cleanPrefs({approvalHeight:999}).approvalHeight,300);
assert.equal(cleanPrefs({groupOrder:'optimized'}).groupOrder,'optimized');
const makeGroup=(name,slot)=>({name,days:[{day:1,lessons:Array.from({length:3},(_,i)=>({slot:slot+i,subject:'Очень длинная дисциплина '.repeat(24),subgroup:0,teachers:[],rooms:[]}))}]});
const optWeeks=[{groups:[makeGroup('a',1),makeGroup('b',4),makeGroup('c',1),makeGroup('d',4)]}];
const optNames=['a','b','c','d'],original=JSON.stringify(optWeeks);
const opt=optimizeGroupOrder(optNames,optWeeks,{...defaults,groupsPer:2,hideEmpty:true});
assert.deepEqual(opt.order,['a','c','b','d']);
assert.equal(new Set(opt.order).size,optNames.length);
assert.equal(opt.after<opt.before,true);
assert.equal(JSON.stringify(optWeeks),original);
assert.deepEqual(optimizeGroupOrder(optNames,optWeeks,{...defaults,groupsPer:4}).order,optNames);
assert.deepEqual(optimizeGroupOrder(optNames,[],{...defaults,groupsPer:2}).order,optNames);
const expectedText={group:'этэ126',subject:'ОП.03 Электротехника и электроника',teacher:'Михайличенко С.В.'};
const json=JSON.stringify(expectedText);
const cases=[
 ['utf-8',Buffer.from(json,'utf8')],
 ['utf-8',Buffer.concat([Buffer.from([239,187,191]),Buffer.from(json,'utf8')])],
 ['utf-16le',Buffer.from(json,'utf16le')],
 ['utf-16le',Buffer.concat([Buffer.from([255,254]),Buffer.from(json,'utf16le')])],
 ['utf-16be',Buffer.from(json,'utf16le').swap16()],
 ['utf-16be',Buffer.concat([Buffer.from([254,255]),Buffer.from(json,'utf16le').swap16()])],
 ['windows-1251',Buffer.from('7b2267726f7570223a22fdf2fd313236222c227375626a656374223a22cecf2e303320ddebe5eaf2f0eef2e5f5ede8eae020e820fdebe5eaf2f0eeede8eae0222c2274656163686572223a22cce8f5e0e9ebe8f7e5edeaee20d12ec22e227d','hex')],
 ['ibm866',Buffer.from('7b2267726f7570223a22ede2ed313236222c227375626a656374223a228e8f2e3033209daba5aae2e0aee2a5e5ada8aaa020a820edaba5aae2e0aeada8aaa0222c2274656163686572223a228ca8e5a0a9aba8e7a5adaaae20912e822e227d','hex')],
 ['koi8-r',Buffer.from('7b2267726f7570223a22dcd4dc313236222c227375626a656374223a22eff02e303320fcccc5cbd4d2cfd4c5c8cec9cbc120c920dcccc5cbd4d2cfcec9cbc1222c2274656163686572223a22edc9c8c1caccc9dec5cecbcf20f32ef72e227d','hex')]
];
for(const [encoding,bytes] of cases){
 const found=decodeJsonBytes(bytes);
 assert.equal(found.encoding,encoding);assert.deepEqual(found.raw,expectedText);
 assert.deepEqual(decodeJsonBytes(bytes,encoding).raw,expectedText);
}
assert.throws(()=>decodeJsonBytes(cases[6][1],'utf-8'));
assert.throws(()=>decodeJsonBytes(Buffer.from('{broken')));
assert.throws(()=>decodeJsonBytes(Buffer.from([239,187,191,255])));
`);
run(assert,Buffer);
console.log('EduPrint: syntax, imports, dictionaries, parallel lessons and row plan OK');

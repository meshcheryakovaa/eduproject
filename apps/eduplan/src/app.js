
'use strict';
// Pure format functions. Every line and its terminator is kept separately.
const N=45, AUTUMN=18, LEGACY_N=30, START=37, END=172;
const fields={disc:[1,31,'left'],hours:[32,36,'right'],flag:[36,37,'left'],method:[127,133,'method'],teacher:[133,150,'left'],feature:[150,158,'left'],room:[158,175,'left']};
/* Native structured rows are serialized as single lines for the existing
   history and IndexedDB engine. They are never exported as fixed-width TXT. */
const JSON_ROW='@EDUPLAN_ROW ',JSON_ROOT='@EDUPLAN_ROOT ',JSON_GROUP='@EDUPLAN_GROUP ';
const jsonRowCache=new Map();
const isJsonRow=l=>typeof l==='string'&&l.startsWith(JSON_ROW);
function jsonRow(l){
  if(!jsonRowCache.has(l)){
    if(jsonRowCache.size>=4096)jsonRowCache.delete(jsonRowCache.keys().next().value);
    jsonRowCache.set(l,JSON.parse(l.slice(JSON_ROW.length)));
  }
  return jsonRowCache.get(l);
}
const encodeJsonRow=r=>JSON_ROW+JSON.stringify(r);
const jsonFieldNames={disc:'discipline',hours:'hours',flag:'flag',method:'type',teacher:'teacher',feature:'feature',room:'room'};
function gridFieldLimit(l,k){
  if(/^\d+$/.test(k))return 2;
  if(k.startsWith('semester'))return 4;
  if(k==='flag')return 1;
  return isJsonRow(l)?4096:fields[k][1]-fields[k][0]-(k==='disc'||k==='method'?1:0);
}
function nativeField(l,k,v){
  const r={...jsonRow(l)},name=jsonFieldNames[k];
  r[name]=k==='hours'?Number(v):v;
  if(k==='teacher'){
    // Explicit editing replaces the combined assignment; source assignments remain provenance.
    const teachers=v?v.split(/\s+\/\s+/).filter(Boolean):[];
    r.teachers=teachers;r.autumn_teacher=r.autumn_hours?v:'';r.spring_teacher=r.spring_hours?v:'';
    r.autumn_teachers=r.autumn_hours?teachers:[];r.spring_teachers=r.spring_hours?teachers:[];
  }
  if(k==='disc'){
    r.name=r.index&&v.startsWith(r.index+' ')?v.slice(r.index.length+1):v;
    if(r.index&&!v.startsWith(r.index+' '))r.index='';
  }
  return encodeJsonRow(r);
}
function structuredPlanToText(d){
  if(!d||d.format!=='eduplan-structured-plan'||d.version!==1||d.week_count!==45||!Array.isArray(d.groups)||!d.groups.length)throw Error('Ожидается eduplan-structured-plan версии 1, 45 недель.');
  const integer=(v,label,max=9999)=>{if(!Number.isInteger(v)||v<0||v>max)throw Error(label+': ожидается целое число от 0 до '+max);return v;};
  const str=(v,label)=>{if(v==null)return '';if(typeof v!=='string'||/[\r\n\t]/.test(v)||v.length>4096)throw Error(label+': недопустимое текстовое поле.');return v;};
  const {groups,...root}=d;
  const lines=[JSON_ROOT+JSON.stringify(root)],names=new Set();
  for(const g of groups){
    if(!g||!Array.isArray(g.rows))throw Error('Некорректная группа JSON.');
    const name=str(g.name,'Название группы');
    if(!name.trim()||names.has(name.trim())||name.length>50)throw Error('Пустое, повторяющееся или слишком длинное название группы: '+name);
    names.add(name.trim());
    const students=integer(g.students,name+' · студенты');
    lines.push('Группа: '+name.trim()+' Студентов: '+students);
    const {rows,...meta}=g;lines.push(JSON_GROUP+JSON.stringify(meta));
    for(let n=0;n<rows.length;n++){
      const r=rows[n],where=name+' · строка '+(n+1);
      if(!r||typeof r!=='object'||Array.isArray(r))throw Error(where+': некорректная строка.');
      const discipline=str(r.discipline,where+' · дисциплина');
      if(!discipline.trim()||/^ИТОГО:/i.test(discipline))throw Error(where+': некорректное название дисциплины.');
      const hours=integer(r.hours,where+' · часы'),autumn=integer(r.autumn_hours,where+' · осень'),spring=integer(r.spring_hours,where+' · весна');
      if(hours!==autumn+spring)throw Error(where+': годовой объём не равен сумме семестров.');
      if(!Array.isArray(r.weeks)||r.weeks.length!==N)throw Error(where+': требуется 45 недель.');
      const weeks=r.weeks.map((v,w)=>v==null||v==='-'||v===0?null:integer(v,where+' · неделя '+(w+1),99));
      for(const k of ['teacher','type','feature','room','flag'])str(r[k],where+' · '+k);
      if(r.flag!=null&&!/^[ >]?$/.test(r.flag))throw Error(where+': недопустимый признак.');
      // Preserve source assignments, names, subgroup details, and all other original fields.
      lines.push(encodeJsonRow({...r,discipline,weeks,hours,autumn_hours:autumn,spring_hours:spring}));
    }
  }
  if(!groups.some(g=>g.rows.length))throw Error('В JSON нет дисциплин.');
  return lines.join('\n')+'\n';
}
function isStructuredPlan(plan){return !!plan?.lines[0]?.text.startsWith(JSON_ROOT);}
function structuredExport(plan){
  const root=JSON.parse(plan.lines[0].text.slice(JSON_ROOT.length));
  const groups=plan.groups.map(g=>{
    const metaLine=plan.lines[g.header+1]?.text||'';
    const meta=metaLine.startsWith(JSON_GROUP)?JSON.parse(metaLine.slice(JSON_GROUP.length)):{};
    const rows=g.rows.map(i=>({...jsonRow(plan.lines[i].text)}));
    const a=rows.reduce((n,r)=>n+r.autumn_hours,0),b=rows.reduce((n,r)=>n+r.spring_hours,0);
    // Source student-hour aggregates and subgroup counts are historical, not re-inferred.
    const {student_hours,student_hours_by_subgroup,autumn_student_hours,autumn_student_hours_by_subgroup,spring_student_hours,spring_student_hours_by_subgroup,...rest}=meta;
    const sourceTotals=meta.source_group_totals??{student_hours,student_hours_by_subgroup,autumn_student_hours,autumn_student_hours_by_subgroup,spring_student_hours,spring_student_hours_by_subgroup};
    return {...rest,name:g.name,students:Number(g.students),rows,autumn_teacher_hours:a,spring_teacher_hours:b,teacher_hours:a+b,source_group_totals:sourceTotals};
  });
  const rows=groups.flatMap(g=>g.rows),a=rows.reduce((n,r)=>n+r.autumn_hours,0),b=rows.reduce((n,r)=>n+r.spring_hours,0);
  return {...root,source_summary:root.source_summary??root.summary,summary:{groups:groups.length,rows:rows.length,students:groups.reduce((n,g)=>n+g.students,0),teacher_hours:a+b,autumn_teacher_hours:a,spring_teacher_hours:b},groups};
}

function splitLines(text){const parts=text.split(/(\r\n|\n|\r)/);const lines=[];for(let i=0;i<parts.length;i+=2)lines.push({text:parts[i],eol:parts[i+1]||''});return lines;}
function rowWeeks(l){if(isJsonRow(l))return N;return l.length===176?LEGACY_N:[221,229].includes(l.length)?N:0;}
function isRow(l){if(isJsonRow(l)){try{const r=jsonRow(l);return !!r&&typeof r.discipline==='string'&&Array.isArray(r.weeks)&&r.weeks.length===N;}catch{return false;}}const n=rowWeeks(l);return !!n&&l[0]==='¦'&&l[31]==='='&&l.endsWith('¦')&&/^\s*\d+\s*$/.test(l.slice(32,36))&&Array.from({length:n},(_,i)=>/^(-|\d{1,3})$/.test(week(l,i))).every(Boolean)&&(l.length!==229||(/^(?: {4}| *\d{1,4})$/.test(l.slice(220,224))&&/^(?: {4}| *\d{1,4})$/.test(l.slice(224,228))));}
function week(l,i){if(i>=rowWeeks(l)||i<0)return '-';if(isJsonRow(l))return String(jsonRow(l).weeks[i]??'-');return l.slice(START+3*i,START+3*i+3).trim();}
function expandRow(l,semester=false){if(isJsonRow(l))return l;if(rowWeeks(l)===LEGACY_N)l=l.slice(0,127)+'  -'.repeat(N-LEGACY_N)+l.slice(127);if(semester&&l.length===221)l=l.slice(0,-1)+' '.repeat(8)+'¦';return l;}
function semesterValues(l){if(isJsonRow(l)){const r=jsonRow(l);return [r.autumn_hours,r.spring_hours];}if(l.length===229){const x=l.slice(220,224).trim(),y=l.slice(224,228).trim();if(x!==''&&y!=='')return [Number(x),Number(y)];}const totals=[0,0];for(let w=0;w<N;w++)totals[w<AUTUMN?0:1]+=2*(Number(week(l,w))||0);return totals[0]+totals[1]===Number(field(l,'hours'))?totals:[null,null];}
function setSemester(l,s,v){const values=semesterValues(l);if(values[0]===null||values[1]===null){values[s]=v;values[1-s]=Math.max(0,Number(field(l,'hours'))-v);}else values[s]=v;const total=values[0]+values[1];if(total>9999)throw Error('Суммарный объём не должен превышать 9999 часов.');if(isJsonRow(l))return encodeJsonRow({...jsonRow(l),hours:total,autumn_hours:values[0],spring_hours:values[1]});l=expandRow(l,true);l=setField(l,'hours',String(total));return l.slice(0,220)+values.map(n=>String(n).padStart(4,' ')).join('')+'¦';}
function exportText(lines){const long=lines.some(x=>isRow(x.text)&&rowWeeks(x.text)===N),split=lines.some(x=>isRow(x.text)&&x.text.length===229);if(!long)return serialize(lines);return lines.map(({text:l,eol})=>{if(isRow(l))l=expandRow(l,split);else if(/^¦=+¦$/.test(l)){const len=split?229:221;if(l.length===176||l.length===221||l.length===229)l='¦'+'='.repeat(len-2)+'¦';}else if(/^=+ Дисциплина /i.test(l)&&l.includes(' Как?')){if(!l.includes('-31-32-33-34-35'))l=l.replace(/-29-30(?= Как\?)/,'-29-30'+Array.from({length:N-LEGACY_N},(_,i)=>'-'+(i+31)).join(''));if(split&&!l.endsWith(' Осн Вес'))l+=' Осн Вес';}return l+eol;}).join('');}
function setWeek(l,i,v){if(isJsonRow(l)){const r=jsonRow(l),weeks=[...r.weeks];weeks[i]=v==='-'?null:Number(v);return encodeJsonRow({...r,weeks});}if(i>=rowWeeks(l)){if(v==='-')return l;l=expandRow(l);}const p=START+3*i;return l.slice(0,p)+String(v).padStart(3,' ')+l.slice(p+3);}
function fieldBounds(l,k){const [a,b,align]=fields[k],shift=a>=127&&rowWeeks(l)===N?45:0;return [a+shift,b+shift,align];}
function field(l,k){if(isJsonRow(l))return String(jsonRow(l)[jsonFieldNames[k]]??'').trim();const [a,b]=fieldBounds(l,k);return l.slice(a,b).trim();}
function setField(l,k,v){if(isJsonRow(l))return nativeField(l,k,v);const [a,b,align]=fieldBounds(l,k);const width=b-a;let out=align==='right'?v.padStart(width,' '):align==='method'&&v?v.padStart(v.length+1,' ').padEnd(width,' '):v.padEnd(width,' ');return l.slice(0,a)+out+l.slice(b);}
function parse(text){const lines=splitLines(text),groups=[],unknown=[];let g=null;lines.forEach((item,i)=>{const l=item.text,m=l.match(/^(\s*Группа:\s*)(.*?)(\s+Студентов:\s*)(\d+)(\s*)$/u);if(m){g={header:i,name:m[2].trim(),students:m[4],rows:[],totals:[],warnings:new Set()};groups.push(g);return;}if(isRow(l)&&g){if(/^ИТОГО:/i.test(field(l,'disc')))g.totals.push(i);else g.rows.push(i);}else if(l.startsWith('¦')&&!l.startsWith('¦='))unknown.push(i);});return {lines,groups,unknown};}
function serialize(lines){return lines.map(x=>x.text+x.eol).join('');}
function clearWeeks(l,a,b){for(let i=a;i<=b;i++)if(/^\d+$/.test(week(l,i)))l=setWeek(l,i,'-');return l;}
function detect(bytes){const bom=bytes.length>=3&&bytes[0]===239&&bytes[1]===187&&bytes[2]===191;try{return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes),encoding:'utf-8',bom};}catch{}for(const enc of ['windows-1251','ibm866']){try{const text=new TextDecoder(enc).decode(bytes);if(text.includes('Группа:'))return {text,encoding:enc,bom:false};}catch{}}throw Error('Не удалось определить кодировку файла. Поддерживаются UTF-8, Windows-1251 и CP866.');}
function encodeText(s,enc,bom){if(enc==='utf-8'){return new TextEncoder().encode((bom?'\uFEFF':'')+s);}const d=new TextDecoder(enc),map=new Map();for(let i=0;i<256;i++){const c=d.decode(Uint8Array.of(i));if(c!=='\uFFFD')map.set(c,i);}const bytes=[];for(const c of s){if(!map.has(c))throw Error('Символ «'+c+'» отсутствует в исходной кодировке.');bytes.push(map.get(c));}return Uint8Array.from(bytes);}

const GRID_KEYS=['disc','semester0','semester1','flag',...Array.from({length:N},(_,w)=>String(w)),'method','teacher','feature','room'];
function gridValue(l,k){
  if(/^\d+$/.test(k))return week(l,Number(k));
  if(k==='semester0'||k==='semester1')return String(semesterValues(l)[Number(k.slice(-1))]??'');
  return field(l,k);
}
function gridChange(l,k,value,clear=false,allowed=true,total=false){
  if(!GRID_KEYS.includes(k))throw Error('Неизвестная ячейка.');
  let v=String(value).trim();
  if(/^\d+$/.test(k)){
    if(clear||!v||v==='0')v='-';
    if(!/^(?:-|\d{1,2})$/.test(v))throw Error('Недельная нагрузка: от 0 до 99 пар.');
    if(v!=='-')v=String(Number(v));
    if(v==='0')v='-';
    if(v!=='-'&&!allowed&&v!==gridValue(l,k))throw Error('Заполнение запрещено календарным графиком EduGraph.');
    return v===gridValue(l,k)?l:setWeek(l,Number(k),v);
  }
  if(k==='semester0'||k==='semester1'){
    if(clear&&gridValue(l,k)==='')return l;
    if(clear)v='0';
    if(!/^\d{1,4}$/.test(v))throw Error('Семестровый объём: от 0 до 9999 часов.');
    return String(Number(v))===gridValue(l,k)?l:setSemester(l,Number(k.slice(-1)),Number(v));
  }
  if(clear)v='';
  if(k==='disc'&&total&&!/^ИТОГО:/i.test(v))throw Error('Название итоговой строки должно начинаться с ИТОГО:.');
  const width=gridFieldLimit(l,k);
  if(k==='flag'?!/^[ >]?$/.test(v):v.length>width||/[\r\n\t¦]/.test(v))throw Error('Недопустимое значение или превышена ширина поля.');
  if(v===gridValue(l,k))return l;
  return k==='disc'&&!isJsonRow(l)?l.slice(0,1)+' '+v.padEnd(29,' ')+l.slice(31):setField(l,k,v);
}
function diffGridKeys(before,after){if(before===after)return [];if(!isRow(before)||!isRow(after))return ['header'];return GRID_KEYS.filter(k=>gridValue(before,k)!==gridValue(after,k));}


/** Read-only workload lookup over the whole imported plan, independent of view/filter. */
function workloadKey(value){return String(value??'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');}
function workloadPreviewData(plan,key,value){
  if(!['teacher','room'].includes(key))return null;
  const target=workloadKey(value);if(!target)return null;
  const rows=[],groupHeaders=new Set(),weeks=Array(N).fill(0);
  let planned=0,pairs=0;
  for(const g of plan.groups)for(const i of g.rows){
    const l=plan.lines[i].text;
    if(workloadKey(field(l,key))!==target)continue;
    const counts=Array.from({length:N},(_,w)=>Number(week(l,w))||0);
    const total=counts.reduce((a,b)=>a+b,0),hours=Number(field(l,'hours'))||0;
    rows.push({i,group:g.name,disc:field(l,'disc'),teacher:field(l,'teacher'),room:field(l,'room'),feature:field(l,'feature'),method:field(l,'method'),hours,counts,total,autumn:counts.slice(0,AUTUMN).reduce((a,b)=>a+b,0),spring:counts.slice(AUTUMN).reduce((a,b)=>a+b,0)});
    groupHeaders.add(g.header);planned+=hours;pairs+=total;counts.forEach((v,w)=>weeks[w]+=v);
  }
  return {rows,groupCount:groupHeaders.size,weeks,planned,pairs,autumn:weeks.slice(0,AUTUMN).reduce((a,b)=>a+b,0),spring:weeks.slice(AUTUMN).reduce((a,b)=>a+b,0)};
}


/* Permanent display calendar. These labels are not tied to the current year or EduGraph. */
const FIXED_WEEK_MONTHS=[
  ['Сентябрь',['1–7','8–14','15–21','22–28','29–5']],
  ['Октябрь',['6–12','13–19','20–26','27–2']],
  ['Ноябрь',['3–9','10–16','17–23','24–30']],
  ['Декабрь',['1–7','8–14','15–21','22–28','29–4']],
  ['Январь',['5–11','12–18','19–25','26–1']],
  ['Февраль',['2–8','9–15','16–22','23–1']],
  ['Март',['2–8','9–15','16–22','23–29','30–5']],
  ['Апрель',['6–12','13–19','20–26','27–3']],
  ['Май',['4–10','11–17','18–24','25–31']],
  ['Июнь',['1–7','8–14','15–21','22–28','29–5']],
  ['Июль',['6–12','13–19','20–26','27–2']],
  ['Август',['3–9','10–16','17–23','24–31']]
];
const FIXED_WEEK_LABELS=FIXED_WEEK_MONTHS.flatMap(([month,dates])=>dates.map(date=>({month,date})));
function fixedMonthSpans(shown){
  const spans=[];
  for(const w of shown){
    const month=FIXED_WEEK_LABELS[w].month,last=spans[spans.length-1];
    if(last&&last.month===month)last.span++;
    else spans.push({month,span:1});
  }
  return spans;
}

/* Display-only semester selection; all 45 weeks remain in the data model. */
function periodBounds(period){return period==='autumn'?[0,AUTUMN-1]:period==='spring'?[AUTUMN,N-1]:[0,N-1];}
function periodWeeks(period){const [a,b]=periodBounds(period);return Array.from({length:b-a+1},(_,i)=>a+i);}
function periodSemesters(period){return period==='autumn'?[0]:period==='spring'?[1]:[0,1];}
function periodPlanHours(l,period){return period==='year'?Number(field(l,'hours')):semesterValues(l)[period==='spring'?1:0];}
function sumPlanHours(lines,period){
  let total=0;
  for(const l of lines){
    const value=periodPlanHours(l,period);
    if(value===null||!Number.isFinite(value))return null;
    total+=value;
  }
  return total;
}
function periodHourTotals(lines,period){
  const [a,b]=periodBounds(period),planned=sumPlanHours(lines,period);
  let pairs=0;for(const l of lines)for(let w=a;w<=b;w++)pairs+=Number(week(l,w))||0;
  const allocated=pairs*2;
  return {planned,pairs,allocated,remaining:planned===null?null:planned-allocated};
}
function periodOverlap(a,b,period){const [lo,hi]=periodBounds(period),start=Math.max(a,lo),end=Math.min(b,hi);return start<=end?[start,end]:null;}

/* Sidebar views share the same rows; never duplicate or modify plan data. */
function entityRows(plan,mode,value=null){
  const rows=plan.groups.flatMap(g=>g.rows);
  if(!['teacher','room'].includes(mode))return rows;
  if(value!==null)return rows.filter(i=>workloadKey(field(plan.lines[i].text,mode))===value);
  return rows.sort((a,b)=>field(plan.lines[a].text,mode).localeCompare(field(plan.lines[b].text,mode),'ru',{numeric:true,sensitivity:'base'}));
}
function entityEntries(plan,mode){
  const entries=new Map();
  for(const g of plan.groups)for(const i of g.rows){
    const value=field(plan.lines[i].text,mode),key=workloadKey(value);
    if(!entries.has(key))entries.set(key,{id:key,label:value||'Не назначено',count:0});
    entries.get(key).count++;
  }
  return [...entries.values()].sort((a,b)=>!a.id?1:!b.id?-1:a.label.localeCompare(b.label,'ru',{numeric:true,sensitivity:'base'}));
}

/* Clipboard uses standard tab-separated spreadsheet data. */
function parseClipboard(text){
  text=String(text).replace(/\r\n?/g,'\n');
  const rows=[];let row=[],value='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'&&text[i+1]==='"'){value+='"';i++;}
      else if(c==='"'){quoted=false;closed=true;}
      else value+=c;
      continue;
    }
    if(!value&&!closed&&c==='"'){quoted=true;continue;}
    if(c==='\t'||c==='\n'){
      row.push(value);value='';closed=false;
      if(c==='\n'){rows.push(row);row=[];}
    }else{
      if(closed)throw Error('Некорректный формат буфера обмена.');
      value+=c;
    }
  }
  if(quoted)throw Error('Незакрытые кавычки в буфере обмена.');
  if(row.length||value!==''||closed||!rows.length||!text.endsWith('\n')){row.push(value);rows.push(row);}
  if(rows.some(r=>r.length!==rows[0].length))throw Error('Буфер обмена должен содержать прямоугольную таблицу.');
  return rows;
}
function encodeClipboard(rows){
  return rows.map(row=>row.map(v=>{v=String(v??'');return /["\t\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;}).join('\t')).join('\r\n');
}
function clipboardTargets(matrix,selection,rowWidths){
  if(!selection||!matrix.length||!matrix[0].length)throw Error('Выберите ячейку для вставки.');
  const {x,y,width,height}=selection,h=matrix.length,w=matrix[0].length;
  // A single cell fills a selection; an exact multiple tiles the selection.
  const repeat=width%w===0&&height%h===0;
  const targetW=repeat?width:w,targetH=repeat?height:h;
  if(y+targetH>rowWidths.length||rowWidths.slice(y,y+targetH).some(n=>x+targetW>n))throw Error('Вставка выходит за границы видимой таблицы. Измените выделение или размер страницы.');
  const out=[];
  for(let dy=0;dy<targetH;dy++)for(let dx=0;dx<targetW;dx++)out.push({x:x+dx,y:y+dy,value:matrix[dy%h][dx%w]});
  return out;
}

/* Validate all edits before committing one undoable transaction. */
function stageGridEdits(cells,value,clear,getLine,getGroup,isAllowed){
  const changes=new Map(),groups=new Map();let skipped=0,changed=0;
  for(const cell of cells){
    const g=getGroup(cell.i),total=g.totals.includes(cell.i),old=changes.get(cell.i)??getLine(cell.i);
    if(clear&&cell.k==='disc'&&total){skipped++;continue;}
    const cellValue=typeof value==='function'?value(cell):value;
    const cellClear=clear||typeof value==='function'&&cellValue===''&&cell.k.startsWith('semester');
    const next=gridChange(old,cell.k,cellValue,cellClear,isAllowed(cell),total);
    if(next===old)continue;
    changes.set(cell.i,next);changed++;
    if(/^\d+$/.test(cell.k)&&(!isJsonRow(old)||g.totals.length)){const w=Number(cell.k),set=groups.get(g)||new Set(g.warnings);if(total)set.delete(w);else set.add(w);groups.set(g,set);}
  }
  return {changes,groups,skipped,changed};
}

/* Diagnostics report facts without guessing the accounting rules for streams/subgroups. */
function collectPlanIssues(plan,graphLookup=()=>null){
  const out=[],lines=plan.lines;
  const text=i=>lines[i].text;
  for(const g of plan.groups){
    const balance=g.totals.find(i=>/баланс/i.test(field(text(i),'disc')))??g.totals[0];
    for(const w of [...g.warnings].filter(w=>Number.isInteger(w)&&w>=0&&w<N).sort((a,b)=>a-b)){
      const i=balance??g.rows[0]??null;
      const raw=g.rows.reduce((n,id)=>n+(Number(week(text(id),w))||0),0);
      const totals=g.totals.map(id=>field(text(id),'disc')+': '+week(text(id),w)).join('; ');
      out.push({kind:'balance',severity:'warning',group:g.name,header:g.header,i,k:String(w),week:w+1,
        title:'Требуется проверка исходных итогов',
        description:'Неделя '+(w+1)+'. После редактирования дисциплин итог отмечен для проверки. '+(totals?'Исходные итоги: '+totals+'. ':'Итоговая строка не найдена. ')+'Сумма строк дисциплин: '+raw+' пар. Подгруппы и потоки могут учитываться иначе; автоматический пересчёт не применяется.'});
    }
    for(const i of [...g.rows,...g.totals]){
      const l=text(i),disc=field(l,'disc'),isTotal=g.totals.includes(i);
      if(!isTotal){
        const volumes=semesterValues(l),actual=[0,0];
        for(let w=0;w<N;w++)actual[w<AUTUMN?0:1]+=2*(Number(week(l,w))||0);
        const annual=Number(field(l,'hours'));
        if(volumes.some(v=>v===null)){
          if(annual!==actual[0]+actual[1])out.push({kind:'hours',severity:'warning',group:g.name,header:g.header,i,k:'semester0',period:'year',disc,
            title:'Годовой объём не совпадает с распределением',
            description:'План: '+annual+' ч. Распределено: '+(actual[0]+actual[1])+' ч (осень '+actual[0]+', весна '+actual[1]+'). Семестровая разбивка не задана.'});
        }else for(const s of [0,1]){
          if(volumes[s]!==actual[s])out.push({kind:'hours',severity:'warning',group:g.name,header:g.header,i,k:'semester'+s,period:s===0?'autumn':'spring',disc,
            title:'Расхождение семестрового объёма',
            description:(s===0?'Осень':'Весна')+': план '+volumes[s]+' ч, распределено '+actual[s]+' ч, разница '+(volumes[s]-actual[s])+' ч.'});
        }
      }
      for(let w=0;w<N;w++){
        const pairs=Number(week(l,w))||0;if(pairs<=0)continue;
        const rule=graphLookup(i,w,isTotal,g);
        if(rule?.allowed===false)out.push({kind:'graph',severity:'error',group:g.name,header:g.header,i,k:String(w),week:w+1,disc,
          title:'Нагрузка в запрещённой неделе EduGraph',
          description:'Неделя '+(w+1)+': '+pairs+' пар. '+(rule.label||'Заполнение запрещено календарным графиком.')+'. Удалите значение или исправьте привязку графика.'});
      }
    }
  }
  for(const i of plan.unknown)out.push({kind:'source',severity:'warning',i,source:true,title:'Нераспознанная строка TXT',description:'Строка '+(i+1)+' исходного файла не распознана как строка учебного плана. При экспорте сохраняется без изменения.'});
  const order={graph:0,balance:1,hours:2,source:3};
  return out.sort((a,b)=>order[a.kind]-order[b.kind]);
}


/* Map unsaved plan rows to the three sidebar lists, including reassignment. */
function collectDirtyNav(plan,baseline,changed,all=false,pending=[]){
  const result={group:new Map(),teacher:new Map(),room:new Map()};
  if(!plan)return result;
  const ids=new Set([...changed,...pending]);
  const mark=(map,key,i)=>{if(!map.has(key))map.set(key,new Set());map.get(key).add(i);};
  plan.groups.forEach((g,gi)=>{
    if(all||ids.has(g.header))mark(result.group,gi,g.header);
    for(const i of g.totals)if(all||ids.has(i))mark(result.group,gi,i);
    for(const i of g.rows){
      if(!all&&!ids.has(i))continue;
      mark(result.group,gi,i);
      const current=plan.lines[i].text,previous=baseline[i];
      for(const k of ['teacher','room']){
        mark(result[k],workloadKey(field(current,k)),i);
        if(!all&&typeof previous==='string'&&isRow(previous))mark(result[k],workloadKey(field(previous,k)),i);
      }
    }
  });
  return result;
}

// Application
const $=id=>document.getElementById(id);let state=null,current=0,selected=new Set(),history=[],original='',fileName='',enc='utf-8',bom=false,loading=false;
let previewPending=false,previewPendingLine=null,previewDiagnosticCommit=null;
let viewPeriod='year';
try{const saved=localStorage.getItem('eduproject:eduplan:view-period');if(['year','autumn','spring'].includes(saved))viewPeriod=saved;}catch{}
const visibleWeeks=()=>periodWeeks(viewPeriod);
const visibleSemesters=()=>periodSemesters(viewPeriod);
function updatePeriodControls(){
  const [a,b]=periodBounds(viewPeriod);
  for(const button of $('periodSwitch').querySelectorAll('button[data-period]')){
    button.setAttribute('aria-pressed',String(button.dataset.period===viewPeriod));
  }
  $('periodCaption').textContent='Недели '+(a+1)+'–'+(b+1);
}
function setViewPeriod(period){
  if(!['year','autumn','spring'].includes(period)||period===viewPeriod)return;
  if(state&&!commitGridTyping())return;
  viewPeriod=period;updatePeriodControls();
  const [a,b]=periodBounds(period);
  for(const [from,to] of [['sumFrom','sumTo'],['from','to']]){
    $(from).value=a+1;$(to).value=b+1;
  }
  try{localStorage.setItem('eduproject:eduplan:view-period',period);}catch{}
  gridAnchor=null;gridActive=null;gridDrag=null;
  if(state){renderTable();stats();$('tablewrap').scrollLeft=0;status('Показаны недели '+(a+1)+'–'+(b+1)+'. Остальные данные сохранены.');}
}
const active=()=>state?.groups[current];const line=i=>state.lines[i].text;
const filterFields={disc:'filterDisc',feature:'filterFeature',teacher:'filterTeacher',room:'filterRoom'};let filters={},page=0,owners=new Map();
let navMode='group',navValue=null;
const navLabels={group:{all:'Все группы',search:'Поиск группы',one:'Группа'},teacher:{all:'Все преподаватели',search:'Поиск преподавателя',one:'Преподаватель'},room:{all:'Все аудитории',search:'Поиск аудитории',one:'Аудитория'}};
const allMode=()=>current===-1;
const allRows=()=>state.groups.flatMap(g=>g.rows);
const inNavScope=i=>navMode==='group'||navValue===null||workloadKey(field(line(i),navMode))===navValue;
const matches=i=>inNavScope(i)&&Object.entries(filters).every(([k,v])=>v===undefined||field(line(i),k)===v);
const scopedRows=()=>entityRows(state,navMode,navValue);
const viewRows=()=>allMode()?scopedRows().filter(matches):active().rows;
const viewGroup=()=>allMode()?{rows:viewRows(),totals:[]}:active();
function navEntries(){
  if(!state)return [];
  return navMode==='group'?state.groups.map((g,i)=>({id:i,label:g.name,count:g.rows.length})):entityEntries(state,navMode);
}
const currentNavId=()=>navMode==='group'?(current===-1?null:current):navValue;
function navTitle(){
  const id=currentNavId();
  if(id===null)return navLabels[navMode].all;
  const entry=navEntries().find(x=>x.id===id);
  return navLabels[navMode].one+': '+(entry?.label||(id===''?'Не назначено':String(id)));
}
function filteredNavEntries(){const q=$('search').value.trim().toLocaleLowerCase('ru');return navEntries().filter(x=>x.label.toLocaleLowerCase('ru').includes(q));}
function chooseNav(id){
  if(!state||id===currentNavId())return;
  if(!commitGridTyping())return;
  if(navMode==='group')current=id===null?-1:id;
  else{current=-1;navValue=id;}
  filters={};selected.clear();page=0;gridAnchor=null;gridActive=null;render();$('tablewrap').scrollTop=0;
}
function changeNavMode(mode){
  if(!['group','teacher','room'].includes(mode)||mode===navMode)return;
  if(state&&!commitGridTyping()){$('navMode').value=navMode;return;}
  navMode=mode;navValue=null;current=-1;filters={};selected.clear();page=0;gridAnchor=null;gridActive=null;$('search').value='';
  if(state){render();$('tablewrap').scrollTop=0;}else renderGroups();
}
function navigate(i){chooseNav(i===-1?null:i);}
function stepGroup(dir){const entries=filteredNavEntries(),p=entries.findIndex(x=>x.id===currentNavId()),target=p<0?(dir>0?entries[0]:undefined):entries[p+dir];if(target)chooseNav(target.id);}
function updateNav(){const entries=filteredNavEntries(),p=entries.findIndex(x=>x.id===currentNavId()),labels=navLabels[navMode];for(const id of ['prevGroup','prevGroupFoot']){$(id).disabled=p<=0;$(id).title=$(id).ariaLabel='Предыдущая запись · '+labels.one;}for(const id of ['nextGroup','nextGroupFoot']){$(id).disabled=!entries.length||p===entries.length-1;$(id).title=$(id).ariaLabel='Следующая запись · '+labels.one;}$('allGroups').disabled=!state;$('allGroups').textContent=labels.all;$('allGroups').classList.toggle('active',!!state&&currentNavId()===null);$('allGroups').setAttribute('aria-pressed',String(!!state&&currentNavId()===null));}
function refreshFilterControls(){if(!allMode())return;const rows=scopedRows();for(const [k,id] of Object.entries(filterFields)){const sel=$(id),values=[...new Set(rows.map(i=>field(line(i),k)))];if(filters[k]!==undefined&&!values.includes(filters[k]))values.push(filters[k]);values.sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));sel.replaceChildren(new Option('Все значения','*'));for(const v of values)sel.add(new Option(v||'(Пусто)',JSON.stringify(v)));sel.value=filters[k]===undefined?'*':JSON.stringify(filters[k]);}}
function filterChanged(){for(const [k,id] of Object.entries(filterFields)){const v=$(id).value;filters[k]=v==='*'?undefined:JSON.parse(v);}page=0;selected=new Set([...selected].filter(i=>matches(i)));renderTable();stats();$('tablewrap').scrollTop=0;}
function pageRows(rows){if(!allMode())return rows;const size=Number($('pageSize').value)||Math.max(rows.length,1);const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.min(page,pages-1);$('pageInfo').textContent=(page+1)+' / '+pages;$('prevPage').disabled=page===0;$('nextPage').disabled=page>=pages-1;$('filterCount').textContent=rows.length+' из '+scopedRows().length+' строк · '+new Set(rows.map(i=>owners.get(i))).size+' групп';return rows.slice(page*size,(page+1)*size);}

function status(s,error=false){$('status').textContent=s;$('status').className=error?'status-error':'status-ok';}
let savedLines=[],dirtyLines=new Set(),dirtyCells=0;
function resetBaseline(text){savedLines=splitLines(text).map(x=>x.text);dirtyLines.clear();dirtyCells=0;if(state)for(let i=0;i<state.lines.length;i++)trackDirtyLine(i);}
function trackDirtyLine(i){if(!state)return;const before=savedLines[i]??'',after=line(i);if(before===after)dirtyLines.delete(i);else dirtyLines.add(i);}
function dirty(){return !!state&&dirtyLines.size>0;}
function updateDirtyCount(){dirtyCells=0;for(const i of dirtyLines)dirtyCells+=Math.max(1,diffGridKeys(savedLines[i]??'',line(i)).length);}
function refreshDirtyUI(){updateDirtyCount();refreshNavDirtyMarkers();$('undo').disabled=!state||(!history.length&&!gridTyping);$('saveTop').disabled=pendingWrites>0||(!state&&!workspaceChanged)||(!dirty()&&!gridTyping&&!previewPending&&!workspaceChanged&&workspaceSaved);$('saveCount').textContent=pendingWrites?'Сохранение…':!state&&!workspaceChanged?'Нет плана':dirty()||gridTyping||previewPending?'Не сохранено: '+(dirtyCells+(gridTyping||previewPending?1:0))+' изм.':!workspaceSaved||workspaceChanged?'Есть несохранённые данные':'Все изменения сохранены';$('saveCount').classList.toggle('has-unsaved',!!(dirty()||gridTyping||previewPending||workspaceChanged||state&&!workspaceSaved));$('fileInfo').textContent=state?fileName+(dirty()?' · не сохранён':''):'Файл не загружен';const g=active();if(g)for(const id of ['groupName','studentCount'])$(id).classList.toggle('grid-unsaved',dirtyLines.has(g.header));}
function refreshDirtyCells(){if(!state)return;for(const td of $('tbody').querySelectorAll('td[data-grid-key]')){const i=Number(td.closest('tr').dataset.line),k=td.dataset.gridKey;td.classList.toggle('grid-unsaved',dirtyLines.has(i)&&gridValue(savedLines[i]??line(i),k)!==gridValue(line(i),k));}refreshDirtyUI();}
function updateButtons(){ $('issuesToggle').disabled=!state; $('undo').disabled=!state||(!history.length&&!gridTyping);$('export').disabled=!state;$('preview').disabled=!state;const format=isStructuredPlan(state)?'JSON':'TXT';$('export').title=$('export').ariaLabel='Экспорт '+format;$('preview').title=$('preview').ariaLabel='Предпросмотр '+format;$('clearToggle').disabled=!state;$('sumToggle').disabled=!state;refreshDirtyUI();}
function transaction(changes,noticeGroups=[]){const old=[];for(const [i,v] of changes){if(line(i)!==v){old.push([i,line(i)]);state.lines[i].text=v;trackDirtyLine(i);}}if(!old.length)return false;const prev=noticeGroups.map(([g,w])=>[g,new Set(g.warnings)]);for(const [g,w] of noticeGroups)g.warnings=new Set(w);history.push({old,prev});if(history.length>100)history.shift();updateButtons();return true;}
function refreshHeaders(){for(const g of state.groups){const m=line(g.header).match(/^(\s*Группа:\s*)(.*?)(\s+Студентов:\s*)(\d+)(\s*)$/u);if(m){g.name=m[2].trim();g.students=m[4];}}}

function refreshNavDirtyMarkers(){
  // renderGroups runs once before the grid/storage variables are initialized.
  if(!state)return;
  const pending=[];
  if(gridTyping){const cell=gridIndex.get(gridTyping.id);if(cell)pending.push(cell.i);}
  if(previewPending&&previewPendingLine!==null)pending.push(previewPendingLine);
  const changes=collectDirtyNav(state,savedLines,dirtyLines,!workspaceSaved,pending)[navMode];
  let affected=0;
  for(const entry of $('groups').querySelectorAll('button[data-nav-id]')){
    const id=navMode==='group'?Number(entry.dataset.navId):entry.dataset.navId;
    const count=changes.get(id)?.size||0,marker=entry.querySelector('.nav-dirty-dot');
    entry.classList.toggle('nav-has-unsaved',count>0);marker.hidden=!count;
    entry.title=count?'Есть несохранённые данные · строк: '+count:'';
    const name=entry.querySelector('.nav-entry-name').textContent;
    entry.setAttribute('aria-label',name+(count?' · несохранённые строки: '+count:''));
    if(count)affected++;
  }
  // Aggregate indicator follows the whole mode, independently of the search text.
  const entries=navEntries();
  const total=entries.filter(e=>changes.has(e.id)).length;
  const allButton=$('allGroups');
  allButton.classList.toggle('nav-has-unsaved',total>0);
  allButton.title=total?'Есть несохранённые данные · записей: '+total:'';
  allButton.setAttribute('aria-label',navLabels[navMode].all+(total?' · несохранённых записей: '+total:''));
}

function renderGroups(){const labels=navLabels[navMode],entries=navEntries(),q=$('search').value.trim().toLocaleLowerCase('ru');$('navMode').value=navMode;$('groupCount').textContent=state?'('+entries.length+')':'';$('search').placeholder=labels.search;$('search').setAttribute('aria-label',labels.search);$('groups').replaceChildren();for(const entry of entries){if(!entry.label.toLocaleLowerCase('ru').includes(q))continue;const b=document.createElement('button');b.type='button';b.dataset.navId=String(entry.id);b.className='group'+(entry.id===currentNavId()?' active':'');b.setAttribute('aria-pressed',String(entry.id===currentNavId()));const marker=document.createElement('span');marker.className='nav-dirty-dot';marker.hidden=true;marker.setAttribute('aria-hidden','true');const name=document.createElement('span');name.className='nav-entry-name';name.textContent=entry.label;name.title=entry.label;const count=document.createElement('small');count.textContent=entry.count+' стр.';b.append(marker,name,count);b.onclick=()=>chooseNav(entry.id);$('groups').append(b);}updateNav();refreshNavDirtyMarkers();}
function stats(){
  if(!state)return;
  const g=active(),rows=allMode()?viewRows():g.rows;
  $('nRows').textContent=rows.length;
  const structured=isStructuredPlan(state);
  // JSON source totals are teacher-hour totals, not student-hour totals.
  // Legacy TXT retains its original annual group total; other views sum the discipline rows.
  const hours=!structured&&!allMode()&&viewPeriod==='year'?(g.totals.length?Number(field(line(g.totals[0]),'hours')):null):sumPlanHours(rows.map(line),viewPeriod);
  $('nHours').textContent=hours??'—';
  $('nHoursLabel').textContent=(structured?'Преп. часы':'Плановые часы')+' · '+({year:'год',autumn:'осень',spring:'весна'}[viewPeriod]);
  $('nHours').title=structured?'Сумма '+({year:'hours',autumn:'autumn_hours',spring:'spring_hours'}[viewPeriod])+' по всем строкам представления, включая другие страницы. Подгруппы считаются отдельно.':'Плановые часы за выбранный период';
  $('nFilled').textContent=rows.reduce((n,i)=>n+visibleWeeks().filter(w=>/^\d+$/.test(week(line(i),w))).length,0);
  refreshIssueBanner();
}
function mark(input,v){input.classList.toggle('empty',v==='-');input.classList.toggle('filled',/^\d+$/.test(v));}
function inputCell(tr,i,key,total){const td=document.createElement('td'),inp=document.createElement('input');const isWeek=typeof key==='number';td.className=isWeek?'num':key;if(isWeek&&key===AUTUMN)td.classList.add('semester-boundary');td.dataset.gridKey=String(key);inp.value=gridValue(line(i),String(key));inp.setAttribute('aria-label',(total?'Итого: ':field(line(i),'disc')+': ')+(isWeek?'неделя '+(key+1):({disc:'дисциплина',hours:'часы',flag:'признак',method:'как',teacher:'преподаватель',feature:'особенности',room:'аудитория'}[key])));if(isWeek){inp.inputMode='numeric';mark(inp,inp.value);graphCellState(td,inp,i,key,total);}if(!total&&(key==='teacher'||key==='room')){td.title=inp.title=inp.value+' · Правая кнопка мыши — нагрузка по всем группам';}if(!isWeek&&key!=='teacher'&&key!=='room')inp.title=inp.value;inp.readOnly=true;inp.tabIndex=-1;td.append(inp);tr.append(td);}

function refreshSemesterCells(tr,i){const values=semesterValues(line(i)),annual=field(line(i),'hours');for(const inp of tr.querySelectorAll('input[data-semester]')){const s=Number(inp.dataset.semester);inp.value=values[s]??'';inp.placeholder='—';const allocated=2*rowSum(i,s===0?0:AUTUMN,s===0?AUTUMN-1:N-1);inp.title=(s===0?'Осень, недели 1–18':'Весна, недели 19–45')+' · исходный/текущий годовой объём: '+annual+' ч · распределено: '+allocated+' ч'+(values[s]===null?' · семестровый объём не задан':' · план: '+values[s]+' ч');inp.closest('td').title=inp.title;inp.classList.toggle('semester-unknown',values[s]===null);inp.classList.toggle('semester-mismatch',values[s]!==null&&values[s]!==allocated);}}
function semesterCell(tr,i,s){const td=document.createElement('td'),inp=document.createElement('input');td.className='semester '+(s===0?'autumn':'spring');td.dataset.gridKey='semester'+s;inp.dataset.semester=String(s);inp.readOnly=true;inp.tabIndex=-1;inp.inputMode='numeric';inp.setAttribute('aria-label',field(line(i),'disc')+' · '+(s===0?'осень':'весна')+' · часы');td.append(inp);tr.append(td);refreshSemesterCells(tr,i);}


/* Reuse the fixed three-row header while retaining the original weekly cells,
   event handlers, and calendar color swatches. */
function fixedCalendarHeader(head,original,shown,weekSelector){
  const months=document.createElement('tr'),dates=document.createElement('tr'),weeks=document.createElement('tr');
  months.className='fixed-month-row';dates.className='fixed-date-row';weeks.className='fixed-week-row';
  function th(row,cls,value,span=1){
    const el=document.createElement('th');el.className=cls;el.textContent=value;
    el.colSpan=span;row.append(el);return el;
  }
  let inserted=false;
  for(const el of [...original.children]){
    if(el.matches(weekSelector)){
      if(!inserted){
        inserted=true;
        th(months,'fixed-calendar-label','Мес.');
        th(dates,'fixed-calendar-label','Числа');
        th(weeks,'fixed-calendar-label','Нед.');
        for(const m of fixedMonthSpans(shown))th(months,'fixed-calendar-month',m.month,m.span);
        for(const w of shown){
          const monthEnd=w===shown[shown.length-1]||FIXED_WEEK_LABELS[w].month!==FIXED_WEEK_LABELS[w+1]?.month;
          const d=th(dates,'fixed-calendar-date'+(w===AUTUMN?' fixed-calendar-boundary':'')+(monthEnd?' fixed-month-end':''),'');
          const label=document.createElement('span');label.textContent=FIXED_WEEK_LABELS[w].date;
          d.append(label);d.title='Неделя '+(w+1)+' · '+FIXED_WEEK_LABELS[w].month+' · '+FIXED_WEEK_LABELS[w].date;
        }
      }
      const w=shown[weeks.children.length-1];
      if(w===shown[shown.length-1]||FIXED_WEEK_LABELS[w]?.month!==FIXED_WEEK_LABELS[w+1]?.month)el.classList.add('fixed-month-end');
      weeks.append(el);
    }else{
      el.rowSpan=3;el.classList.add('fixed-calendar-side');months.append(el);
    }
  }
  head.replaceChildren(months,dates,weeks);
}
function fixedCalendarSpacer(tr){
  const td=document.createElement('td');td.className='fixed-calendar-spacer';td.setAttribute('aria-hidden','true');tr.append(td);return td;
}

function renderTable(){const g=viewGroup(),head=document.createElement('tr');const columns=[['check',''],...(allMode()?[['groupcol','Группа']]:[]),['disc','Дисциплина'],...visibleSemesters().map(s=>['semester '+(s===0?'autumn':'spring'),s===0?'Осень':'Весна']),['calc-row','Σ пар'],['calc-row diff','Δ ч'],['flag','Пр.'],...visibleWeeks().map(w=>['num',String(w+1)]),['method','Как?'],['teacher','Преподаватель'],['feature','Особ-ти'],['room','Аудитория']];for(const [cls,t] of columns){const th=document.createElement('th');th.className=cls;if(cls==='check'){const box=document.createElement('input');box.type='checkbox';box.setAttribute('aria-label','Выбрать все дисциплины');box.checked=g.rows.length>0&&g.rows.every(i=>selected.has(i));box.indeterminate=!box.checked&&g.rows.some(i=>selected.has(i));box.title=allMode()?'Отметить все строки по фильтрам, включая другие страницы':'Отметить все дисциплины группы';box.onchange=()=>{selected=box.checked?new Set(g.rows):new Set();renderTable();};th.append(box);}else{th.textContent=t;if(cls==='num'){th.dataset.week=String(Number(t)-1);if(Number(t)%5===0)th.classList.add('weekend');}if(cls==='calc-row')th.title='Сумма недельных значений в выбранном диапазоне';if(cls==='calc-row diff')th.title='Часы по плану минус распределённые часы за выбранный период (год или семестр)';if(cls==='semester autumn')th.title='Плановый объём часов за недели 1–18';if(cls==='semester spring')th.title='Плановый объём часов за недели 19–45';if(cls==='num'&&Number(t)===19)th.classList.add('semester-boundary');if(cls==='flag')th.title='Служебный признак исходного файла';}head.append(th);}fixedCalendarHeader($('thead'),head,visibleWeeks(),'th.num');const frag=document.createDocumentFragment();for(const i of [...pageRows(g.rows),...g.totals]){const total=g.totals.includes(i),tr=document.createElement('tr');if(total)tr.className='total';else if(selected.has(i))tr.className='selected';const td=document.createElement('td');td.className='check';if(!total){const ch=document.createElement('input');ch.type='checkbox';ch.checked=selected.has(i);ch.setAttribute('aria-label','Выбрать '+field(line(i),'disc'));ch.onchange=()=>{if(ch.checked)selected.add(i);else selected.delete(i);tr.classList.toggle('selected',ch.checked);const all=$('thead').querySelector('input');all.checked=g.rows.every(j=>selected.has(j));all.indeterminate=selected.size>0&&!all.checked;updateSums();};td.append(ch);}tr.append(td);if(allMode()){const groupCell=document.createElement('td');groupCell.className='groupcol';groupCell.textContent=owners.get(i).name;groupCell.title=owners.get(i).name;tr.append(groupCell);}tr.dataset.line=i;inputCell(tr,i,'disc',total);for(const s of visibleSemesters())semesterCell(tr,i,s);for(const cls of ['calc-row','calc-row diff']){const c=document.createElement('td');c.className=cls;tr.append(c);}inputCell(tr,i,'flag',total);fixedCalendarSpacer(tr);for(const key of [...visibleWeeks(),'method','teacher','feature','room'])inputCell(tr,i,key,total);frag.append(tr);}$('tbody').replaceChildren(frag);if(allMode()&&!g.rows.length){const tr=document.createElement('tr');tr.className='no-match';const td=document.createElement('td');td.className='no-results';td.colSpan=columns.length+1;td.textContent='Нет строк, соответствующих фильтрам. Сбросьте фильтры или выберите другие значения.';tr.append(td);$('tbody').append(tr);}updateSums();applyFeatureColors();if(!$('colorPanel').hidden)renderColorRules();refreshGraphDisplay();rebuildGrid();refreshDirtyCells();}
function render(){refreshHeaders();renderGroups();const g=active();$('title').textContent=navTitle();$('activeGroup').textContent=navTitle();if(g){$('groupName').value=g.name;$('studentCount').value=g.students;}$('subtitle').textContent='Редактирование ячеек · прокрутите таблицу вправо для просмотра всех полей';for(const id of ['groupFields','stats','toolbar','table'])$(id).hidden=false;$('groupFields').hidden=allMode();$('footerNav').hidden=false;$('filters').hidden=!allMode();$('paging').hidden=!allMode();$('table').classList.toggle('all-view',allMode());$('scope').options[0].textContent=allMode()?'Строки по фильтрам':'Текущая группа';$('sumScope').options[0].textContent=allMode()?'Все строки по фильтрам':'Все дисциплины группы';refreshFilterControls();$('empty').hidden=true;$('search').disabled=false;$('encoding').textContent=isStructuredPlan(state)?'JSON · UTF-8 · 45 недель':enc+(bom?' + BOM':'')+' · исходные переносы строк';renderTable();stats();updateButtons();persistWorkspace();}
function editHeader(){const g=active();if(!g)return;const m=line(g.header).match(/^(\s*Группа:\s*)(.*?)(\s+Студентов:\s*)(\d+)(\s*)$/u),name=$('groupName').value.trim(),n=$('studentCount').value.trim();if(!name||!/^[^\r\n\t¦]+$/.test(name)||!/^\d{1,4}$/.test(n)){status('Проверьте название группы и число студентов.',true);$('groupName').value=g.name;$('studentCount').value=g.students;return;}if(name!==g.name||n!==g.students){transaction([[g.header,m[1]+name+m[3]+n.padStart(m[4].length,' ')+m[5]]]);refreshHeaders();renderGroups();$('title').textContent='Группа '+g.name;$('activeGroup').textContent='Группа: '+g.name;status('Данные группы изменены.');}}
async function load(file){if(!file||loading||!storageInitialized||pendingWrites)return;if(!commitGridTyping())return;if(state&&!confirm('Открыть другой план? Несохранённые изменения текущего плана будут потеряны. Сохранённый план в IndexedDB будет заменён только после нажатия «Сохранить».'))return;loading=true;try{let d;if(/\.json$/i.test(file.name)){const input=JSON.parse((await file.text()).replace(/^\uFEFF/,''));d={text:structuredPlanToText(input),encoding:'utf-8',bom:false};}else d=detect(new Uint8Array(await file.arrayBuffer()));const p=parse(d.text);if(!p.groups.length||!p.groups.some(g=>g.rows.length))throw Error('В файле не найдены группы и строки ожидаемого формата.');state=p;graphBindings=new Map();gridAnchor=null;gridActive=null;gridTyping=null;workspaceSaved=false;workspaceChanged=true;workspaceRevision++;resetBaseline(d.text);enc=d.encoding;bom=d.bom;original=d.text;fileName=file.name;history=[];selected.clear();current=navMode==='group'?0:-1;navValue=null;filters={};page=0;owners=new Map();for(const g of p.groups)for(const i of [...g.rows,...g.totals])owners.set(i,g);$('search').value='';render();status('Импорт '+(isStructuredPlan(p)?'JSON':'TXT')+': '+p.groups.length+' групп, '+p.groups.reduce((n,g)=>n+g.rows.length,0)+' строк дисциплин.');}catch(e){status(e.message,true);}finally{loading=false;$('file').value='';}}
function modal(title,body,action){$('modalTitle').textContent=title;$('modalBody').replaceChildren(body);$('modalConfirm').hidden=!action;$('modalConfirm').onclick=action?()=>{$('modal').close();action();}:null;$('modalClose').textContent=action?'Отмена':'Закрыть';$('modal').showModal();}
function paragraph(t){const p=document.createElement('p');p.textContent=t;return p;}
function clearAction(){const g=active(),scope=$('scope').value,a=Number($('from').value)-1,b=Number($('to').value)-1;if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b>=N||a>b){status('Укажите корректный диапазон недель от 1 до 45.',true);return;}if(scope==='selected'&&!selected.size){status('Отметьте нужные строки в первом столбце.',true);return;}const targets=scope==='all'||allMode()?state.groups:[g],changes=[],warnings=[];let count=0;for(const group of targets){const ids=scope==='selected'?group.rows.filter(i=>selected.has(i)):scope==='group'&&allMode()?group.rows.filter(matches):group.rows;if(!ids.length)continue;const all=ids.length===group.rows.length;const affected=new Set(group.warnings);for(const i of ids){const old=line(i),next=clearWeeks(old,a,b);for(let w=a;w<=b;w++)if(week(old,w)!==week(next,w)){count++;if(!all&&!isStructuredPlan(state))affected.add(w);}if(old!==next)changes.push([i,next]);}if(all){for(const i of group.totals){const old=line(i),next=clearWeeks(old,a,b);if(old!==next)changes.push([i,next]);}for(let w=a;w<=b;w++)affected.delete(w);}warnings.push([group,affected]);}if(!changes.length){status('В выбранном диапазоне нет чисел для очистки.');return;}const label=scope==='all'?'Все группы ('+targets.length+')':scope==='selected'?'Отмеченные строки ('+selected.size+')':allMode()?'Строки по фильтрам ('+viewRows().length+')':'Группа '+g.name;modal('Очистить недельную нагрузку?',paragraph(label+'. Недели '+(a+1)+'–'+(b+1)+'. Будет заменено на «-» '+count+' числовых ячеек дисциплин. При очистке всех строк группы очищаются и соответствующие недельные итоги. Часы, коды и остальные поля сохраняются.'),()=>{setClearOpen(false);transaction(changes,warnings);renderTable();stats();status('Очищено '+count+' числовых ячеек. Действие можно отменить.');});}
function undo(focusMain=true){if(!state)return false;if(gridTyping){cancelGridTyping();status('Текущий ввод отменён.');if(focusMain)$('tablewrap').focus({preventScroll:true});return true;}if(!history.length)return false;const t=history.pop();for(const [i,v] of t.old){state.lines[i].text=v;trackDirtyLine(i);}for(const [g,w] of t.prev)g.warnings=w;render();if(focusMain)$('tablewrap').focus({preventScroll:true});status('Последнее действие отменено.');return true;}
function download(){if(!state)return;if(!commitGridTyping())return;const conflicts=graphConflictCount();if(conflicts&&!confirm('В запрещённых графиком ячейках осталось значений: '+conflicts+'. Экспортировать план без их удаления?'))return;if(isStructuredPlan(state)){try{const text=JSON.stringify(structuredExport(state),null,2)+'\n',blob=new Blob([text],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fileName.replace(/\.(?:json|txt)$/i,'')+'-edited.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);status('JSON подготовлен к скачиванию. Для сохранения в IndexedDB нажмите «Сохранить».');}catch(e){status(e.message,true);}return;}const text=exportText(state.lines);if(text!==serialize(state.lines)&&!confirm('TXT будет приведён к расширенному формату EduPlan. Старые программы могут его не поддерживать. Продолжить?'))return;if(state.groups.some(g=>g.warnings.size)&&!confirm('В некоторых группах недельные итоги требуют проверки. Экспортировать текущие значения без пересчёта?'))return;try{const bytes=encodeText(text,enc,bom),blob=new Blob([bytes],{type:'text/plain'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fileName.replace(/\.txt$/i,'')+'-edited.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);status('TXT подготовлен к скачиванию. Для сохранения в IndexedDB нажмите «Сохранить».');}catch(e){status(e.message,true);}}
$('importBtn').onclick=$('emptyImport').onclick=()=>$('file').click();$('file').onchange=e=>{const files=[...e.target.files];e.target.value='';routeImportFiles(files);};$('search').oninput=renderGroups;$('undo').onclick=undo;$('clear').onclick=clearAction;$('export').onclick=download;$('groupName').onchange=$('studentCount').onchange=editHeader;$('modalClose').onclick=()=>$('modal').close();$('preview').onclick=()=>{const pre=document.createElement('pre');pre.textContent=isStructuredPlan(state)?JSON.stringify(structuredExport(state),null,2):exportText(state.lines);modal(isStructuredPlan(state)?'Предпросмотр JSON':'Предпросмотр TXT',pre);};$('help').onclick=()=>modal('Работа с редактором',paragraph('В боковой панели выберите группы, преподавателей или аудитории; кнопка «Все…» открывает общий список. Клик выделяет ячейку без входа в поле. Правая кнопка мыши на преподавателе или аудитории открывает редактируемую таблицу нагрузки по всем группам с общими Ctrl+C, Ctrl+V, Ctrl+Z и сохранением. Стрелки, Tab и Enter перемещают выделение; ввод с клавиатуры заменяет значение. Перетащите мышь или удерживайте Shift со стрелками для выделения диапазона. Ctrl+C копирует выделенный диапазон, Ctrl+V вставляет таблицу из буфера обмена (включая Excel). Delete очищает выделенное, Escape отменяет текущий ввод. Оранжевые точки в списках групп, преподавателей и аудиторий показывают наличие несохранённых строк. Изменённые ячейки отмечены цветом; для записи в IndexedDB нажмите «Сохранить» или Ctrl+S. Пустое значение или 0 в недельной ячейке заменяется на «-». Для массовой очистки выберите область и диапазон недель. Часы и служебные поля сохраняются. Инструмент Σ показывает расчётные суммы по строкам и столбцам, не изменяя TXT. Итоги редактируются вручную: в исходном формате учёт подгрупп неоднозначен, поэтому редактор не пересчитывает их автоматически. При очистке всех строк группы недельные итоги выбранного диапазона очищаются вместе с ними. Старые 30-недельные TXT импортируются без изменений. При заполнении недель 31–45 или задании семестровых объёмов экспорт использует расширенный формат; кодировка и переносы строк сохраняются. Ctrl+Z отменяет текущий набор или последнее действие целиком, в том числе массовую вставку. Ctrl+Space открывает диагностику всех групп с переходом к ячейкам.'));document.addEventListener('keydown',e=>{if(!state||$('modal').open||$('issuesDialog').open||e.isComposing||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z')return;const el=document.activeElement;if(el?.isContentEditable||el?.matches('textarea,select,input:not([readonly])'))return;e.preventDefault();undo();},true);window.addEventListener('beforeunload',e=>{if(pendingWrites>0||dirty()||gridTyping||previewPending||workspaceChanged||!!state&&!workspaceSaved){e.preventDefault();e.returnValue='';}});let drag=0;document.addEventListener('dragenter',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();drag++;$('tablewrap').classList.add('drop');}});document.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();});document.addEventListener('dragleave',()=>{drag=Math.max(0,drag-1);if(!drag)$('tablewrap').classList.remove('drop');});document.addEventListener('drop',e=>{if(e.dataTransfer?.files.length){e.preventDefault();drag=0;$('tablewrap').classList.remove('drop');const files=[...e.dataTransfer.files];routeImportFiles(files);}});

function setClearOpen(open){if(open){setStorageOpen(false);setSumOpen(false);setColorOpen(false);}$('clearPanel').hidden=!open;$('clearToggle').setAttribute('aria-expanded',String(open));if(open)$('scope').focus();}
$('toggleGroups').onclick=()=>{const collapsed=$('layout').classList.toggle('collapsed');$('toggleGroups').setAttribute('aria-expanded',String(!collapsed));$('toggleGroups').title=$('toggleGroups').getAttribute('aria-label')==='Свернуть список групп'?'Развернуть список групп':'Свернуть список групп';$('toggleGroups').setAttribute('aria-label',$('toggleGroups').title);};
$('clearToggle').onclick=()=>setClearOpen($('clearPanel').hidden);$('closeClear').onclick=()=>{setClearOpen(false);$('clearToggle').focus();};
document.addEventListener('pointerdown',e=>{if(!$('clearPanel').hidden&&!$('clearPanel').contains(e.target)&&!$('clearToggle').contains(e.target)&&!$('modal').open)setClearOpen(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('clearPanel').hidden&&!$('modal').open){setClearOpen(false);$('clearToggle').focus();}});

function sumRange(){const a=Number($('sumFrom').value),b=Number($('sumTo').value);return Number.isInteger(a)&&Number.isInteger(b)&&a>=1&&b<=N&&a<=b?periodOverlap(a-1,b-1,viewPeriod):null;}
function weekNumber(i,w){return Number(week(line(i),w))||0;}
function rowSum(i,a,b){let n=0;for(let w=a;w<=b;w++)n+=weekNumber(i,w);return n;}
function updateSums(){if(!state)return;const g=viewGroup();const range=sumRange(), scope=$('sumScope').value, ids=scope==='selected'?g.rows.filter(i=>selected.has(i)):g.rows, set=new Set(ids);$('table').classList.toggle('hide-row-sums',!$('showRowSums').checked);$('table').classList.toggle('hide-col-sums',!$('showColSums').checked);$('sumCount').textContent=ids.length;const [periodStart,periodEnd]=periodBounds(viewPeriod),plan=sumPlanHours(ids.map(line),viewPeriod);$('sumPlan').textContent=plan??'—';const total=range?ids.reduce((n,i)=>n+rowSum(i,...range),0):null;$('sumValue').textContent=total??'—';$('sumHours').textContent=total===null?'—':total*2;
for(const tr of $('tbody').rows){const i=Number(tr.dataset.line),[a,b]=tr.querySelectorAll('.calc-row');if(!a||!b)continue;const included=set.has(i);a.textContent=included&&range?rowSum(i,...range):'—';const planned=periodPlanHours(line(i),viewPeriod),diff=planned===null?null:planned-2*rowSum(i,periodStart,periodEnd);b.textContent=included&&diff!==null?(diff>0?'+'+diff:diff):'—';b.classList.toggle('mismatch',included&&diff!==null&&diff!==0);a.title=included&&range?`${rowSum(i,...range)} пар / ${2*rowSum(i,...range)} ч`:'';b.title=included?'Разница за недели '+(periodStart+1)+'–'+(periodEnd+1)+(diff===null?' · плановый объём не задан':''):'';}
const tr=document.createElement('tr');tr.className='calc-total';function cell(cls,value){const td=document.createElement('td');td.className=cls;td.textContent=value;tr.append(td);return td;}cell('check','');if(allMode())cell('groupcol','');cell('disc',scope==='selected'?'Σ отмеченных строк':allMode()?'Σ по фильтрам (пары)':'Σ всех строк (пары)');for(const s of visibleSemesters()){const planned=sumPlanHours(ids.map(line),s===0?'autumn':'spring');const td=cell('semester '+(s===0?'autumn':'spring'),planned??'—');td.title=(s===0?'Осень':'Весна')+' · сумма плановых академических часов'+(planned===null?' · имеются строки с неуказанным объёмом':'');}cell('calc-row',total??'—');const diff=periodHourTotals(ids.map(line),viewPeriod).remaining;cell('calc-row diff',diff===null?'—':diff>0?'+'+diff:diff);cell('flag','');fixedCalendarSpacer(tr);for(const w of visibleWeeks()){const inRange=range&&w>=range[0]&&w<=range[1];const td=cell('num calc-col'+(inRange?'':' out-range'),inRange?ids.reduce((n,i)=>n+weekNumber(i,w),0):'—');td.title=inRange?'Неделя '+(w+1)+': '+td.textContent+' пар / '+(Number(td.textContent)*2)+' ч':'';}for(const cls of ['method','teacher','feature','room'])cell(cls,'');$('calcFooter').replaceChildren(tr);}
function setSumOpen(open){if(open){setStorageOpen(false);setClearOpen(false);setColorOpen(false);}$('sumPanel').hidden=!open;$('sumToggle').setAttribute('aria-expanded',String(open));if(open){updateSums();$('showRowSums').focus();}}
$('sumToggle').onclick=()=>setSumOpen($('sumPanel').hidden);$('closeSum').onclick=()=>{setSumOpen(false);$('sumToggle').focus();};for(const id of ['showRowSums','showColSums','sumScope','sumFrom','sumTo'])$(id).addEventListener('change',()=>{updateSums();if(!sumRange())status('Укажите корректный диапазон, пересекающийся с видимым периодом.',true);else status('Расчёт обновлён. Исходный TXT не изменён.');});$('sumReset').onclick=()=>{const [a,b]=periodBounds(viewPeriod);$('sumFrom').value=a+1;$('sumTo').value=b+1;$('sumScope').value='all';updateSums();};document.addEventListener('pointerdown',e=>{if(!$('sumPanel').hidden&&!$('sumPanel').contains(e.target)&&!$('sumToggle').contains(e.target))setSumOpen(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('sumPanel').hidden){setSumOpen(false);$('sumToggle').focus();}});

const COLOR_KEY='eduproject:eduplan:feature-colors-v1';
const defaultFeatureRules=new Map([['Поток',{color:'#dbeafe',enabled:true}],['1-я п/г',{color:'#dcfce7',enabled:true}],['2-я п/г',{color:'#fef3c7',enabled:true}],['(П/П)',{color:'#f3e8ff',enabled:true}],['',{color:'#f1f5f9',enabled:false}]]);
const featurePalette=['#fce7f3','#ccfbf1','#ffedd5','#e0e7ff','#fef9c3','#e2e8f0'];
let featureSettings={enabled:true,rules:new Map()};
try{const saved=JSON.parse(localStorage.getItem(COLOR_KEY)||'null');if(saved&&Array.isArray(saved.rules)){featureSettings.enabled=saved.enabled!==false;for(const entry of saved.rules){if(Array.isArray(entry)&&typeof entry[0]==='string'&&/^#[0-9a-f]{6}$/i.test(entry[1]?.color||''))featureSettings.rules.set(entry[0],{color:entry[1].color,enabled:entry[1].enabled!==false});}}}catch{}
function featureRule(key){if(!featureSettings.rules.has(key)){let hash=0;for(const c of key)hash=(Math.imul(hash,31)+c.codePointAt(0))>>>0;featureSettings.rules.set(key,{...(defaultFeatureRules.get(key)||{color:featurePalette[hash%featurePalette.length],enabled:true})});}return featureSettings.rules.get(key);}
function saveFeatureSettings(){markWorkspaceChanged();try{localStorage.setItem(COLOR_KEY,JSON.stringify({enabled:featureSettings.enabled,rules:[...featureSettings.rules]}));$('colorStorageStatus').textContent='Настройки сохраняются в браузере. На экспорт TXT не влияют. Расчётные столбцы сохраняют свою окраску.';}catch{$('colorStorageStatus').textContent='Хранилище браузера недоступно: настройки действуют до закрытия страницы. TXT не изменяется.';}}
function featureCounts(){const counts=new Map();if(state)for(const g of state.groups)for(const i of g.rows){const key=field(line(i),'feature');counts.set(key,(counts.get(key)||0)+1);}return counts;}
function featureInk(hex){const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);const lum=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];return lum>.179?'#000000':'#ffffff';}
function applyFeatureColors(){for(const tr of $('tbody').rows){if(tr.classList.contains('total')||!tr.dataset.line)continue;const key=field(line(Number(tr.dataset.line)),'feature'),rule=featureRule(key);const on=featureSettings.enabled&&rule.enabled;tr.classList.toggle('feature-colored',on);const color=theme==='dark'?darkFeatureColor(rule.color):rule.color;tr.style.setProperty('--feature-bg',color);tr.style.setProperty('--feature-ink',featureInk(color));tr.style.setProperty('--feature-marker',theme==='dark'?rule.color:featureInk(color)==='#ffffff'?'#ffffff':'#526a7c');}}
function renderColorRules(){const counts=featureCounts(),keys=[...new Set([...defaultFeatureRules.keys(),...counts.keys(),...featureSettings.rules.keys()])];$('featureColorsEnabled').checked=featureSettings.enabled;const frag=document.createDocumentFragment();for(const key of keys){const rule=featureRule(key),row=document.createElement('div'),check=document.createElement('input'),label=document.createElement('label'),color=document.createElement('input'),name=document.createElement('span'),count=document.createElement('small');row.className='color-rule';check.type='checkbox';check.checked=rule.enabled;check.id='feature-rule-'+frag.childNodes.length;check.setAttribute('aria-label','Подсветка: '+(key||'Без особенностей'));label.htmlFor=check.id;name.textContent=key||'Без особенностей';count.textContent=(counts.get(key)||0)+' строк в файле';const desc=document.createElement('span');desc.append(name,count);label.append(desc);color.type='color';color.value=rule.color;color.setAttribute('aria-label','Цвет: '+(key||'Без особенностей'));check.onchange=()=>{rule.enabled=check.checked;applyFeatureColors();saveFeatureSettings();};color.oninput=()=>{rule.color=color.value;applyFeatureColors();saveFeatureSettings();};row.append(check,label,color);frag.append(row);}$('colorRules').replaceChildren(frag);}
function setColorOpen(open){if(open){setStorageOpen(false);setClearOpen(false);setSumOpen(false);renderColorRules();}$('colorPanel').hidden=!open;$('colorToggle').setAttribute('aria-expanded',String(open));if(open)$('featureColorsEnabled').focus();}
$('colorToggle').onclick=()=>setColorOpen($('colorPanel').hidden);$('closeColors').onclick=()=>{setColorOpen(false);$('colorToggle').focus();};$('featureColorsEnabled').onchange=()=>{featureSettings.enabled=$('featureColorsEnabled').checked;applyFeatureColors();saveFeatureSettings();};$('resetColors').onclick=()=>{featureSettings={enabled:true,rules:new Map()};applyFeatureColors();renderColorRules();saveFeatureSettings();};document.addEventListener('pointerdown',e=>{if(!$('colorPanel').hidden&&!$('colorPanel').contains(e.target)&&!$('colorToggle').contains(e.target))setColorOpen(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('colorPanel').hidden){setColorOpen(false);$('colorToggle').focus();}});

$('navMode').onchange=e=>changeNavMode(e.target.value);$('allGroups').onclick=()=>chooseNav(null);renderGroups();for(const id of ['prevGroup','prevGroupFoot'])$(id).onclick=()=>stepGroup(-1);for(const id of ['nextGroup','nextGroupFoot'])$(id).onclick=()=>stepGroup(1);for(const id of Object.values(filterFields))$(id).onchange=filterChanged;$('resetFilters').onclick=()=>{filters={};refreshFilterControls();filterChanged();};$('prevPage').onclick=()=>{page--;renderTable();$('tablewrap').scrollTop=0;};$('nextPage').onclick=()=>{page++;renderTable();$('tablewrap').scrollTop=0;};$('pageSize').onchange=()=>{page=0;renderTable();$('tablewrap').scrollTop=0;};

// A single local workspace. Writes are atomic and retain the original TXT representation.
const DB_NAME='eduproject:eduplan', STORE='workspace', RECORD='current';
let db=null,storageInitialized=false,workspaceSaved=false,workspaceChanged=false,pendingWrites=0,theme='light',lastSaved=null,writeVersion=0;
try{theme=localStorage.getItem('eduproject:eduplan:theme')==='dark'?'dark':'light';}catch{}
function darkFeatureColor(hex){const base=[28,38,49];return '#'+hex.slice(1).match(/../g).map((v,i)=>Math.round(base[i]*.73+parseInt(v,16)*.27).toString(16).padStart(2,'0')).join('');}
function setTheme(value){theme=value==='dark'?'dark':'light';document.documentElement.dataset.theme=theme;const b=$('themeToggle'),dark=theme==='dark';b.title=dark?'Светлая тема':'Тёмная тема';b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(dark));b.innerHTML=dark?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></svg>':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15Z"/></svg>';applyFeatureColors();try{localStorage.setItem('eduproject:eduplan:theme',theme);}catch{} }
function storageStatus(kind,message){$('storageIndicator').dataset.state=kind;$('storageStatus').textContent='IndexedDB: '+message;$('storageDetail').textContent=message;$('storageFile').textContent=state?'План: '+fileName+' · '+state.groups.length+' групп':'План не загружен';$('saveStorage').disabled=!db||!storageInitialized;$('deleteStorage').disabled=!db||!storageInitialized||!state;}
function setStorageOpen(open){if(open){setClearOpen(false);setSumOpen(false);setColorOpen(false);}$('storagePanel').hidden=!open;$('storageToggle').setAttribute('aria-expanded',String(open));}
function openDatabase(){return new Promise((resolve,reject)=>{let r;try{r=indexedDB.open(DB_NAME,1);}catch(e){reject(e);return;}r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE);};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('База заблокирована другой вкладкой'));});}
function readWorkspace(){return new Promise((resolve,reject)=>{const t=db.transaction(STORE,'readonly'),r=t.objectStore(STORE).get(RECORD);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function snapshot(){return {version:1,weekCount:45,savedAt:Date.now(),theme,calendars:{records:graphRecords,bindings:[...graphBindings]},colors:{enabled:featureSettings.enabled,rules:[...featureSettings.rules]},view:{current,navMode,navValue,filters,page,search:$('search').value,pageSize:$('pageSize').value,collapsed:$('layout').classList.contains('collapsed'),sumScope:$('sumScope').value,sumFrom:$('sumFrom').value,sumTo:$('sumTo').value,showRowSums:$('showRowSums').checked,showColSums:$('showColSums').checked},plan:state?{text:serialize(state.lines),original,fileName,enc,bom,warnings:state.groups.map(g=>[g.header,[...g.warnings]]),history:history.map(h=>({old:h.old,prev:h.prev.map(([g,w])=>[g.header,[...w]])}))}:null};}
function persistWorkspace(explicit=false){
  if(!explicit)return Promise.resolve(false); // No background writes: only explicit save/delete.
  if(!storageInitialized||!db){storageStatus('error','недоступно — экспортируйте TXT');return Promise.resolve(false);}
  if(pendingWrites)return Promise.resolve(false);
  const data=snapshot(),capturedText=data.plan?.text??'',capturedState=state,capturedRevision=workspaceRevision;
  if(data.plan)data.plan.original=capturedText;
  const version=++writeVersion;pendingWrites++;storageStatus('pending','сохранение…');refreshDirtyUI();
  return new Promise(resolve=>{let t;function fail(){pendingWrites--;storageStatus('error','ошибка записи — экспортируйте TXT');refreshDirtyUI();resolve(false);}
    try{t=db.transaction(STORE,'readwrite');t.objectStore(STORE).put(data,RECORD);t.oncomplete=()=>{pendingWrites--;if(version===writeVersion){workspaceSaved=true;workspaceChanged=workspaceRevision!==capturedRevision;lastSaved=data.savedAt;if(state===capturedState&&state){original=capturedText;resetBaseline(capturedText);}storageStatus('ok','сохранено в '+new Date(lastSaved).toLocaleTimeString('ru-RU'));if(state)refreshDirtyCells();else refreshDirtyUI();}resolve(true);};t.onabort=fail;}catch(e){fail();}
  });
}
function restoreWorkspace(record){if(!record||record.version!==1)return;const v=record.view||{};graphRecords=Array.isArray(record.calendars?.records)?record.calendars.records:[];graphBindings=new Map(Array.isArray(record.calendars?.bindings)?record.calendars.bindings:[]);if(record.colors&&Array.isArray(record.colors.rules)){featureSettings={enabled:record.colors.enabled!==false,rules:new Map(record.colors.rules.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&/^#[0-9a-f]{6}$/i.test(x[1]?.color||'')))};}setTheme(record.theme);if(v.collapsed&&!$('layout').classList.contains('collapsed'))$('toggleGroups').click();for(const id of ['pageSize','sumScope','sumFrom','sumTo'])if(v[id]!=null)$(id).value=id==='sumTo'&&Number(v[id])===30&&record.weekCount!==45?45:v[id];for(const id of ['showRowSums','showColSums'])if(typeof v[id]==='boolean')$(id).checked=v[id];if(!sumRange()){const [a,b]=periodBounds(viewPeriod);$('sumFrom').value=a+1;$('sumTo').value=b+1;}if(!record.plan)return;const p=record.plan,parsed=parse(p.text);if(!parsed.groups.length||!parsed.groups.some(g=>g.rows.length))throw Error('Сохранённый план не распознан');state=parsed;original=p.text;resetBaseline(p.text);fileName=p.fileName;enc=p.enc;bom=p.bom;owners=new Map();const headers=new Map();for(const g of state.groups){headers.set(g.header,g);for(const i of [...g.rows,...g.totals])owners.set(i,g);}for(const [i,w] of p.warnings||[])if(headers.has(i))headers.get(i).warnings=new Set(w);history=(p.history||[]).map(h=>({old:h.old,prev:h.prev.filter(([i])=>headers.has(i)).map(([i,w])=>[headers.get(i),new Set(w)])}));navMode=['group','teacher','room'].includes(v.navMode)?v.navMode:'group';navValue=navMode!=='group'&&typeof v.navValue==='string'?v.navValue:null;current=navMode==='group'?(Number.isInteger(v.current)&&v.current>=-1&&v.current<state.groups.length?v.current:0):-1;if(navValue!==null&&!navEntries().some(x=>x.id===navValue))navValue=null;filters=v.filters||{};page=Number.isInteger(v.page)&&v.page>=0?v.page:0;$('search').value=v.search||'';render();status('План восстановлен из IndexedDB.');}
async function initializeStorage(){setTheme(theme);$('importBtn').disabled=true;$('emptyImport').disabled=true;try{db=await openDatabase();db.onversionchange=()=>{db.close();db=null;workspaceSaved=false;storageStatus('error','соединение закрыто — обновите страницу');};const record=await readWorkspace();restoreWorkspace(record);lastSaved=record?.savedAt||null;workspaceSaved=!!record;workspaceChanged=false;storageInitialized=true;refreshDirtyUI();storageStatus('ok',lastSaved?'восстановлено · '+new Date(lastSaved).toLocaleString('ru-RU'):'готово к работе');}catch(e){storageInitialized=true;db?.close();db=null;storageStatus('error','недоступно — используйте экспорт TXT');status('IndexedDB недоступна: '+e.message,true);}finally{$('importBtn').disabled=false;$('emptyImport').disabled=false;}}
$('storageToggle').onclick=()=>setStorageOpen($('storagePanel').hidden);$('closeStorage').onclick=()=>setStorageOpen(false);$('themeToggle').onclick=()=>{setTheme(theme==='dark'?'light':'dark');markWorkspaceChanged();};$('saveStorage').onclick=()=>savePlan();$('deleteStorage').onclick=async()=>{if(!state||!db||pendingWrites||!confirm('Удалить текущий план из IndexedDB и закрыть его? Экспортируйте TXT заранее, если нужна копия. Настройки оформления сохранятся.'))return;const oldState=state,oldBindings=graphBindings;state=null;graphBindings=new Map();const ok=await persistWorkspace(true);if(ok){history=[];location.reload();}else{state=oldState;graphBindings=oldBindings;storageStatus('error','удаление не выполнено');}};
document.addEventListener('pointerdown',e=>{if(!$('storagePanel').hidden&&!$('storagePanel').contains(e.target)&&!$('storageToggle').contains(e.target)&&!$('modal').open)setStorageOpen(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('storagePanel').hidden)setStorageOpen(false);});
for(const id of ['pageSize','sumScope','sumFrom','sumTo','showRowSums','showColSums',...Object.values(filterFields)])$(id).addEventListener('change',()=>persistWorkspace());for(const id of ['toggleGroups','prevPage','nextPage','resetFilters'])$(id).addEventListener('click',()=>persistWorkspace());$('search').addEventListener('change',()=>persistWorkspace());

/* EduGraph calendar constraints: independent of the TXT format. */
let graphRecords=[],graphBindings=new Map(),graphImporting=false;
function parseGraphJSON(text) {
  const d=JSON.parse(text.replace(/^\uFEFF/,''));
  if(!d||d.version!==1||!['academic-calendar','academic-calendar-library'].includes(d.format))throw Error('Ожидается экспорт EduGraph версии 1');
  const records=d.format==='academic-calendar'?[d.record]:d.records;
  if(!Array.isArray(records)||!records.length||records.length>1000)throw Error('Некорректное количество графиков');
  return records.map((r,j)=>{
    if(!r||!Array.isArray(r.legend)||r.legend.length>24||!Number.isInteger(r.year)||r.year<1900||r.year>9998||!Array.isArray(r.courses)||r.courses.length<1||r.courses.length>6)throw Error('Некорректный график №'+(j+1));
    const known=new Set(['']);
    const legend=r.legend.map(v=>{
      if(!v||typeof v.code!=='string'||!v.code.trim()||v.code!==v.code.trim()||v.code.length>6||known.has(v.code)||typeof v.name!=='string'||!v.name.trim()||v.name.length>100)throw Error('Некорректное обозначение в графике №'+(j+1));
      known.add(v.code);return {code:v.code,name:v.name,color:/^#[0-9a-f]{6}$/i.test(v.color||'')?v.color:graphDefaultColor(v.code)};
    });
    const courses=r.courses.map(c=>{
      if(!Array.isArray(c)||c.length!==52)throw Error('Каждый курс должен содержать 52 недели');
      return c.map(w=>{const parts=typeof w==='string'?Array(6).fill(w):w;if(!Array.isArray(parts)||parts.length!==6||parts.some(k=>typeof k!=='string'||!known.has(k)))throw Error('Неизвестный код или неверное дробление недели');return [...parts];});
    });
    return {name:String(r.name||'График').slice(0,150),group:String(r.group||'').slice(0,100),year:r.year,legend,courses};
  });
}
function graphAvailability(record,binding,w,kind) {
  const parts=record.courses[binding.course-1]?.[binding.start-1+w]||[];
  const codes=kind==='practice'?binding.practice:kind==='total'?[...binding.theory,...binding.practice]:binding.theory;
  const count=parts.filter(p=>p&&codes.includes(p)).length;
  return {allowed:count>0,partial:count>0&&count<6,count,parts,calendarWeek:binding.start+w};
}

function graphDefaultColor(code){return ({'У':'#e4f2ff','П':'#fce9c7','Э':'#eadff6','К':'#e1efda','Г':'#f9dce0','=':'#e3e7ed'})[code]||'#e3e7ed';}
function graphWeekDisplay(r,parts){
  const list=parts.length?parts:Array(6).fill('');
  const colors=list.map(code=>{const color=r.legend.find(v=>v.code===code)?.color;return /^#[0-9a-f]{6}$/i.test(color||'')?color:graphDefaultColor(code);});
  const counts=new Map();for(const code of list)counts.set(code,(counts.get(code)||0)+1);
  const title=[...counts].map(([code,n])=>(code?(r.legend.find(v=>v.code===code)?.name||'Неизвестный период'):'Период не задан')+(n<6?' ('+n+'/6)':'')).join('; ');
  return {colors,title,background:colors.every(x=>x===colors[0])?colors[0]:'linear-gradient(90deg, '+colors.map((color,i)=>color+' '+(i*100/6)+'% '+((i+1)*100/6)+'%').join(', ')+')'};
}
function decorateWeekHeader(th,w,r,b){
  const parts=r.courses[b.course-1]?.[b.start-1+w]||[];
  const d=graphWeekDisplay(r,parts),number=document.createElement('span');
  number.className='week-number';number.textContent=String(w+1);number.style.background=d.background;
  number.style.borderColor=d.colors[0];number.style.color='#17283a';
  number.title='Неделя '+(w+1)+' · '+d.title;th.title=number.title;th.setAttribute('aria-label',number.title);
  th.replaceChildren(number);th.classList.add('has-graph-week');
}

function graphRecord(id){return graphRecords.find(r=>r.id===id);}
function graphKind(i,total=false){if(total)return 'total';const f=field(line(i),'feature').trim(),d=field(line(i),'disc').trim();return /^(?:УП|ПП|ПРАКТИКА)(?:[.\s-]|$)/iu.test(f)||/^(?:УП|ПП)(?:[.\s-]|\d|$)|^(?:Учебная|Производственная)\s+практика/iu.test(d)?'practice':'theory';}
function graphForGroup(g,w,kind){const b=g&&graphBindings.get(g.header),r=b&&graphRecord(b.id);if(!r)return null;const a=graphAvailability(r,b,w,kind),names=graphWeekDisplay(r,a.parts).title;return {...a,label:'EduGraph · курс '+b.course+' · неделя '+a.calendarWeek+': '+(a.parts.length?names:'вне графика')+' · доступно частей '+a.count+'/6'};}
function graphRule(i,w,total=false){return graphForGroup(owners.get(i),w,graphKind(i,total));}
function graphPositive(v){return /^\d+$/.test(v)&&Number(v)>0;}
function graphCellState(td,inp,i,w,total){
  const a=graphRule(i,w,total),conflict=!!a&&!a.allowed&&graphPositive(week(line(i),w));
  td.classList.toggle('graph-locked',!!a&&!a.allowed);
  td.classList.toggle('graph-partial',!!a&&a.partial);
  td.classList.toggle('graph-conflict',conflict);
  inp.readOnly=true;inp.tabIndex=-1;
  if(a){inp.title=a.label+(conflict?' · конфликт: разрешено только удалить значение':a.allowed?'':' · заполнение запрещено');td.title=inp.title;}
  else{inp.removeAttribute('title');td.removeAttribute('title');}
  if(conflict)inp.setAttribute('aria-invalid','true');else inp.removeAttribute('aria-invalid');
}
function graphConflictCount(){let count=0;if(!state)return count;for(const g of state.groups){if(!graphBindings.has(g.header))continue;for(const i of [...g.rows,...g.totals])for(let w=0;w<N;w++)if(graphPositive(week(line(i),w))&&graphRule(i,w,g.totals.includes(i))?.allowed===false)count++;}return count;}
function refreshGraphDisplay(){
  const g=active(),b=g&&graphBindings.get(g.header),r=b&&graphRecord(b.id);
  if(g&&r){[...$('thead').querySelectorAll('th.num')].forEach(th=>decorateWeekHeader(th,Number(th.dataset.week),r,b));}
  else if(state&&allMode()){const relevant=[...new Set(viewRows().map(i=>owners.get(i)))];[...$('thead').querySelectorAll('th.num')].forEach(th=>{const w=Number(th.dataset.week),linked=relevant.map(group=>({group,b:graphBindings.get(group.header)})).filter(x=>x.b&&graphRecord(x.b.id));if(!linked.length)return;const displays=linked.map(x=>{const r=graphRecord(x.b.id);return {...x,r,d:graphWeekDisplay(r,r.courses[x.b.course-1]?.[x.b.start-1+w]||[])};});if(linked.length===relevant.length&&displays.every(x=>x.d.title===displays[0].d.title&&x.d.background===displays[0].d.background)){decorateWeekHeader(th,w,displays[0].r,displays[0].b);}else{th.title=displays.map(x=>x.group.name+': '+x.d.title).join('\n')+(linked.length<relevant.length?'\nОстальные группы: график не привязан':'');th.setAttribute('aria-label','Неделя '+(w+1)+' · различные графики групп');}});}
  const linked=state?state.groups.filter(g=>graphBindings.has(g.header)).length:0;
  $('graphInfo').textContent=r?'График: '+r.name+' · курс '+b.course+' · с недели '+b.start:linked?'Графики: '+linked+' групп привязано':'Графики: нет привязки';
  $('graphToggle').classList.toggle('graph-active',linked>0);
  $('graphToggle').title='Календарные графики EduGraph · '+linked+' групп привязано';
  refreshIssueBanner();
}
function graphSelect(options,value){const s=document.createElement('select');for(const [v,t] of options){const o=document.createElement('option');o.value=String(v);o.textContent=t;s.append(o);}if(value!=null)s.value=String(value);return s;}
function graphLabel(text,el){const l=document.createElement('label');l.textContent=text;l.append(el);return l;}
function graphButton(text,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;}
function normalizeGraphGroup(v){return String(v||'').toLocaleLowerCase('ru').replace(/[\s\-–—]/g,'');}
function openGraphDialog(preferredHeader,preferredRecord){
  if(!storageInitialized){status('Дождитесь подключения хранилища.',true);return;}
  if($('modal').open)return;
  const box=document.createElement('div');box.className='graph-settings';
  const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.multiple=true;
  const importRow=document.createElement('div');importRow.append(graphLabel('Импорт JSON из EduGraph (один график или библиотека)',file));
  const msg=paragraph('Файлы сохраняются локально. Привязка не изменяет исходные часы и TXT.');
  const groups=state?.groups||[];
  const group=graphSelect(groups.map(g=>[g.header,g.name+(graphBindings.has(g.header)?' · привязан':'')]),preferredHeader??active()?.header??groups[0]?.header);
  const records=graphSelect(graphRecords.map(r=>[r.id,r.name+(r.group?' · '+r.group:'')+' · '+r.year]));
  const course=graphSelect([]),start=document.createElement('input');start.type='number';start.min='1';start.max='52';start.value='1';
  const codeBox=document.createElement('div');codeBox.className='graph-code-box';
  const preview=paragraph(''),detail=paragraph('');
  const apply=graphButton('Применить к группе',()=>{
    const r=graphRecord(records.value),g=groups.find(g=>String(g.header)===group.value);
    const b=readBinding();if(!g||!r||!b){msg.textContent='Выберите группу, график, курс, начальную неделю и хотя бы одно разрешённое обозначение.';return;}
    graphBindings.set(g.header,b);markWorkspaceChanged();$('modal').close();renderTable();stats();persistWorkspace();
    const conflicts=graphConflictCount();status('График привязан: '+g.name+(conflicts?' · конфликтных ячеек: '+conflicts+' (данные сохранены)':''),conflicts>0);
  });
  const remove=graphButton('Снять ограничения группы',()=>{
    const g=groups.find(g=>String(g.header)===group.value);if(!g)return;
    graphBindings.delete(g.header);markWorkspaceChanged();$('modal').close();renderTable();stats();persistWorkspace();status('Ограничения сняты: '+g.name);
  });
  const deleteRecord=graphButton('Удалить график из библиотеки',()=>{
    const r=graphRecord(records.value);if(!r)return;
    if([...graphBindings.values()].some(b=>b.id===r.id)){msg.textContent='Сначала снимите все привязки этого графика.';return;}
    if(!confirm('Удалить локальную копию графика «'+r.name+'»?'))return;
    graphRecords=graphRecords.filter(x=>x.id!==r.id);markWorkspaceChanged();$('modal').close();openGraphDialog(Number(group.value));
  });
  let theory=[],practice=[];
  function readBinding(){
    const r=graphRecord(records.value),c=Number(course.value),s=Number(start.value);
    if(!r||!Number.isInteger(c)||c<1||c>r.courses.length||!Number.isInteger(s)||s<1||s>52)return null;
    const t=theory.filter(x=>x.checked).map(x=>x.value),p=practice.filter(x=>x.checked).map(x=>x.value);
    return t.length||p.length?{id:r.id,course:c,start:s,theory:t,practice:p}:null;
  }
  function updatePreview(){
    const b=readBinding(),r=graphRecord(records.value);apply.disabled=!groups.length||!b;
    remove.disabled=!graphBindings.has(Number(group.value));deleteRecord.disabled=!r;
    if(!b){preview.textContent='Нет выбранного графика или разрешённых кодов.';detail.textContent='';return;}
    const ts=Array.from({length:N},(_,w)=>graphAvailability(r,b,w,'theory'));
    const ps=Array.from({length:N},(_,w)=>graphAvailability(r,b,w,'practice'));
    preview.textContent='Из 45 столбцов: обычные дисциплины — '+ts.filter(a=>a.allowed).length+'; практики — '+ps.filter(a=>a.allowed).length+'. Столбец 1 = неделя '+b.start+' EduGraph.';
    detail.replaceChildren();detail.className='graph-preview-weeks fixed-graph-preview';const table=document.createElement('table'),head=document.createElement('thead'),row=document.createElement('tr');table.className='fixed-graph-table';ts.forEach((a,i)=>{const th=document.createElement('th'),item=document.createElement('span'),d=graphWeekDisplay(r,a.parts);th.className='fixed-graph-week';item.className='week-number';item.textContent=String(i+1);item.style.background=d.background;item.style.borderColor=d.colors[0];item.style.color='#17283a';item.title='Неделя '+(i+1)+' · '+d.title;item.setAttribute('aria-label',item.title);th.append(item);row.append(th);});fixedCalendarHeader(head,row,Array.from({length:N},(_,w)=>w),'th.fixed-graph-week');table.append(head);detail.append(table);
  }
  function setRecord(saved){
    const r=graphRecord(records.value);course.replaceChildren();
    if(r)for(let i=1;i<=r.courses.length;i++){const o=document.createElement('option');o.value=String(i);o.textContent=String(i);course.append(o);}
    if(saved&&r&&saved.id===r.id){course.value=String(saved.course);start.value=String(saved.start);}else{start.value='1';}
    codeBox.replaceChildren();theory=[];practice=[];
    for(const [kind,title,arr] of [['theory','Обычные дисциплины',theory],['practice','Учебная / производственная практика',practice]]){
      const section=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=title;section.append(legend);
      for(const v of r?.legend||[]){const c=document.createElement('input');c.type='checkbox';c.value=v.code;c.checked=saved&&r&&saved.id===r.id?saved[kind].includes(v.code):kind==='theory'?(v.code==='У'||/теоретическ.*обучен/iu.test(v.name)):(v.code==='П'||/практик/iu.test(v.name));c.onchange=updatePreview;arr.push(c);const l=document.createElement('label');l.append(c,document.createTextNode(' '+v.code+' — '+v.name));section.append(l);}codeBox.append(section);
    }updatePreview();
  }
  function selectGroup(prefer){
    const g=groups.find(g=>String(g.header)===group.value),saved=g&&graphBindings.get(g.header);
    if(prefer&&graphRecord(prefer))records.value=prefer;
    else if(saved&&graphRecord(saved.id))records.value=saved.id;
    else{const match=graphRecords.filter(r=>r.group&&normalizeGraphGroup(r.group)===normalizeGraphGroup(g?.name));records.value=match.length===1?match[0].id:(graphRecords[0]?.id||'');}
    setRecord(saved);
  }
  group.onchange=()=>selectGroup();records.onchange=()=>setRecord(graphBindings.get(Number(group.value)));course.onchange=updatePreview;start.oninput=updatePreview;
  file.onchange=async()=>{const files=[...file.files];if(!files.length)return;try{const ids=await importGraphFiles(files);$('modal').close();openGraphDialog(group.value===''?undefined:Number(group.value),ids[0]);status('Импортировано графиков: '+ids.length);}catch(e){msg.textContent='Ошибка импорта: '+e.message;}finally{file.value='';}};
  box.append(importRow,msg,graphLabel('Группа учебного плана',group),graphLabel('Календарный график',records),graphLabel('Курс графика',course),graphLabel('Неделя EduGraph для первого столбца EduPlan',start),codeBox,preview,detail,paragraph('Если неделя разделена, заполнение доступно при наличии хотя бы одной разрешённой части. Часы за часть недели не рассчитываются. Уже заполненные запрещённые ячейки отмечаются как конфликт и могут быть очищены.'),apply,remove,deleteRecord);
  selectGroup(preferredRecord);modal('Календарные графики EduGraph',box);
}
async function importGraphFiles(files){
  if(graphImporting)throw Error('Импорт уже выполняется');graphImporting=true;
  try{
    if(files.reduce((n,f)=>n+f.size,0)>20*1024*1024)throw Error('Общий размер файлов не должен превышать 20 МБ');
    const incoming=[];
    for(const file of files){try{incoming.push(...parseGraphJSON(await file.text()));}catch(e){throw Error(file.name+': '+e.message);}}
    if(graphRecords.length+incoming.length>1000)throw Error('Не более 1000 графиков в библиотеке');
    const ids=[];for(const r of incoming){const existing=graphRecords.find(x=>JSON.stringify({...x,id:undefined})===JSON.stringify(r));if(existing){ids.push(existing.id);continue;}let id;do{id='g'+Date.now().toString(36)+Math.random().toString(36).slice(2);}while(graphRecord(id));graphRecords.push({...r,id});ids.push(id);}
    markWorkspaceChanged();return ids;
  }finally{graphImporting=false;}
}
async function routeImportFiles(files){
  if(!files.length)return;
  if($('modal').open||$('issuesDialog').open)return status('Закройте открытое окно перед импортом.',true);
  try{
    if(files.length===1){
      const f=files[0];
      if(!/\.json$/i.test(f.name))return load(f);
      const d=JSON.parse((await f.text()).replace(/^\uFEFF/,''));
      if(d?.format==='eduplan-structured-plan')return load(f);
      if(['academic-calendar','academic-calendar-library'].includes(d?.format))return dropGraphFiles(files);
      throw Error('Неизвестный формат JSON. Ожидается учебный план EduPlan или календарный график EduGraph.');
    }
    if(!files.every(f=>/\.json$/i.test(f.name)))throw Error('Выберите один учебный план TXT/JSON либо несколько графиков EduGraph.');
    for(const f of files){const d=JSON.parse((await f.text()).replace(/^\uFEFF/,''));if(!['academic-calendar','academic-calendar-library'].includes(d?.format))throw Error('Учебный план импортируется отдельно от других файлов.');}
    return dropGraphFiles(files);
  }catch(e){status(e.message,true);}
}
async function dropGraphFiles(files){if(!storageInitialized)return status('Хранилище ещё подключается.',true);if($('modal').open)return status('Закройте открытое окно перед импортом.',true);try{const ids=await importGraphFiles(files);openGraphDialog(undefined,ids[0]);status('Импортировано графиков: '+ids.length);}catch(e){status(e.message,true);}}
$('graphToggle').onclick=()=>openGraphDialog();


/* Spreadsheet selection and direct typing. All inputs are display-only. */
let gridRows=[],gridIndex=new Map(),gridAnchor=null,gridActive=null,gridTyping=null,gridDrag=null,painted=new Set(),workspaceRevision=0;
function markWorkspaceChanged(){workspaceChanged=true;workspaceRevision++;refreshDirtyUI();}
function cellId(i,k){return i+':'+k;}
function cellRef(td){return td?cellId(Number(td.closest('tr').dataset.line),td.dataset.gridKey):null;}
function rebuildGrid(){
  gridRows=[...$('tbody').rows].map(tr=>[...tr.querySelectorAll('td[data-grid-key]')]).filter(row=>row.length);
  gridIndex=new Map();gridRows.forEach((row,y)=>row.forEach((td,x)=>gridIndex.set(cellRef(td),{td,x,y,i:Number(td.closest('tr').dataset.line),k:td.dataset.gridKey})));
  painted.clear();if(!gridIndex.has(gridActive)){gridActive=null;gridAnchor=null;}if(!gridIndex.has(gridAnchor))gridAnchor=gridActive;paintGrid();
}
function rangeCells(){const a=gridIndex.get(gridAnchor),b=gridIndex.get(gridActive);if(!a||!b)return [];const out=[];for(let y=Math.min(a.y,b.y);y<=Math.max(a.y,b.y);y++)for(let x=Math.min(a.x,b.x);x<=Math.max(a.x,b.x);x++){const td=gridRows[y]?.[x];if(td)out.push(gridIndex.get(cellRef(td)));}return out;}
function paintGrid(){
  for(const td of painted){td.classList.remove('grid-range','grid-active');td.removeAttribute('aria-selected');}
  painted=new Set();for(const cell of rangeCells()){cell.td.classList.add('grid-range');cell.td.setAttribute('aria-selected','true');painted.add(cell.td);}
  const cell=gridIndex.get(gridActive);if(cell)cell.td.classList.add('grid-active');
  $('copyGrid').disabled=!state||!cell;$('pasteGrid').disabled=!state||!cell;
}
function pickGrid(id,extend=false,scroll=false){
  if(!gridIndex.has(id))return;
  if(!extend||!gridIndex.has(gridAnchor))gridAnchor=id;gridActive=id;paintGrid();
  if(scroll)gridIndex.get(id).td.scrollIntoView({block:'nearest',inline:'nearest'});
}
function cellAllowed(cell){return !/^\d+$/.test(cell.k)||graphRule(cell.i,Number(cell.k),owners.get(cell.i).totals.includes(cell.i))?.allowed!==false;}
function applyGridEdits(cells,value,clear=false,report=status){
  if(!state||!cells.length)return true;
  let staged;
  try{staged=stageGridEdits(cells,value,clear,line,i=>owners.get(i),cellAllowed);}
  catch(e){report((typeof value==='function'?'Вставка отменена: ':'')+e.message,true);return false;}
  const {changes,groups,skipped,changed}=staged;
  if(changes.size){transaction([...changes],[...groups]);if(cells.some(cell=>cell.k==='teacher'||cell.k==='room'))renderGroups();if(allMode()&&cells.some(cell=>cell.k in filterFields)){selected=new Set([...selected].filter(i=>matches(i)));refreshFilterControls();renderTable();}else if(changes.size<=20){for(const i of changes.keys())refreshGridRow(i);refreshDirtyCells();updateSums();applyFeatureColors();if(!$('colorPanel').hidden)renderColorRules();}else renderTable();stats();report((clear?'Очищено ячеек: '+changed:typeof value==='function'?'Вставлено ячеек: '+changed:'Изменение принято')+' · не сохранено'+(skipped?' · итоговые названия пропущены':''));}
  else if(clear)report(skipped?'Итоговые названия не очищаются.':'Выбранные ячейки уже пусты.');
  return true;
}
function refreshGridRow(i){
  const first=gridIndex.get(cellId(i,'disc'));if(!first)return;
  const tr=first.td.closest('tr'),g=owners.get(i),total=g.totals.includes(i);
  for(const td of tr.querySelectorAll('td[data-grid-key]')){
    const k=td.dataset.gridKey,inp=td.querySelector('input');inp.value=gridValue(line(i),k);
    if(/^\d+$/.test(k)){mark(inp,inp.value);graphCellState(td,inp,i,Number(k),total);}
  }
  refreshSemesterCells(tr,i);
}
function drawTyping(){
  const cell=gridIndex.get(gridTyping?.id);if(!cell)return;
  cell.td.querySelector('input').value=gridTyping.text;cell.td.classList.add('grid-pending');refreshDirtyUI();
}
function cancelGridTyping(){
  if(!gridTyping)return;const cell=gridIndex.get(gridTyping.id);gridTyping=null;
  if(cell){cell.td.querySelector('input').value=gridValue(line(cell.i),cell.k);cell.td.classList.remove('grid-pending');}
  refreshDirtyUI();
}
function commitGridTyping(){
  if(!gridTyping)return true;
  const {id,text}=gridTyping,cell=gridIndex.get(id);cancelGridTyping();
  return !cell||applyGridEdits([cell],text);
}
function typeGrid(char,replace=false){
  const cell=gridIndex.get(gridActive);if(!cell)return;
  if(!cellAllowed(cell)&&char!=='-'&&char!=='0'){status('Заполнение запрещено календарным графиком EduGraph.',true);return;}
  const number=/^\d+$/.test(cell.k),semester=cell.k.startsWith('semester');
  if((number||semester)&&!(/^\d+$/.test(char)||number&&char==='-'))return;
  if(!gridTyping||gridTyping.id!==gridActive||replace)gridTyping={id:gridActive,text:''};
  const proposed=gridTyping.text+char,limit=gridFieldLimit(line(cell.i),cell.k);
  if(proposed.length>limit)return;
  gridTyping.text=proposed;drawTyping();
}
function moveGrid(dx,dy,extend=false,wrap=false){
  const b=gridIndex.get(gridActive);if(!b)return;
  let x=b.x+dx,y=b.y+dy;
  if(wrap){if(x<0&&y>0){y--;x=gridRows[y].length-1;}else if(x>=gridRows[y].length&&y<gridRows.length-1){y++;x=0;}}
  y=Math.max(0,Math.min(gridRows.length-1,y));x=Math.max(0,Math.min(gridRows[y].length-1,x));
  pickGrid(cellRef(gridRows[y][x]),extend,true);
}
async function savePlan(){
  if((!state&&!workspaceChanged)||pendingWrites||!commitGridTyping())return;
  const ok=await persistWorkspace(true);
  if(ok)status(dirty()?'Сохранена предыдущая версия. Есть более новые несохранённые изменения.':'Изменения сохранены в IndexedDB.');
  else status('Не удалось сохранить. Изменения остались в редакторе; можно экспортировать TXT.',true);
}
const wrap=$('tablewrap');
wrap.addEventListener('pointerdown',e=>{
  const td=e.target.closest('td[data-grid-key]');if(!td||e.button!==0)return;
  e.preventDefault();const id=cellRef(td);if(!commitGridTyping())return;
  pickGrid(id,e.shiftKey);wrap.focus({preventScroll:true});gridDrag={pointerId:e.pointerId};
});
document.addEventListener('pointermove',e=>{
  if(!gridDrag||e.pointerId!==gridDrag.pointerId)return;
  if(e.pointerType==='mouse'&&!(e.buttons&1)){gridDrag=null;return;}
  const td=document.elementFromPoint(e.clientX,e.clientY)?.closest('td[data-grid-key]');
  if(td&&wrap.contains(td))pickGrid(cellRef(td),true);
});
for(const event of ['pointerup','pointercancel'])document.addEventListener(event,e=>{if(gridDrag?.pointerId===e.pointerId)gridDrag=null;});
document.addEventListener('pointerdown',e=>{if(gridTyping&&!e.target.closest('td[data-grid-key],#undo,#copyGrid,#pasteGrid'))commitGridTyping();},true);
for(const id of ['undo','copyGrid','pasteGrid'])$(id).addEventListener('pointerdown',e=>{if(e.button===0)e.preventDefault();});
wrap.addEventListener('focusout',e=>{if(!wrap.contains(e.relatedTarget))commitGridTyping();});
wrap.addEventListener('keydown',e=>{
  if(e.target!==wrap||!state||!gridRows.length)return;
  if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
  if(!gridIndex.has(gridActive))pickGrid(cellRef(gridRows[0][0]));
  const key=e.key;
  if(key==='Escape'){e.preventDefault();cancelGridTyping();gridAnchor=gridActive;paintGrid();return;}
  if(key==='Delete'||key==='Backspace'){
    e.preventDefault();if(key==='Backspace'&&gridTyping){gridTyping.text=gridTyping.text.slice(0,-1);drawTyping();return;}
    cancelGridTyping();applyGridEdits(rangeCells(),'',true);return;
  }
  const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1],Enter:[0,e.shiftKey?-1:1],Tab:[e.shiftKey?-1:1,0]};
  if(directions[key]){
    e.preventDefault();if(!commitGridTyping())return;const [dx,dy]=directions[key];moveGrid(dx,dy,e.shiftKey&&key.startsWith('Arrow'),key==='Tab');return;
  }
  if(key.length===1){e.preventDefault();typeGrid(key);}
});
function selectionRect(){
  const a=gridIndex.get(gridAnchor),b=gridIndex.get(gridActive);
  if(!a||!b)return null;
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x)+1,height:Math.abs(a.y-b.y)+1};
}
function copyGridText(){
  if(!state||!commitGridTyping())return null;
  const r=selectionRect();if(!r)return null;
  const rows=Array.from({length:r.height},(_,dy)=>Array.from({length:r.width},(_,dx)=>{
    const cell=gridIndex.get(cellRef(gridRows[r.y+dy][r.x+dx]));
    return gridValue(line(cell.i),cell.k);
  }));
  return {text:encodeClipboard(rows),count:r.width*r.height};
}
function pasteGridText(text){
  if(!state||!commitGridTyping())return false;
  try{
    const matrix=parseClipboard(text);
    const targets=clipboardTargets(matrix,selectionRect(),gridRows.map(row=>row.length));
    const cells=targets.map(t=>({...gridIndex.get(cellRef(gridRows[t.y][t.x])),pasteValue:t.value}));
    if(!applyGridEdits(cells,c=>c.pasteValue))return false;
    const first=cells[0],last=cells[cells.length-1],a=cellId(first.i,first.k),b=cellId(last.i,last.k);
    if(gridIndex.has(a)&&gridIndex.has(b)){gridAnchor=a;gridActive=b;paintGrid();}
    wrap.focus({preventScroll:true});
    return true;
  }catch(e){status(e.message,true);return false;}
}
function gridHasFocus(){const el=document.activeElement;return el===wrap||!!el?.matches('input[readonly]')&&wrap.contains(el);}
wrap.addEventListener('copy',e=>{
  if(!gridHasFocus()||!e.clipboardData)return;
  e.preventDefault();const copied=copyGridText();if(!copied)return;
  e.clipboardData.setData('text/plain',copied.text);status('Скопировано ячеек: '+copied.count);
});
wrap.addEventListener('paste',e=>{
  if(!gridHasFocus()||!e.clipboardData||!Array.from(e.clipboardData.types).includes('text/plain'))return;
  e.preventDefault();pasteGridText(e.clipboardData.getData('text/plain'));
});
$('copyGrid').onclick=async()=>{
  const copied=copyGridText();if(!copied)return;
  wrap.focus({preventScroll:true});
  try{await navigator.clipboard.writeText(copied.text);status('Скопировано ячеек: '+copied.count);}
  catch{status('Доступ к буферу обмена ограничен. Используйте Ctrl+C в таблице.',true);}
};
$('pasteGrid').onclick=async()=>{
  if(!state||!gridIndex.has(gridActive))return;
  if(!commitGridTyping())return;
  const targetState=state,targetAnchor=gridAnchor,targetActive=gridActive,targetTable=$('tbody').firstChild;
  wrap.focus({preventScroll:true});
  try{
    const value=await navigator.clipboard.readText();
    if(state!==targetState||gridAnchor!==targetAnchor||gridActive!==targetActive||$('tbody').firstChild!==targetTable){status('Выделение изменилось. Повторите вставку.',true);return;}
    if(value===''){status('Буфер обмена пуст.',true);return;}
    pasteGridText(value);
  }catch{status('Доступ к буферу обмена ограничен. Используйте Ctrl+V в таблице.',true);}
};
document.addEventListener('keydown',e=>{if(!$('issuesDialog').open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&(state||workspaceChanged)){e.preventDefault();savePlan();}});
$('saveTop').onclick=()=>savePlan();
updatePeriodControls();
{const [a,b]=periodBounds(viewPeriod);for(const [from,to] of [['sumFrom','sumTo'],['from','to']]){$(from).value=a+1;$(to).value=b+1;}}
$('periodSwitch').addEventListener('click',e=>{const button=e.target.closest('button[data-period]');if(button)setViewPeriod(button.dataset.period);});

initializeStorage();


/* Workload editor: independent selection, shared plan, validation and undo history. */
function openWorkloadPreview(i,key){
  const dialog=$('modal');
  if(!state||dialog.open||!['teacher','room'].includes(key)||!owners.get(i)?.rows.includes(i))return;
  if(!commitGridTyping())return;
  const value=field(line(i),key),initial=workloadPreviewData(state,key,value);
  if(!initial||!initial.rows.length)return;
  const box=document.createElement('section');box.className='load-preview';
  const info=document.createElement('div');info.className='load-metrics';
  const tools=document.createElement('div');tools.className='load-tools';
  const selector=document.createElement('select');selector.setAttribute('aria-label','Период нагрузки');
  for(const [v,t] of [['all','Год · 1–45'],['autumn','Осень · 1–18'],['spring','Весна · 19–45']])selector.add(new Option(t,v));
  selector.value=viewPeriod==='year'?'all':viewPeriod;
  const rangeTotal=document.createElement('strong');rangeTotal.setAttribute('aria-live','polite');
  const label=document.createElement('label');label.textContent='Период: ';label.append(selector);
  const actions=document.createElement('div');actions.className='load-edit-actions';
  const wrapPreview=document.createElement('div');wrapPreview.className='load-tablewrap';wrapPreview.tabIndex=0;
  wrapPreview.setAttribute('aria-label','Редактор нагрузки: стрелки, ввод, Ctrl+C, Ctrl+V, Ctrl+Z, Delete');
  const table=document.createElement('table');table.className='load-table load-edit-table';table.setAttribute('aria-label','Редактирование нагрузки по всем группам');
  const feedback=document.createElement('div');feedback.className='load-feedback';feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  const note=paragraph('Стрелки, Tab, Enter · ввод · Ctrl+C / Ctrl+V · Ctrl+Z · Delete · Ctrl+S. Изменения общие с основным планом. Подгруппы и потоки суммируются по строкам; 1 пара = 2 часа. Группа, годовой план и расчётные итоги защищены. При изменении выбранного преподавателя или аудитории строка может выйти из текущего списка.');
  note.className='load-note';
  let rows=[],index=new Map(),anchor=null,activeCell=null,typing=null,drag=null,saving=false;
  const abort=new AbortController(),signal=abort.signal;
  const focus=()=>wrapPreview.focus({preventScroll:true});
  function report(message,error=false){feedback.textContent=message;feedback.classList.toggle('status-error',error);status(message,error);}
  function button(text,title,fn,primary=false){
    const btn=document.createElement('button');btn.type='button';btn.textContent=text;btn.title=title;if(primary)btn.className='primary';
    btn.addEventListener('pointerdown',e=>{if(e.button===0)e.preventDefault();},{signal});
    btn.addEventListener('click',fn,{signal});actions.append(btn);return btn;
  }
  const undoBtn=button('↶ Отменить','Ctrl+Z',undoLocal);
  const copyBtn=button('Копировать','Ctrl+C',copyLocal);
  const pasteBtn=button('Вставить','Ctrl+V',pasteLocal);
  const clearBtn=button('Очистить','Delete',clearLocal);
  const saveBtn=button('Сохранить','Ctrl+S',saveLocal,true);
  tools.append(label,actions,rangeTotal);
  function idOf(td){return cellId(Number(td.closest('tr').dataset.line),td.dataset.previewKey);}
  function rect(){
    const a=index.get(anchor),b=index.get(activeCell);if(!a||!b)return null;
    return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x)+1,height:Math.abs(a.y-b.y)+1};
  }
  function selectedCells(){
    const r=rect();if(!r)return [];
    const result=[];for(let y=r.y;y<r.y+r.height;y++)for(let x=r.x;x<r.x+r.width;x++)result.push(index.get(idOf(rows[y][x])));
    return result;
  }
  function controls(){
    const has=!!rect();copyBtn.disabled=pasteBtn.disabled=clearBtn.disabled=!has;
    undoBtn.disabled=!typing&&!history.length;saveBtn.disabled=saving||pendingWrites>0||(!dirty()&&!typing&&!workspaceChanged&&workspaceSaved);
  }
  function paint(){
    for(const td of table.querySelectorAll('.grid-range,.grid-active')){td.classList.remove('grid-range','grid-active');td.removeAttribute('aria-selected');}
    for(const c of selectedCells()){c.td.classList.add('grid-range');c.td.setAttribute('aria-selected','true');}
    index.get(activeCell)?.td.classList.add('grid-active');controls();
  }
  function pick(id,extend=false,scroll=false){
    if(!index.has(id))return;
    if(!extend||!index.has(anchor))anchor=id;activeCell=id;paint();
    if(scroll)index.get(id).td.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function rebuild(){
    rows=[...table.tBodies[0].rows].map(tr=>[...tr.querySelectorAll('td[data-preview-key]')]).filter(r=>r.length);
    index=new Map();rows.forEach((row,y)=>row.forEach((td,x)=>index.set(idOf(td),{td,x,y,i:Number(td.closest('tr').dataset.line),k:td.dataset.previewKey})));
    if(!index.has(activeCell))activeCell=null;
    if(!index.has(anchor))anchor=activeCell;
    paint();
  }
  function draw(){
    const x=wrapPreview.scrollLeft,y=wrapPreview.scrollTop;
    const data=workloadPreviewData(state,key,value),period=selector.value==='all'?'year':selector.value,shown=periodWeeks(period),semesters=periodSemesters(period);
    const [a,b]=periodBounds(period),sum=values=>values.slice(a,b+1).reduce((n,v)=>n+v,0);
    const sourceLines=data.rows.map(r=>line(r.i)),periodTotals=periodHourTotals(sourceLines,period),autumnPlan=sumPlanHours(sourceLines,'autumn'),springPlan=sumPlanHours(sourceLines,'spring');
    info.replaceChildren();
    for(const [caption,v] of [['Групп',data.groupCount],['Строк',data.rows.length],['План, ч · '+({year:'год',autumn:'осень',spring:'весна'}[period]),periodTotals.planned??'—'],['Распределено, пар',periodTotals.pairs],['Распределено, ч',periodTotals.allocated],['Осень, план, ч',autumnPlan??'—'],['Весна, план, ч',springPlan??'—']]){
      const metric=document.createElement('div'),lab=document.createElement('span'),number=document.createElement('strong');
      lab.textContent=caption;number.textContent=String(v);metric.append(lab,number);info.append(metric);
    }
    rangeTotal.textContent='За период: план '+(periodTotals.planned??'—')+' ч · распределено '+periodTotals.allocated+' ч · остаток '+(periodTotals.remaining??'—')+' ч';
    function cell(tr,tag,cls,v,title){
      const el=document.createElement(tag);el.className=cls;el.textContent=String(v??'');if(title)el.title=title;
      if(tag==='th')el.scope='col';tr.append(el);return el;
    }
    function edit(tr,r,k,cls){
      const raw=gridValue(line(r.i),k),td=cell(tr,'td',cls,raw);
      td.dataset.previewKey=k;td.setAttribute('aria-label',r.group+' · '+k+' · '+(raw||'пусто'));
      td.classList.toggle('grid-unsaved',dirtyLines.has(r.i)&&gridValue(savedLines[r.i]??line(r.i),k)!==raw);
      if(/^\d+$/.test(k)){
        const rule=graphRule(r.i,Number(k),false);
        if(rule){td.classList.toggle('graph-locked',!rule.allowed);td.classList.toggle('graph-partial',!!rule.partial);td.classList.toggle('graph-conflict',!rule.allowed&&graphPositive(raw));td.title=rule.label;}
        if(graphPositive(raw))td.classList.add('lp-filled');
      }else if(k.startsWith('semester'))td.title='Плановые часы · распределено: '+2*rowSum(r.i,k==='semester0'?0:AUTUMN,k==='semester0'?AUTUMN-1:N-1)+' ч';
      else td.title=raw;
      return td;
    }
    const head=document.createElement('thead'),hr=document.createElement('tr');
    const columns=[['lp-group','Группа'],['lp-disc','Дисциплина'],...semesters.map(s=>['lp-number',s===0?'Осень, ч':'Весна, ч']),['lp-number','План, ч ('+({year:'год',autumn:'осень',spring:'весна'}[period])+')'],['lp-number','Σ пар'],['lp-number','Σ ч'],['lp-number','Пр.']];
    for(const [cls,t] of columns)cell(hr,'th',cls,t);
    for(const w of shown)cell(hr,'th','lp-week'+(w===AUTUMN?' lp-boundary':''),w+1,'Неделя '+(w+1));
    for(const [cls,t] of [['lp-meta','Как?'],['lp-meta','Преподаватель'],['lp-meta','Особ-ти'],['lp-meta','Аудитория']])cell(hr,'th',cls,t);
    fixedCalendarHeader(head,hr,shown,'th.lp-week');
    const body=document.createElement('tbody');
    for(const r of data.rows){
      const tr=document.createElement('tr');tr.dataset.line=r.i;
      const rule=featureSettings.rules.get(r.feature);
      if(featureSettings.enabled&&rule?.enabled){const color=theme==='dark'?darkFeatureColor(rule.color):rule.color;tr.style.setProperty('--lp-row',color);tr.style.setProperty('--lp-ink',featureInk(color));}
      cell(tr,'td','lp-group',r.group);edit(tr,r,'disc','lp-disc');
      for(const s of semesters)edit(tr,r,'semester'+s,'lp-number');
      cell(tr,'td','lp-number lp-calc',periodPlanHours(line(r.i),period)??'—');
      const n=sum(r.counts);cell(tr,'td','lp-number lp-calc',n);cell(tr,'td','lp-number lp-calc',2*n);
      edit(tr,r,'flag','lp-number');fixedCalendarSpacer(tr);
      for(const w of shown)edit(tr,r,String(w),'lp-week'+(w===AUTUMN?' lp-boundary':''));
      for(const k of ['method','teacher','feature','room'])edit(tr,r,k,'lp-meta');
      body.append(tr);
    }
    if(!data.rows.length){
      const tr=document.createElement('tr'),td=cell(tr,'td','lp-empty','Нет совпадающих строк. Ctrl+Z возвращает последнее изменение.');
      td.colSpan=columns.length+shown.length+5;body.append(tr);
    }
    const foot=document.createElement('tfoot'),fr=document.createElement('tr');
    cell(fr,'td','lp-group','Σ');cell(fr,'td','lp-disc','Итого по строкам');
    for(const s of semesters)cell(fr,'td','lp-number',sumPlanHours(sourceLines,s===0?'autumn':'spring')??'—');
    cell(fr,'td','lp-number',periodTotals.planned??'—');cell(fr,'td','lp-number',sum(data.weeks));cell(fr,'td','lp-number',2*sum(data.weeks));cell(fr,'td','lp-number','');
    fixedCalendarSpacer(fr);for(const w of shown)cell(fr,'td','lp-week'+(w===AUTUMN?' lp-boundary':''),data.weeks[w]);
    for(let n=0;n<4;n++)cell(fr,'td','lp-meta','');foot.append(fr);
    table.replaceChildren(head,body,foot);rebuild();wrapPreview.scrollLeft=x;wrapPreview.scrollTop=y;
  }
  function cancelTyping(){
    if(!typing)return;
    const c=index.get(typing.id);typing=null;previewPending=false;previewPendingLine=null;
    if(c){c.td.textContent=gridValue(line(c.i),c.k);c.td.classList.remove('grid-pending');}
    refreshDirtyUI();controls();
  }
  function commitTyping(){
    if(!typing)return true;
    const c=index.get(typing.id),text=typing.text;cancelTyping();
    if(!c)return true;
    if(!applyGridEdits([c],text,false,report))return false;
    draw();return true;
  }
  function type(char){
    const c=index.get(activeCell);if(!c)return;
    const num=/^\d+$/.test(c.k),sem=c.k.startsWith('semester');
    if((num||sem)&&!(/^\d+$/.test(char)||num&&char==='-'))return;
    if(!cellAllowed(c)&&char!=='-'&&char!=='0'){report('Заполнение запрещено календарным графиком EduGraph.',true);return;}
    const limit=gridFieldLimit(line(c.i),c.k);
    if(!typing||typing.id!==activeCell)typing={id:activeCell,text:''};
    if(typing.text.length+char.length>limit)return;
    typing.text+=char;previewPending=true;previewPendingLine=c.i;c.td.textContent=typing.text;c.td.classList.add('grid-pending');refreshDirtyUI();controls();
  }
  function clearLocal(){
    cancelTyping();const cells=selectedCells();if(!cells.length)return;
    if(applyGridEdits(cells,'',true,report))draw();focus();
  }
  function undoLocal(){
    if(typing){cancelTyping();report('Текущий ввод отменён.');}
    else if(undo(false)){draw();report('Последнее действие отменено.');}
    else report('Нет действий для отмены.');
    focus();
  }
  function copyText(){
    if(!commitTyping())return null;
    const r=rect();if(!r)return null;
    const values=Array.from({length:r.height},(_,dy)=>Array.from({length:r.width},(_,dx)=>{
      const c=index.get(idOf(rows[r.y+dy][r.x+dx]));return gridValue(line(c.i),c.k);
    }));
    return {text:encodeClipboard(values),count:r.width*r.height};
  }
  function pasteText(text){
    if(!commitTyping())return false;
    try{
      const targets=clipboardTargets(parseClipboard(text),rect(),rows.map(row=>row.length));
      const cells=targets.map(t=>({...index.get(idOf(rows[t.y][t.x])),pasteValue:t.value}));
      if(!applyGridEdits(cells,c=>c.pasteValue,false,report))return false;
      const f=cells[0],l=cells[cells.length-1];anchor=cellId(f.i,f.k);activeCell=cellId(l.i,l.k);
      draw();focus();return true;
    }catch(e){report(e.message,true);return false;}
  }
  async function copyLocal(){
    const copied=copyText();if(!copied)return;focus();
    try{await navigator.clipboard.writeText(copied.text);if(!signal.aborted)report('Скопировано ячеек: '+copied.count);}
    catch{if(!signal.aborted)report('Доступ к буферу ограничен. Используйте Ctrl+C.',true);}
  }
  async function pasteLocal(){
    if(!commitTyping()||!rect())return;
    const targetState=state,a=anchor,b=activeCell,body=table.tBodies[0];focus();
    try{
      const text=await navigator.clipboard.readText();if(signal.aborted)return;
      if(state!==targetState||typing||a!==anchor||b!==activeCell||body!==table.tBodies[0]){report('Выделение изменилось. Повторите вставку.',true);return;}
      if(text===''){report('Буфер обмена пуст.',true);return;}pasteText(text);
    }catch{if(!signal.aborted)report('Доступ к буферу ограничен. Используйте Ctrl+V.',true);}
  }
  async function saveLocal(){
    if(saving||pendingWrites||!commitTyping())return;
    saving=true;controls();
    const ok=await persistWorkspace(true);saving=false;
    if(signal.aborted)return;const pending=typing;if(pending){draw();const c=index.get(pending.id);if(c){c.td.textContent=pending.text;c.td.classList.add('grid-pending');}}else draw();report(ok?(dirty()||typing?'Сохранена предыдущая версия. Есть несохранённые изменения.':'Изменения сохранены в IndexedDB.'):'Не удалось сохранить. Изменения остались в редакторе.',!ok);controls();focus();
  }
  function move(dx,dy,extend=false,tab=false){
    const c=index.get(activeCell);if(!c)return;
    let x=c.x+dx,y=c.y+dy;
    if(tab){if(x<0&&y>0){y--;x=rows[y].length-1;}else if(x>=rows[y].length&&y<rows.length-1){y++;x=0;}}
    y=Math.max(0,Math.min(rows.length-1,y));x=Math.max(0,Math.min(rows[y].length-1,x));pick(idOf(rows[y][x]),extend,true);
  }
  wrapPreview.addEventListener('pointerdown',e=>{
    const td=e.target.closest('td[data-preview-key]');if(!td||e.button!==0)return;
    e.preventDefault();const id=idOf(td);if(!commitTyping())return;
    pick(id,e.shiftKey);focus();drag=e.pointerId;
  },{signal});
  document.addEventListener('pointermove',e=>{
    if(drag!==e.pointerId)return;if(e.pointerType==='mouse'&&!(e.buttons&1)){drag=null;return;}
    const td=document.elementFromPoint(e.clientX,e.clientY)?.closest('td[data-preview-key]');if(td&&wrapPreview.contains(td))pick(idOf(td),true);
  },{signal});
  for(const name of ['pointerup','pointercancel'])document.addEventListener(name,e=>{if(drag===e.pointerId)drag=null;},{signal});
  wrapPreview.addEventListener('keydown',e=>{
    if(e.target!==wrapPreview||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    if(!rows.length)return;
    if(!index.has(activeCell))pick(idOf(rows[0][0]));
    const k=e.key;
    if(k==='Escape'){if(typing){e.preventDefault();cancelTyping();report('Текущий ввод отменён.');}return;}
    if(k==='Delete'||k==='Backspace'){e.preventDefault();if(k==='Backspace'&&typing){typing.text=typing.text.slice(0,-1);index.get(typing.id).td.textContent=typing.text;return;}clearLocal();return;}
    const dirs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1],Enter:[0,e.shiftKey?-1:1],Tab:[e.shiftKey?-1:1,0]};
    if(dirs[k]){e.preventDefault();if(!commitTyping())return;move(...dirs[k],e.shiftKey&&k.startsWith('Arrow'),k==='Tab');return;}
    if(k.length===1){e.preventDefault();type(k);}
  },{signal});
  wrapPreview.addEventListener('copy',e=>{
    if(document.activeElement!==wrapPreview||!e.clipboardData)return;
    e.preventDefault();const copied=copyText();if(copied){e.clipboardData.setData('text/plain',copied.text);report('Скопировано ячеек: '+copied.count);}
  },{signal});
  wrapPreview.addEventListener('paste',e=>{
    if(document.activeElement!==wrapPreview||!e.clipboardData||!Array.from(e.clipboardData.types).includes('text/plain'))return;
    e.preventDefault();pasteText(e.clipboardData.getData('text/plain'));
  },{signal});
  dialog.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey)||e.altKey||e.isComposing)return;
    const k=e.key.toLowerCase();
    if(k==='z'&&!e.shiftKey){e.preventDefault();e.stopPropagation();undoLocal();}
    else if(k==='s'){e.preventDefault();e.stopPropagation();saveLocal();}
  },{signal});
  let previousPeriod=selector.value;
  selector.addEventListener('change',()=>{if(!commitTyping()){selector.value=previousPeriod;draw();return;}previousPeriod=selector.value;anchor=activeCell=null;draw();wrapPreview.scrollLeft=0;focus();},{signal});
  // Closing commits a valid unfinished value. Escape first cancels unfinished typing.
  $('modalClose').addEventListener('click',e=>{if(!commitTyping()){e.preventDefault();e.stopImmediatePropagation();focus();}},{capture:true,signal});
  dialog.addEventListener('cancel',e=>{if(typing){e.preventDefault();cancelTyping();focus();}},{signal});
  dialog.addEventListener('close',()=>{abort.abort();previewPending=false;previewPendingLine=null;previewDiagnosticCommit=null;refreshDirtyUI();},{once:true,signal});
  dialog.addEventListener('drop',e=>{if(e.dataTransfer?.files.length){e.preventDefault();e.stopPropagation();report('Закройте окно нагрузки перед импортом файла.',true);}},{signal});
  wrapPreview.append(table);box.append(info,tools,wrapPreview,feedback,note);draw();
  modal((key==='teacher'?'Нагрузка преподавателя: ':'Нагрузка аудитории: ')+value,box);
  previewDiagnosticCommit=commitTyping;
  report('Выберите ячейку или диапазон для редактирования.');focus();
}
$('tablewrap').addEventListener('contextmenu',e=>{
  const td=e.target.closest('td[data-grid-key="teacher"],td[data-grid-key="room"]');
  if(!td||!state||!$('tbody').contains(td))return;
  const i=Number(td.closest('tr').dataset.line),key=td.dataset.gridKey;
  if(!owners.get(i)?.rows.includes(i))return;
  e.preventDefault();openWorkloadPreview(i,key);
});
$('tablewrap').addEventListener('keydown',e=>{
  if(e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10'))return;
  const cell=gridIndex.get(gridActive);
  if(!cell||!['teacher','room'].includes(cell.k))return;
  e.preventDefault();openWorkloadPreview(cell.i,cell.k);
});


/* Global issues list and navigation to the original editable cell. */
function currentIssues(){
  return state?collectPlanIssues(state,(i,w,total,g)=>graphBindings.has(g.header)?graphRule(i,w,total):null):[];
}
function refreshIssueBanner(){
  if(!state)return;
  const issues=currentIssues(),errors=issues.filter(x=>x.severity==='error').length,warnings=issues.length-errors,
    groups=state.groups.filter(g=>g.warnings.size).length;
  const banner=$('warning');
  banner.textContent=issues.length?'Ошибок: '+errors+' · Замечаний: '+warnings+(groups?' · Групп с итогами, требующими проверки: '+groups:'')+' · Ctrl+Space — открыть список':'';
  banner.hidden=!issues.length;
  banner.classList.toggle('has-errors',errors>0);
  $('issuesToggle').title='Ошибки и замечания ('+issues.length+') · Ctrl+Space';
}
function jumpToIssue(issue){
  if(!state)return;
  const dialog=$('issuesDialog');dialog.close();
  if($('modal').open)$('modal').close();
  if(issue.source){
    const target=issue.i;
    const container=document.createElement('div'),desc=paragraph('Строка '+(target+1)+' · просмотр исходного TXT. Нераспознанные строки недоступны для прямого редактирования в таблице.');
    const pre=document.createElement('pre');pre.className='issue-source';
    for(let i=Math.max(0,target-6);i<=Math.min(state.lines.length-1,target+6);i++){
      const row=document.createElement('span');row.textContent=String(i+1).padStart(6,' ')+' │ '+line(i)+'\n';
      if(i===target)row.className='issue-source-target';pre.append(row);
    }
    container.append(desc,pre);modal('Исходный TXT · строка '+(target+1),container);pre.querySelector('.issue-source-target')?.scrollIntoView({block:'center'});return;
  }
  const gi=state.groups.findIndex(g=>g.header===issue.header);if(gi<0)return;
  navMode='group';navValue=null;current=gi;filters={};selected.clear();page=0;gridAnchor=null;gridActive=null;$('search').value='';
  if(issue.period==='year'&&viewPeriod!=='year')setViewPeriod('year');
  else if(/^\d+$/.test(issue.k)&&!visibleWeeks().includes(Number(issue.k)))setViewPeriod(Number(issue.k)<AUTUMN?'autumn':'spring');
  else if(issue.k?.startsWith('semester')&&!visibleSemesters().includes(Number(issue.k.slice(-1))))setViewPeriod(issue.k==='semester0'?'autumn':'spring');
  render();
  const id=issue.i===null?null:cellId(issue.i,issue.k);
  if(id&&gridIndex.has(id)){
    pickGrid(id,false,true);const target=gridIndex.get(id).td;
    target.classList.add('issue-target');
    target.addEventListener('animationend',()=>target.classList.remove('issue-target'),{once:true});
  }
  $('tablewrap').focus({preventScroll:true});
  status(issue.title+' · '+issue.group+(issue.week?' · неделя '+issue.week:''),issue.severity==='error');
}
function openIssues(){
  if(!state){status('Сначала импортируйте учебный план.',true);return;}
  const dialog=$('issuesDialog');
  if(dialog.open){dialog.close();return;}
  if($('modal').open){if(!previewDiagnosticCommit||!previewDiagnosticCommit())return;}
  else if(!commitGridTyping())return;
  const items=currentIssues(),errors=items.filter(x=>x.severity==='error').length;
  $('issuesSummary').textContent='Ошибок: '+errors+' · Замечаний: '+(items.length-errors)+' · Все группы и все 45 недель';
  $('issueKind').value='all';$('issueSearch').value='';
  let limit=150;
  const labels={graph:'EduGraph',balance:'Итоги',hours:'Объём часов',source:'Исходный TXT'};
  function draw(){
    const kind=$('issueKind').value,q=$('issueSearch').value.trim().toLocaleLowerCase('ru');
    const found=items.filter(x=>(kind==='all'||kind===x.kind||kind==='error'&&x.severity==='error'||kind==='warning'&&x.severity==='warning')&&[x.group,x.disc,x.title,x.description,labels[x.kind]].join(' ').toLocaleLowerCase('ru').includes(q));
    const list=$('issueList');list.replaceChildren();
    $('issueCount').textContent='Показано '+Math.min(limit,found.length)+' из '+found.length;
    $('issueMore').hidden=found.length<=limit;
    if(!found.length){list.append(paragraph(items.length?'Нет замечаний по выбранным фильтрам.':'Ошибок и замечаний по выполненным проверкам нет.'));return;}
    const fragment=document.createDocumentFragment();
    for(const item of found.slice(0,limit)){
      const entry=document.createElement('article');entry.className='issue-entry '+item.severity;
      const heading=document.createElement('div');heading.className='issue-entry-head';
      const badge=document.createElement('span');badge.className='issue-level';badge.textContent=item.severity==='error'?'Ошибка':'Замечание';
      const title=document.createElement('strong');title.textContent=item.title;heading.append(badge,title);
      const context=document.createElement('div');context.className='muted';context.textContent=[labels[item.kind],item.group?'Группа '+item.group:'',item.disc,item.week?'Неделя '+item.week:'',item.source?'Строка '+(item.i+1):''].filter(Boolean).join(' · ');
      const desc=paragraph(item.description);
      const link=document.createElement('a');link.href='#table';link.textContent=item.source?'Открыть строку TXT →':item.i===null?'Перейти к группе →':'Перейти к ячейке →';
      link.addEventListener('click',e=>{e.preventDefault();jumpToIssue(item);});
      entry.append(heading,context,desc,link);fragment.append(entry);
    }
    list.append(fragment);
  }
  $('issueKind').onchange=$('issueSearch').oninput=()=>{limit=150;draw();$('issueList').scrollTop=0;};
  $('issueMore').onclick=()=>{limit+=150;draw();};
  draw();dialog.showModal();$('issueSearch').focus();
}
$('issuesToggle').onclick=openIssues;
$('warning').onclick=openIssues;
$('issuesClose').onclick=()=>$('issuesDialog').close();
document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey||e.isComposing||!(e.code==='Space'||e.key===' '))return;
  e.preventDefault();e.stopPropagation();openIssues();
},true);

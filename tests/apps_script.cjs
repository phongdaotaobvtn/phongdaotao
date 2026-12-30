// Exercise the actual bundled Apps Script with fake Google services and synthetic rows.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const source = execFileSync(process.platform==='win32'?'python':'python3',
  ['-c','from scripts.apps_script import bundle;import sys;sys.stdout.buffer.write(bundle().encode())'],
  {encoding:'utf8'});

function setup(advanced=false) {
  const state = {store:new Map(), shared:false, time:Date.now(), hits:0, fields:new Map(),
    reads:[], batches:[], sweeps:0};
  const properties = {
    setProperty:(key,value)=>state.store.set(key,value), getProperty:key=>state.store.get(key),
    getProperties:()=>{state.sweeps++;return Object.fromEntries(state.store);},
    deleteProperty:key=>state.store.delete(key)
  };
  const book = {getId:()=>'synthetic-private-id',getSpreadsheetTimeZone:()=>'Asia/Ho_Chi_Minh',
    getSheetByName:name=>state.fields.get(name)};
  const services = {
    Session:{getTemporaryActiveUserKey:()=>state.key??'account-A'},
    CacheService:{getScriptCache:()=>state.cache},
    Date:class extends Date {static now(){return state.time;}},
    Utilities:{
      getUuid:()=>crypto.randomUUID(),Charset:{UTF_8:1},DigestAlgorithm:{SHA_256:1},
      computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),
      base64EncodeWebSafe:bytes=>bytes.toString('base64url')
    },
    DriveApp:{Access:{PRIVATE:1},getFileById:()=>({isTrashed:()=>false,getSharingAccess:()=>state.shared?0:1,
      getLastUpdated:()=>new Date(state.version||1)})},
    PropertiesService:{getScriptProperties:()=>properties},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    SpreadsheetApp:{
      openById:id=>{state.hits++; assert.equal(id,book.getId()); return book;},
      getActiveSpreadsheet:()=>book, getUi:()=>state.ui
    }
  };
  if (advanced) services.Sheets={Spreadsheets:{Values:{batchGet:(id,options)=>{
    assert.equal(id,book.getId());
    assert.equal(options.valueRenderOption,'FORMULA');
    assert.equal(options.dateTimeRenderOption,'SERIAL_NUMBER');
    state.batches.push(options.ranges.length);
    const valueRanges=options.ranges.map(address=>{
      const [,sheet,col,first,end,last]=/^'(.+)'!([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(address);
      const start=api.column_(col);
      const range=book.getSheetByName(sheet).getRange(+first,start+1,+last-first+1,api.column_(end)-start+1);
      const values=range.getValues();
      while(values.length && !values.at(-1).some(Boolean)) values.pop();
      return values.length ? {values} : {};
    });
    return {valueRanges};
  }}}};
  const api = vm.runInNewContext(source +
    '\n({layouts:LAYOUTS_,column_,rowsByRefs_,candidates_,grant_,birth_,redeem,issue_,diagnose_,sweep_,portalHtml_,enableDirect_,disableDirect_,reviewParts_})',services);
  const cache = new Map();
  state.entries=cache;
  state.cache = {get:key=>cache.get(key),put:(key,value)=>cache.set(key,value),
    putAll:(entries,seconds)=>{
      state.ttl=seconds;
      for(const [key,value] of Object.entries(entries)) cache.set(key,value);
    }};
  const rows = {};
  for (const [id,l] of Object.entries(api.layouts)) {
    const header=[], values=[];
    const fill=(row,key,value)=>row[api.column_(l[key])]=value;
    const labels={name:'Họ và tên',dob:'Ngày sinh',number:id==='5'?'SỐ CC':'Số GCN',organization:'Đơn vị công tác',
      instructor:'Phụ trách khoá học',format:'Hình thức',duration:'Thời gian đào tạo',start_date:'từ ngày',
      to_date:'đến ngày',topic:'Chủ đề',course:'Tên lớp/Khoá học',hours:'Quy đổi',end_date:'Ngày kết thúc',
      periods:'Số tiết',status:'Tình trạng cấp'};
    for(const [key,label] of Object.entries(labels)) fill(header,key,label);
    l.issued.forEach((col,i)=>header[api.column_(col)]=['Ngày cấp','Tháng cấp','Năm cấp'][i]);
    for (const [key,value] of Object.entries({
      name:'Học Viên Mẫu',dob:id==='8'?'1990':id==='7'?'04/04/1990':'03/04/1990',
      number:'007',course:'Khoá học thử',organization:'Đơn vị mẫu',instructor:'GV mẫu',
      periods:'960 tiết',duration:'06 tháng',start_date:'01/01/2026',to_date:'01/07/2026',
      topic:'https://example.org/internal',status:'10.Hoàn tất'
    })) fill(values,key,value);
    const table=new Map([[l.header,header],[l.header+1,values]]);
    state.fields.set(l.sheet,{getLastRow:()=>Math.max(...table.keys()),values,table,header,
      getRange:(first,col,count,width)=>{
        const read=kind=>{
          state.reads.push({id,first,col,count,width,kind});
          return Array.from({length:count},(_,i)=>{
            const row=table.get(first+i)||[];
            return Array.from({length:width},(_,j)=>{
              const v=row[col-1+j]??'';
              return kind==='values' || String(v).startsWith('=') ? v : '';
            });
          });
        };
        return {getValues:()=>read('values'),getFormulas:()=>read('formulas')};
      }});
    rows[id]=api.rowsByRefs_(book,[id+'-'+(l.header+1)])[0];
  }
  book.getActiveSheet=()=>({getName:()=>api.layouts[3].sheet});
  book.getCurrentCell=()=>({getRow:()=>api.layouts[3].header+1});
  state.reads.length=state.batches.length=0;
  return {api,state,book,rows,issue:ids=>api.grant_(book.getId(),ids.map(i=>rows[i])),
    revoke:()=>api.sweep_(properties,true)};
}
const person = {name:'  HỌC  VIÊN Mẫu ',dob:'1990-04-03'};
test('menu lists exact matches only and grants a reviewed subset',()=>{
  const {api,state}=setup();
  let message,code;
  state.ui={ButtonSet:{OK_CANCEL:1,OK:2},Button:{OK:1},
    prompt:(_,options)=>{message=options;return {getSelectedButton:()=>1,getResponseText:()=>'3-5 5-5'};},
    alert:(_,body)=>{code=body?.split('\n')[0];}
  };
  api.issue_();
  assert.match(message,/3-5.*\n4-5.*\n5-5.*\n6-5/);
  assert.doesNotMatch(message,/7-14|8-4/);
  const result=api.redeem({...person,code});
  assert.equal(result.records.length,2);
  assert.equal(result.records[1].type,'Chứng chỉ');
});
test('correct identity and single-use grant return only authorized rows',()=>{
  const {api,state,issue}=setup();
  const code=issue([3,4,5,6]);
  assert.match(code,/^[A-F0-9]{32}$/);
  const stored=JSON.stringify([...state.store]);
  for (const text of [code,'Học Viên','1990-04-03','Đơn vị mẫu']) assert(!stored.includes(text));
  assert.equal(api.redeem({...person,code,dob:'1990-04-04'}),null);
  assert.equal(api.redeem({...person,code,name:'Hoc Vien Mau'}),null);
  assert.equal(api.redeem({...person,code,refs:['7-14']}),null);
  assert.equal(api.redeem({...person,code:'A'.repeat(32)}),null);
  assert.equal(state.hits,0);
  const result=api.redeem({...person,code});
  assert.equal(result.records.length,4);
  for(const row of result.records) {
    assert.equal(row.detail.name,'Học Viên Mẫu');
    assert.equal(row.detail.topic,'');
    assert.equal(row.detail.dob,'03/04/1990');
    assert.equal(row.periods,'960 tiết');
    assert.equal(row.status,'Hoàn tất');
  }
  assert(!JSON.stringify(result).includes('synthetic-private-id'));
  assert.equal(api.redeem({...person,code}),null);
  assert.deepEqual([...state.store.keys()],['sweep']);
});
test('no implicit merges, including same name and different date, missing date or duplicate rows',()=>{
  const {api,issue}=setup();
  for(const refs of [[3,7],[3,8],[8,8],[],[3,3]]) assert.throws(()=>issue(refs));
  assert.equal(api.birth_('04/03/1990',['4','3','1990']),'1990-03-04');
  assert.equal(api.birth_('04/03/1990',['3','4','1990']),'');
  assert.equal(api.birth_('04/23/1990',['23','4','1990']),'1990-04-23');
  const code=issue([8]);
  assert.equal(api.redeem({...person,code}),null);
  const query={code,name:person.name,group:'volunteer',number:'07'};
  assert.equal(api.redeem({...query,number:'8'}),null);
  assert.equal(api.redeem(query).records[0].detail.dob,'');
});
test('expired, revoked, publicly shared and changed workbooks fail closed',()=>{
  const {api,state,issue,revoke}=setup();
  const query=()=>({...person,code:issue([3])});
  const expired=query();
  state.time+=1800001;
  assert.equal(api.redeem(expired),null);
  const revoked=query();
  revoke();
  assert.equal(api.redeem(revoked),null);
  const changed=query();
  state.shared=true;
  assert.equal(api.redeem(changed),null);
  assert.throws(()=>issue([3]));
  state.shared=false;
  const l=api.layouts[3];
  state.fields.get(l.sheet).values[api.column_(l.organization)]='Khác';
  assert.equal(api.redeem(changed),null);
  assert(!api.portalHtml_().includes('synthetic-private-id'));
});

for (const advanced of [false,true]) {
  const mode=advanced?'batchGet':'SpreadsheetApp';
  test(mode+' reviewed day/month parts apply to one unchanged row and never the inverse',()=>{
    const {api,state}=setup(advanced);
    const l=api.layouts[3], sheet=state.fields.get(l.sheet);
    const set=(col,value)=>{sheet.values[api.column_(col)]=value;};
    set(l.dob,'2/8/1984');
    l.parts.forEach((col,i)=>set(col,[8,2,1984][i]));
    sheet.table.set(6,[...sheet.values]);
    const input={name:'hoc vien mau',dob:'1984-02-08'};
    state.ui={ButtonSet:{YES_NO:1},Button:{YES:1},alert:()=>1};
    api.enableDirect_();
    assert.equal(api.redeem(input),null);
    api.reviewParts_();
    const approved=api.redeem(input);
    assert.equal(approved.records.length,1);
    assert.equal(approved.records[0].detail.dob,'08/02/1984');
    assert.equal(api.redeem({...input,dob:'1984-08-02'}),null);
    assert.doesNotMatch(state.store.get('birth.parts.3.5'),/1984|Học Viên/);
    set(l.number,'18');
    assert.equal(api.redeem(input),null);
    set(l.number,'007');
    api.reviewParts_();
    assert.equal(api.redeem(input),null);
    assert(!state.store.has('birth.parts.3.5'));
  });
  test(mode+' warm lookup verifies live rows, never stores identities and rebuilds on edits',()=>{
    const {api,state}=setup(advanced);
    state.ui={ButtonSet:{YES_NO:1},Button:{YES:1},alert:()=>1};
    api.enableDirect_();
    const l=api.layouts[3], sheet=state.fields.get(l.sheet);
    const other=[];
    other[api.column_(l.name)]='Người khác';
    for(let i=6;i<=5302;i++) sheet.table.set(i,other);
    assert.equal(api.redeem(person).records.length,4);
    assert.equal(state.ttl,180);
    const index=[...state.entries].filter(([k])=>k.startsWith('rows.'));
    assert.equal(index.length,4);
    assert.doesNotMatch(JSON.stringify(index),/1990-|Học Viên|Người khác|synthetic-private-id|Khoá học|Đơn vị/i);
    state.reads.length=0;
    sheet.values[api.column_(l.organization)]='Mới cập nhật';
    const warm=api.redeem(person);
    assert.equal(warm.records[0].detail.organization,'Mới cập nhật');
    assert.equal(warm.records.length,4);
    assert(!state.reads.some(r=>r.width===1));
    const warmCells=state.reads.reduce((sum,r)=>sum+r.count*r.width,0);
    console.log(mode,{warmCells});
    assert(warmCells<1000);
    sheet.values[api.column_(l.name)]='Đã thay tên';
    assert.equal(api.redeem(person).records.length,3);
    state.version=2;
    sheet.table.set(5303,{...sheet.values,[api.column_(l.name)]:'Học Viên Mẫu'});
    assert.equal(api.redeem(person).records.length,4);
    assert(state.reads.some(r=>r.width===1));
    sheet.header[api.column_(l.name)]='Sai tiêu đề';
    assert.equal(api.redeem(person),null);
  });
  test(mode+' cache miss, unavailable cache and a cached negative keep the same search rules',()=>{
    const {api,state}=setup(advanced);
    state.ui={ButtonSet:{YES_NO:1},Button:{YES:1},alert:()=>1};
    api.enableDirect_();
    const absent={...person,name:'Họ tên không có'};
    assert.equal(api.redeem(absent),null);
    state.reads.length=0;
    assert.equal(api.redeem(absent),null);
    assert.equal(state.reads.length,0);
    for(const key of state.entries.keys()) if(key.startsWith('rows.')) state.entries.delete(key);
    state.cache.putAll=()=>{throw Error('cache full');};
    assert.equal(api.redeem(person).records.length,4);
    assert(state.reads.some(r=>r.width===1));
    assert.equal(api.redeem({...person,dob:'1990-04-04'}).records.length,1);
  });
  test(mode+' direct unaccented lookup requires one full spelling per DOB across all sheets',()=>{
    const {api,state}=setup(advanced);
    state.ui={ButtonSet:{YES_NO:1},Button:{YES:1},alert:()=>1};
    api.enableDirect_();
    const rename=(id,name)=>{
      const l=api.layouts[id];
      state.fields.get(l.sheet).values[api.column_(l.name)]=name;
    };
    for (const id of [3,4,5,6]) rename(id,'  Đỗ   Hữu\u00a0An '.normalize('NFD'));
    rename(7,'Đỗ Hữu Ân');
    const input={...person,name:' do  HUU\tAN    '};
    const first=api.redeem(input);
    assert.equal(first.records.length,4);
    assert(first.records.every(row=>row.detail.name==='Đỗ Hữu An'));
    assert.equal(api.redeem({...input,name:'Đỗ Hữu An'}).records.length,4);
    assert.equal(api.redeem({...input,dob:'1990-04-04'}).records.length,1);
    assert.equal(api.redeem({...input,name:'do huu'}),null);
    assert.equal(api.redeem({...input,name:'Đỗ Hữu Ân'}),null);
    state.key='account-B';
    rename(4,'Đỗ Hữu Ân');
    assert.equal(api.redeem(input),null);
    assert.equal(api.redeem({...input,name:'Đỗ Hữu An'}).records.length,3);
    assert.equal(api.redeem({...input,name:'Đỗ Hữu Ân'}).records.length,1);
    state.version=2;
    rename(4,'Do Huu An');
    assert.equal(api.redeem(input),null);
    const get=state.cache.get;
    state.cache.get=key=>{if(key.startsWith('rows.'))throw Error('cache unavailable');return get(key);};
    rename(4,'Đỗ Hữu An');
    assert.equal(api.redeem(input).records.length,4);
  });
  test(mode+' direct search stays enabled until explicitly disabled, full name and birth only',()=>{
    const {api,state}=setup(advanced);
    state.ui={ButtonSet:{YES_NO:1},Button:{YES:1},alert:()=>1};
    assert.equal(api.redeem(person),null);
    api.enableDirect_();
    state.time+=7*86400000;
    assert.match(api.portalHtml_(true),/const mode = 'direct'/);
    assert.match(api.portalHtml_(false),/const mode = 'apps'/);
    assert.equal(api.redeem({...person,refs:['7-14']}),null);
    assert.equal(api.redeem({name:person.name,group:'volunteer',number:'7'}),null);
    assert.equal(api.redeem({...person,dob:'1990-02-31'}),null);
    assert.equal(api.redeem({...person,name:'Hoc vien mau'}).records.length,4);
    const result=api.redeem(person);
    assert.equal(result.records.length,4);
    assert(result.records.every(r=>r.detail.dob==='03/04/1990'));
    assert.equal(api.redeem({...person,dob:'1990-04-04'}).records.length,1);
    state.shared=true;
    assert.equal(api.redeem(person),null);
    state.shared=false;
    assert.equal(api.redeem(person).records.length,4);
    assert.equal(api.redeem(person).limited,true);
    state.key='account-B';
    assert.equal(api.redeem(person).records.length,4);
    api.disableDirect_();
    assert.equal(api.redeem(person),null);
  });
  test(mode+' diagnostics are private, aggregate only and issue no code',()=>{
    const {state,api}=setup(advanced);
    let report;
    state.ui={alert:message=>{report=message;}};
    api.diagnose_();
    assert.match(report,/Có 4 dòng/);
    assert(report.includes(mode));
    assert.doesNotMatch(report,/Học Viên|synthetic-private-id|1990/);
    assert.equal(state.store.size,0);
    state.shared=true;
    api.diagnose_();
    assert.match(report,/chưa hoàn tất/);
  });
  test(mode+' scans a single column before projecting candidates on 5,303 synthetic rows',()=>{
    const {api,state,book,rows}=setup(advanced);
    const sizes=[4274,514,407,9,55,44];
    let previous=0;
    for (const [id,l] of Object.entries(api.layouts)) {
      const {table,values}=state.fields.get(l.sheet);
      const size=sizes[id-3],width=api.column_(l.status)+1;
      previous+=(size*2+1)*width;
      const other=[];
      other[api.column_(l.name)]='Người khác';
      for(let i=2;i<=size;i++) table.set(l.header+i,other);
      if(id==='3') previous+=width*3;
      assert(values.length>0);
    }
    const [base]=api.rowsByRefs_(book,[rows[3].ref]);
    const found=api.candidates_(book,base);
    assert.deepEqual(Array.from(found,r=>r.ref),['3-5','4-5','5-5','6-5']);
    const cells=state.reads.reduce((sum,r)=>sum+r.count*r.width,0);
    assert.equal(state.reads.filter(r=>r.width===1).reduce((sum,r)=>sum+r.count,0),5303);
    assert(cells<6500 && cells/previous<0.02);
    if (advanced) assert.deepEqual(state.batches,[2,12,6]);
    console.log(mode,{cells,previous,operations:advanced?state.batches.length:state.reads.length});
  });
  test(mode+' merges only contiguous rows, preserves grant order, ignores formulas and rejects header drift',()=>{
    const {api,state,book}=setup(advanced);
    const l=api.layouts[3],sheet=state.fields.get(l.sheet);
    const refs=[];
    for(let i=5;i<65;i++){
      const row=[...sheet.values];
      row[api.column_(l.instructor)]='=OTHER()';
      row[api.column_(l.number)]=String(i);
      sheet.table.set(i,row);
      refs.unshift('3-'+i);
    }
    const selected=api.rowsByRefs_(book,refs);
    assert.equal(selected.length,60);
    assert.equal(selected[0].number,'64');
    assert.equal(selected[0].record.detail.instructor,'');
    assert.deepEqual(state.reads.filter(r=>r.kind==='values').map(r=>r.count),[1,60]);
    const code=api.grant_(book.getId(),selected);
    const result=api.redeem({...person,code});
    assert.equal(result.records.length,60);
    assert.equal(result.records[0].number,'64');
    state.reads.length=state.batches.length=0;
    const sparse=refs.filter((_,i)=>i%2===0);
    api.rowsByRefs_(book,sparse);
    assert(state.reads.every(r=>r.count===1));
    if(advanced) assert.deepEqual(state.batches,[12,12,7]);
    const second=api.grant_(book.getId(),selected);
    sheet.header[api.column_(l.instructor)]='Ghi chú';
    assert.equal(api.redeem({...person,code:second}),null);
  });
  test(mode+' handles empty tabs, a large gap and a name after the chunk boundary',()=>{
    const {api,state,book,rows}=setup(advanced);
    const sheet=state.fields.get(api.layouts[3].sheet);
    sheet.table.set(5006,sheet.values);
    state.fields.get(api.layouts[5].sheet).table.delete(5);
    const found=api.candidates_(book,rows[3]);
    assert.deepEqual(Array.from(found,r=>r.ref),['3-5','3-5006','4-5','6-5']);
    assert(state.reads.every(r=>r.count<=5000));
  });
}
test('grant cleanup runs once per minute, expiry is always enforced',()=>{
  const {state,issue,api}=setup();
  const code=issue([3]);
  for(let i=0;i<20;i++) issue([3]);
  assert.equal(state.sweeps,1);
  state.time+=1800001;
  assert.equal(api.redeem({...person,code}),null);
  issue([3]);
  assert.equal(state.sweeps,2);
  assert.equal(state.store.size,2);
});

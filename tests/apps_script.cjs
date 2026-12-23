// Exercise the actual bundled Apps Script with fake Google services and synthetic rows.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const source = execFileSync(process.platform==='win32'?'python':'python3',
  ['-c','from scripts.apps_script import bundle;import sys;sys.stdout.buffer.write(bundle().encode())'],
  {encoding:'utf8'});

function setup() {
  const state = {store:new Map(), shared:false, time:Date.now(), hits:0, fields:new Map()};
  const properties = {
    setProperty:(key,value)=>state.store.set(key,value), getProperty:key=>state.store.get(key),
    getProperties:()=>Object.fromEntries(state.store),deleteProperty:key=>state.store.delete(key)
  };
  const book = {getId:()=>'synthetic-private-id',getSpreadsheetTimeZone:()=>'Asia/Ho_Chi_Minh',
    getSheetByName:name=>state.fields.get(name)};
  const services = {
    Date:class extends Date {static now(){return state.time;}},
    Utilities:{
      getUuid:()=>crypto.randomUUID(),Charset:{UTF_8:1},DigestAlgorithm:{SHA_256:1},
      computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),
      base64EncodeWebSafe:bytes=>bytes.toString('base64url')
    },
    DriveApp:{Access:{PRIVATE:1},getFileById:()=>({isTrashed:()=>false,getSharingAccess:()=>state.shared?0:1})},
    PropertiesService:{getScriptProperties:()=>properties},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    SpreadsheetApp:{
      openById:id=>{state.hits++; assert.equal(id,book.getId()); return book;},
      getActiveSpreadsheet:()=>book, getUi:()=>state.ui
    }
  };
  const api = vm.runInNewContext(source +
    '\n({layouts:LAYOUTS_,column_,readRows_,grant_,birth_,redeem,issue_,clearGrants_,portalHtml_})',services);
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
    state.fields.set(l.sheet,{getLastRow:()=>l.header+1,values,
      getRange:start=>({getDisplayValues:()=>[header],getValues:()=>[values],getFormulas:()=>[[]]})});
    rows[id]=api.readRows_(book,id)[0];
  }
  book.getActiveSheet=()=>({getName:()=>api.layouts[3].sheet});
  book.getCurrentCell=()=>({getRow:()=>api.layouts[3].header+1});
  return {api,state,rows,issue:ids=>api.grant_(book.getId(),ids.map(i=>rows[i]))};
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
  assert.equal(state.store.size,0);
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
  const {api,state,issue}=setup();
  const query=()=>({...person,code:issue([3])});
  const expired=query();
  state.time+=1800001;
  assert.equal(api.redeem(expired),null);
  const revoked=query();
  api.clearGrants_(true);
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

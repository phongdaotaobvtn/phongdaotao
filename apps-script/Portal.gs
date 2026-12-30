// Bound to a restricted Google spreadsheet. Only redeem() returns records.
// All data helpers, including the custom menu actions, are private to Apps Script.
function onOpen() {
  SpreadsheetApp.getUi().createMenu('CME')
    .addItem('Tra cứu bằng họ tên và ngày sinh, không cần mã','enableDirect_')
    .addItem('Yêu cầu lại mã dùng một lần','disableDirect_')
    .addSeparator()
    .addItem('Đối chiếu ngày sinh Hội nghị theo K–M','reviewParts_')
    .addItem('Tìm hồ sơ và cấp mã từ dòng đang chọn','issue_')
    .addItem('Kiểm tra cấu hình và tốc độ đọc','diagnose_')
    .addItem('Thu hồi tất cả mã đang chờ','revoke_').addToUi();
}

// Spreadsheet menu only. No source cells are changed.
function reviewParts_() {
  const ui = SpreadsheetApp.getUi();
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet(), id = '3', layout = LAYOUTS_[id];
    const row = book.getCurrentCell().getRow();
    if (book.getActiveSheet().getName()!==layout.sheet || row<=layout.header) throw Error('selection');
    function read() {
      privateBook_(book.getId());
      let checked = false, choice;
      readRanges_(book,[...headers_([id]),{id,first:row,last:row}],({header},index,cells)=>{
        if (header) { checkHeader_(layout,cells); checked=true; return; }
        record_(id,index,cells,value=>{choice=value;});
      });
      if (!checked || !choice) throw Error('date');
      return choice;
    }
    const {key,date,fingerprint} = read();
    const previous = PropertiesService.getScriptProperties().getProperty(key);
    const remove = previous===fingerprint;
    const answer = ui.alert(remove ? 'Gỡ xác nhận ngày sinh?' : 'Xác nhận ngày sinh theo K–M?',
      'Hội nghị, dòng '+row+' · '+displayDate_(date)+'. Kiểm tra đúng người trước khi tiếp tục. Bảng nguồn giữ nguyên.',
      ui.ButtonSet.YES_NO);
    if (answer!==ui.Button.YES) return;
    if (read().fingerprint!==fingerprint) throw Error('changed');
    locked_(store=>{
      if (store.getProperty(key)!==previous) throw Error('changed');
      if (remove) store.deleteProperty(key);
      else store.setProperty(key,fingerprint);
    });
    ui.alert(remove ? 'Đã gỡ xác nhận ngày sinh.' : 'Đã xác nhận ngày sinh theo K–M.');
  } catch (_) {
    ui.alert('Chưa thay đổi. Chọn dòng Hội nghị có ngày và tháng đảo nhau, cùng năm sinh. Kiểm tra quyền và dữ liệu nguồn.');
  }
}

function doGet(event) {
  const direct = PropertiesService.getScriptProperties().getProperty('direct.book');
  const channel = event && event.parameter && event.parameter.portal;
  const embedded = typeof channel === 'string' && /^[0-9a-f]{32}$/.test(channel);
  let html = portalHtml_(!!direct);
  if (embedded) {
    // Keep the form inert until the top-level Pages site confirms this frame.
    if (!html.includes('<main>') || !html.includes('function connectPortal(')) throw Error('portal');
    html = html.replace('<main>', '<main hidden inert data-portal="'+channel+'">');
    // Pages already loads the hospital logo while Google starts. Keep /exec self-contained.
    html = html.replace(/src="data:image\/png;base64,[^"]+"/,
      'referrerpolicy="no-referrer" src="https://phongdaotaobvtn.github.io/phongdaotao/logo-bvtn.png"');
  }
  const output = HtmlService.createHtmlOutput(html)
    .setTitle('Tra cứu hồ sơ CME · Bệnh viện Thống Nhất')
    .addMetaTag('viewport','width=device-width,initial-scale=1');
  if (embedded) output.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  return output;
}

// The source is configured from the bound spreadsheet only. No ID is sent to the page.
function enableDirect_() {
  const ui = SpreadsheetApp.getUi();
  const id = SpreadsheetApp.getActiveSpreadsheet().getId();
  privateBook_(id);
  const answer = ui.alert('Bật tra cứu không cần mã?',
    'Mọi người có quyền mở ứng dụng và biết họ tên, ngày sinh đều có thể xem hồ sơ khớp. Chế độ này duy trì đến khi bật lại yêu cầu mã.',
    ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;
  privateBook_(id);
  locked_(store=>store.setProperty('direct.book',id));
  ui.alert('Đã bật tra cứu không cần mã. Tải lại trang tra cứu để áp dụng.');
}

function disableDirect_() {
  locked_(store=>store.deleteProperty('direct.book'));
  SpreadsheetApp.getUi().alert('Đã yêu cầu lại mã dùng một lần. Tải lại trang tra cứu để áp dụng.');
}

function allowSearch_() {
  const user = Session.getTemporaryActiveUserKey();
  if (!user) return false;
  const key = 'tries.'+digest_(user);
  return locked_(()=>{
    const cache = CacheService.getScriptCache();
    const now = Date.now();
    const recent = JSON.parse(cache.get(key) || '[]').filter(t=>t>now-3600000);
    if (recent.length>=30 || recent.filter(t=>t>now-60000).length>=5) return false;
    recent.push(now);
    cache.put(key,JSON.stringify(recent),3600);
    return true;
  });
}

function directSearch_(input,bookId,store) {
  const {name,dob} = input;
  if (Object.keys(input).sort().join()!=='dob,name' || typeof name!=='string' ||
      !name.trim() || name.length>120 || typeof dob!=='string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dob) || date_(dob)!==dob) return null;
  if (!allowSearch_()) return {limited:true};
  const file = privateBook_(bookId);
  const rows = directCandidates_(file,bookId,{name:lower_(name),dob});
  if (!rows.length || rows.length>MAX_GRANT_) return null;
  // Revocation must also stop a search that was already scanning the worksheets.
  if (store.getProperty('direct.book')!==bookId) return null;
  return {records:rows.map(r=>r.record)};
}

function privateBook_(id) {
  const file = DriveApp.getFileById(id);
  if (file.isTrashed() || file.getSharingAccess() !== DriveApp.Access.PRIVATE) throw Error('permissions');
  return file;
}

// Run only from the spreadsheet menu. No personal values, codes or source URLs in reports.
function diagnose_() {
  const ui = SpreadsheetApp.getUi();
  const started = Date.now();
  const mode = typeof Sheets === 'undefined' ? 'SpreadsheetApp' : 'Sheets API · batchGet';
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    privateBook_(book.getId());
    const ids = Object.keys(LAYOUTS_);
    let headers = 0;
    readRanges_(book,headers_(ids),({id},_,values)=>{
      checkHeader_(LAYOUTS_[id],values);
      headers++;
    });
    if (headers !== ids.length) throw Error('header');
    const lines = [mode, 'Đã kiểm tra quyền truy cập chung và tiêu đề của '+headers+' trang.'];
    const active = book.getActiveSheet().getName();
    const tab = ids.find(id=>LAYOUTS_[id].sheet===active);
    const row = book.getCurrentCell().getRow();
    if (tab && row>LAYOUTS_[tab].header) {
      const [base] = rowsByRefs_(book,[tab+'-'+row]);
      const before = Date.now();
      const matches = candidates_(book,base);
      lines.push(base.dob ? 'Tìm trên 6 trang trong '+(Date.now()-before)+' ms. Có '+matches.length+' dòng cần đối chiếu.'
        : 'Ngày sinh cần đối chiếu. Chỉ có thể tra riêng dòng này bằng số giấy.');
    } else lines.push('Chọn một dòng hồ sơ và chạy lại để đo thời gian tìm kiếm.');
    lines.push('Tổng thời gian kiểm tra '+(Date.now()-started)+' ms. Không cấp mã.');
    ui.alert(lines.join('\n'));
  } catch (_) {
    ui.alert('Kiểm tra chưa hoàn tất. Hãy kiểm tra quyền Bị hạn chế, cấu trúc 6 trang, dòng đang chọn và quyền dùng '+mode+'.');
  }
}

function digest_(data) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(data),Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

function key_(code,name,dob,group,number) {
  const identity = dob ? [lower_(name),dob] : [lower_(name),group,number_(number)];
  return 'once.' + digest_([code,...identity]);
}

function locked_(operation) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) throw Error('busy');
  try { return operation(PropertiesService.getScriptProperties()); }
  finally { lock.releaseLock(); }
}

function sweep_(store,all) {
  const now = Date.now();
  const last = Number(store.getProperty('sweep') || 0);
  if (!all && now >= last && now-last < 60000) return;
  for (const [key,text] of Object.entries(store.getProperties())) {
    if (key.startsWith('once.') && (all || JSON.parse(text).expires<=now)) store.deleteProperty(key);
  }
  store.setProperty('sweep',String(now));
}

function revoke_() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Thu hồi mọi mã chưa dùng?',ui.ButtonSet.YES_NO) === ui.Button.YES) {
    locked_(store=>sweep_(store,true));
  }
}

function grant_(bookId,rows) {
  if (!rows.length || rows.length > MAX_GRANT_ || new Set(rows.map(r=>r.ref)).size !== rows.length) throw Error('refs');
  const base = rows[0];
  if ((!base.dob && rows.length!==1) || rows.some(r=>r.name!==base.name || r.dob!==base.dob)) throw Error('identity');
  privateBook_(bookId);
  const code = Utilities.getUuid().replace(/-/g,'').toUpperCase();
  const key = key_(code,base.name,base.dob,base.group,base.number);
  const grant = {bookId, refs:rows.map(r=>r.ref), digest:digest_(rows), expires:Date.now()+30*60000};
  const payload = JSON.stringify(grant);
  locked_(store=>{
    sweep_(store,false);
    store.setProperty(key,payload);
  });
  return code;
}

function issue_() {
  const ui = SpreadsheetApp.getUi();
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    privateBook_(book.getId());
    const id = Object.keys(LAYOUTS_).find(k=>LAYOUTS_[k].sheet===book.getActiveSheet().getName());
    if (!id) throw Error('sheet');
    const [base] = rowsByRefs_(book,[id+'-'+book.getCurrentCell().getRow()]);
    const candidates = candidates_(book,base);
    if (!candidates.some(r=>r.ref===base.ref && digest_(r)===digest_(base))) throw Error('changed');
    const mode = base.dob ? displayDate_(base.dob) : 'Tra theo nhóm và số giấy, chỉ một dòng';
    const options = candidates.map(r=>[r.ref,r.record.detail.organization || 'Thiếu đơn vị',
      r.record.title,r.record.endDate || r.record.date,r.record.type+' số '+r.number].filter(Boolean).join(' · '));
    const prompt = ui.prompt(base.record.detail.name+' · '+mode,
      options.join('\n')+'\n\nĐối chiếu người nhận và từng dòng với sổ cấp. Nhập mã dòng cách nhau bằng dấu cách. Chỉ nhập TẤT CẢ khi đã xác minh mọi dòng thuộc cùng người.',
      ui.ButtonSet.OK_CANCEL);
    if (prompt.getSelectedButton()!==ui.Button.OK) return;
    const text = clean_(prompt.getResponseText());
    const choices = new Map(candidates.map(r=>[r.ref,r]));
    const selected = lower_(text)==='tất cả' ? candidates : text.split(/[ ,;]+/).map(ref=>choices.get(ref));
    if (selected.some(r=>!r)) throw Error('refs');
    const code = grant_(book.getId(),selected);
    ui.alert('Mã tra cứu dùng một lần · '+selected.length+' hồ sơ',
      code+'\n\nChỉ trao riêng cho người đã xác minh. Mã hết hạn sau 30 phút. Không lưu mã trong bảng.',ui.ButtonSet.OK);
  } catch (_) {
    ui.alert('Chưa cấp mã. Kiểm tra quyền Bị hạn chế, tên 6 trang, tiêu đề cột, dòng đang chọn và các mã dòng.');
  }
}

function redeem(input) {
  try {
    if (!input || typeof input!=='object' || JSON.stringify(input).length>600) return null;
    const store = PropertiesService.getScriptProperties();
    const direct = store.getProperty('direct.book');
    if (direct) return directSearch_(input,direct,store);
    const {code,name,dob,group,number} = input;
    if (typeof code!=='string' || !/^[0-9A-F]{32}$/.test(code) || typeof name!=='string' || !name.trim() || name.length>120) return null;
    if (dob) {
      if (Object.keys(input).sort().join()!=='code,dob,name' || typeof dob!=='string' || date_(dob)!==dob) return null;
    } else if (Object.keys(input).sort().join()!=='code,group,name,number' ||
      !Object.values(LAYOUTS_).some(l=>l.group===group) || typeof number!=='string' ||
      !/^\d{1,20}$/.test(number) || !number_(number)) return null;
    const key = key_(code,name,dob,group,number);
    const text = store.getProperty(key);
    if (!text) return null;
    const grant = JSON.parse(text);
    if (!(grant.expires>Date.now()) || !Array.isArray(grant.refs) ||
        !grant.refs.length || grant.refs.length>MAX_GRANT_) return null;
    privateBook_(grant.bookId);
    const book = SpreadsheetApp.openById(grant.bookId);
    const rows = rowsByRefs_(book,grant.refs);
    const normalized = lower_(name);
    if (digest_(rows)!==grant.digest || rows.some(r=>r.name!==normalized ||
      (dob ? r.dob!==dob : r.dob || r.group!==group || r.number!==number_(number)))) return null;
    // Recheck under the lock so simultaneous requests cannot spend the same grant.
    return locked_(current=>{
      if (current.getProperty(key)!==text || grant.expires<=Date.now()) return null;
      current.deleteProperty(key);
      return {records:rows.map(r=>r.record)};
    });
  } catch (_) { return null; }
}

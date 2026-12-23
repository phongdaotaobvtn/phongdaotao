// Bound to a restricted Google spreadsheet. Only redeem() returns approved records.
// All data helpers, including the custom menu actions, are private to Apps Script.
function onOpen() {
  SpreadsheetApp.getUi().createMenu('CME')
    .addItem('Tìm hồ sơ và cấp mã từ dòng đang chọn','issue_')
    .addItem('Thu hồi tất cả mã đang chờ','revoke_').addToUi();
}

function doGet() {
  return HtmlService.createHtmlOutput(portalHtml_())
    .setTitle('Tra cứu hồ sơ CME · Bệnh viện Thống Nhất')
    .addMetaTag('viewport','width=device-width,initial-scale=1');
}

function privateBook_(id) {
  const file = DriveApp.getFileById(id);
  if (file.isTrashed() || file.getSharingAccess() !== DriveApp.Access.PRIVATE) throw Error('permissions');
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

function clearGrants_(all) {
  locked_(store => {
    for (const [key,text] of Object.entries(store.getProperties())) {
      if (key.startsWith('once.') && (all || JSON.parse(text).expires<=Date.now())) store.deleteProperty(key);
    }
  });
}

function revoke_() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Thu hồi mọi mã chưa dùng?',ui.ButtonSet.YES_NO) === ui.Button.YES) clearGrants_(true);
}

function grant_(bookId,rows) {
  if (!rows.length || rows.length > 60 || new Set(rows.map(r=>r.ref)).size !== rows.length) throw Error('refs');
  const base = rows[0];
  if ((!base.dob && rows.length!==1) || rows.some(r=>r.name!==base.name || r.dob!==base.dob)) throw Error('identity');
  privateBook_(bookId);
  const code = Utilities.getUuid().replace(/-/g,'').toUpperCase();
  const key = key_(code,base.name,base.dob,base.group,base.number);
  const grant = {bookId, refs:rows.map(r=>r.ref), digest:digest_(rows), expires:Date.now()+30*60000};
  clearGrants_(false);
  locked_(store=>store.setProperty(key,JSON.stringify(grant)));
  return code;
}

function issue_() {
  const ui = SpreadsheetApp.getUi();
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    privateBook_(book.getId());
    const id = Object.keys(LAYOUTS_).find(k=>LAYOUTS_[k].sheet===book.getActiveSheet().getName());
    if (!id) throw Error('sheet');
    const base = rowByRef_(book,id+'-'+book.getCurrentCell().getRow());
    const candidates = base.dob ? Object.keys(LAYOUTS_).flatMap(k=>readRows_(book,k,null,base.name))
      .filter(r=>r.name===base.name && r.dob===base.dob) : [base];
    if (!candidates.some(r=>r.ref===base.ref && digest_(r)===digest_(base))) throw Error('changed');
    const mode = base.dob ? displayDate_(base.dob) : 'Tra theo nhóm và số giấy, chỉ một dòng';
    const options = candidates.map(r=>[r.ref,r.record.detail.organization,r.record.title,'Số '+r.number].join(' · '));
    const prompt = ui.prompt(base.record.detail.name+' · '+mode,
      options.join('\n')+'\n\nĐối chiếu người nhận và từng dòng với sổ cấp. Nhập mã dòng cách nhau bằng dấu cách. Chỉ nhập TẤT CẢ khi đã xác minh mọi dòng thuộc cùng người.',
      ui.ButtonSet.OK_CANCEL);
    if (prompt.getSelectedButton()!==ui.Button.OK) return;
    const text = clean_(prompt.getResponseText());
    const selected = lower_(text)==='tất cả' ? candidates : text.split(' ').map(ref=>candidates.find(r=>r.ref===ref));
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
    const {code,name,dob,group,number} = input;
    if (typeof code!=='string' || !/^[0-9A-F]{32}$/.test(code) || typeof name!=='string' || !name.trim() || name.length>120) return null;
    if (dob) {
      if (Object.keys(input).sort().join()!=='code,dob,name' || typeof dob!=='string' || date_(dob)!==dob) return null;
    } else if (Object.keys(input).sort().join()!=='code,group,name,number' ||
      !Object.values(LAYOUTS_).some(l=>l.group===group) || typeof number!=='string' ||
      !/^\d{1,20}$/.test(number) || !number_(number)) return null;
    const key = key_(code,name,dob,group,number);
    const store = PropertiesService.getScriptProperties();
    const text = store.getProperty(key);
    if (!text) return null;
    const grant = JSON.parse(text);
    if (!(grant.expires>Date.now())) return null;
    privateBook_(grant.bookId);
    const book = SpreadsheetApp.openById(grant.bookId);
    const rows = grant.refs.map(ref=>rowByRef_(book,ref));
    if (digest_(rows)!==grant.digest || rows.some(r=>r.name!==lower_(name) ||
      (dob ? r.dob!==dob : r.dob || r.group!==group || r.number!==number_(number)))) return null;
    // Recheck under the lock so simultaneous requests cannot spend the same grant.
    return locked_(current=>{
      if (current.getProperty(key)!==text || grant.expires<=Date.now()) return null;
      current.deleteProperty(key);
      return {records:rows.map(r=>r.record)};
    });
  } catch (_) { return null; }
}

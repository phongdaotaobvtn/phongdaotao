// Layouts and status labels are injected from the shared six-sheet schema at build time.
function clean_(value) {
  return String(value == null ? '' : value).normalize('NFC').trim().replace(/\s+/g, ' ');
}
function lower_(value) { return clean_(value).toLowerCase(); }
function column_(letters) {
  return letters.split('').reduce((n,c) => n*26 + c.charCodeAt(0)-64, 0) - 1;
}
function number_(value) {
  return /^[0-9]{1,20}(?:\.0+)?$/.test(value) ? String(value).split('.')[0].replace(/^0+/,'') : '';
}
function safe_(value) {
  const s = clean_(value);
  if (s.length > 500 || !/[a-zÀ-ỹ]/i.test(s) || /[<>@]|^[=+-]|\/\/|www\.|\.(vn|com|org|net|edu|io|ly|gov)\b|(?:\d[\s()./-]*){8}|ghi chú|nội bộ|liên hệ|điện thoại|sđt|e-?mail|địa chỉ|zalo|[\u0000-\u001f\u202a-\u202e]/i.test(s)) return '';
  return s;
}
function iso_(day,month,year) {
  const d = new Date(Date.UTC(+year,+month-1,+day));
  return +year >= 1900 && +year <= 9999 && d.getUTCDate() === +day &&
    d.getUTCMonth()+1 === +month && d.getUTCFullYear() === +year ? d.toISOString().slice(0,10) : '';
}
function date_(raw) {
  const s = lower_(raw).replace(/\.$/,'').replace(/'/g,'');
  if (/^\d{5}(?:\.0+)?$/.test(s)) return new Date((+s-25569)*86400000).toISOString().slice(0,10);
  let m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  if (m) return iso_(m[3],m[2],m[1]);
  m = /^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/.exec(s);
  if (m) return iso_(m[1],m[2],m[3]);
  m = /^(?:(\d{1,2}) ([a-z]+)|([a-z]+) (\d{1,2})) (\d{4})$/.exec(s.replace(/(\d)(th|rd|nd|st)\b/g,'$1'));
  const months = 'january february march april may june july august september october november december'.split(' ');
  return m ? iso_(m[1] || m[4],months.indexOf(m[2] || m[3])+1,m[5]) : '';
}
function displayDate_(iso) { return iso.split('-').reverse().join('/'); }
function birth_(raw, parts) {
  const date = date_(raw);
  const [d,m,y] = parts.map(Number);
  const max = new Date().getFullYear()-14;
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  if (numeric && iso_(d,m,y) && y <= max && d !== m &&
      +numeric[1] === m && +numeric[2] === d && +numeric[3] === y) {
    return d > 12 ? iso_(d,m,y) : '';
  }
  if (!date) return '';
  const [year,month,day] = date.split('-').map(Number);
  if (year > max || (d>=1 && d<=31 && d!==day) || (m>=1 && m<=12 && m!==month) ||
      (y>=1000 && y<=9999 && y!==year)) return '';
  return date;
}
function checkHeader_(layout,values) {
  const labels = {
    name:'họ và tên', dob:'(ngày sinh|ngày tháng năm sinh|năm sinh)', number:layout.group==='diploma'?'số cc':'số gcn',
    organization:'đơn vị công tác', instructor:'(đơn vị chịu trách nhiệm/)?phụ trách (khoá|khóa) học',
    format:'hình thức', duration:'thời gian đào tạo', start_date:'từ ngày', to_date:'đến ngày',
    topic:'chủ đề', course:'tên lớp/', hours:'quy đổi', end_date:'ngày kết thúc',
    periods:'số tiết', status:'tình trạng cấp'
  };
  for (const [key,pattern] of Object.entries(labels)) {
    if (!new RegExp('^'+pattern).test(lower_(values[column_(layout[key])]))) throw Error('header');
  }
  ['ngày cấp','tháng cấp','năm cấp'].forEach((label,i) => {
    if (!lower_(values[column_(layout.issued[i])]).startsWith(label)) throw Error('header');
  });
}
function record_(id,index,cells) {
  const l = LAYOUTS_[id];
  const cell = col => clean_(cells[column_(col)]);
  const get = key => cell(l[key]);
  const name = safe_(get('name')), number = number_(get('number'));
  if (!name || !number || !(get('dob') || get('course') || l.group === 'teacher')) return null;
  const dob = birth_(get('dob'),l.parts.map(cell));
  const training = key => {
    const date = date_(get(key)), year = +date.slice(0,4);
    return year >= 2000 && year <= new Date().getFullYear()+1 ? date : '';
  };
  let start = training('start_date'), to = training('to_date');
  if (start && to && start>to) start = to = '';
  const topic = safe_(get('topic')), course = safe_(get('course'));
  const title = (l.group === 'conference' ? topic || course : course || topic) || l.label;
  const hours = lower_(get('hours')).replace(/^hai giờ$/,'2 giờ');
  const shifted = l.group === 'certificate' && /tiết/i.test(hours);
  let count = +number_(get('periods').replace(/\s*tiết$/i,''));
  if (shifted && !(count>=1 && count<=9999) && /^\d{1,4}\s*tiết$/i.test(hours)) count = parseInt(hours,10);
  const duration = lower_(get('duration'));
  const status = lower_(get('status')).replace(/\.\s*/g,'.');
  const record = {
    type:l.label, title, number:number.padStart(2,'0'), date:displayDate_(iso_(...l.issued.map(cell))),
    hours:/^\d{1,4}([.,]\d{1,2})?\s*giờ$/.test(hours) ? hours.replace('.',',').replace(/\s*giờ$/,' giờ') : '',
    status:Object.prototype.hasOwnProperty.call(STATUSES_,status) ? STATUSES_[status] : '',
    endDate:displayDate_(training('end_date') || to), periods:count>=1 && count<=9999 ? count+' tiết' : '',
    detail:{name, dob:displayDate_(dob), organization:safe_(get('organization')),
      instructor:shifted ? '' : safe_(get('instructor')), startDate:displayDate_(start), toDate:displayDate_(to),
      duration:/^\d{1,4}([.,]\d{1,2})?\s*(phút|giờ|tiết|buổi|ngày|tuần|tháng|năm|minutes?|hours?|days?|weeks?|months?|years?)$/.test(duration) ? duration : '',
      format:safe_(get('format')), topic}
  };
  return {ref:id+'-'+index, name:lower_(name), dob, group:l.group, number, record};
}

function readRows_(book,id,only,name) {
  const l = LAYOUTS_[id], sheet = book.getSheetByName(l.sheet);
  const width = column_(l.status)+1;
  checkHeader_(l,sheet.getRange(l.header,1,1,width).getDisplayValues()[0]);
  const first = only || l.header+1;
  const size = only ? 1 : sheet.getLastRow()-l.header;
  if (first <= l.header || size > 50000) throw Error('range');
  if (size <= 0) return [];
  const range = sheet.getRange(first,1,size,width);
  const tz = book.getSpreadsheetTimeZone();
  const values = range.getValues(), formulas = range.getFormulas();
  const records = [];
  const nameColumn = column_(l.name);
  values.forEach((row,i) => {
    if (name && lower_(row[nameColumn]) !== name) return;
    const item = record_(id,first+i,row.map((value,j) => {
      if (formulas[i][j]) return '';
      return value instanceof Date ? Utilities.formatDate(value,tz,'yyyy-MM-dd') : value;
    }));
    if (item) records.push(item);
  });
  return records;
}
function rowByRef_(book,ref) {
  const [id,index] = ref.split('-');
  const row = readRows_(book,id,+index)[0];
  if (!row || row.ref !== ref) throw Error('missing');
  return row;
}

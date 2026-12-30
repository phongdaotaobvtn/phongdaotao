// Layouts and status labels are injected from the shared six-sheet schema at build time.
function clean_(value) {
  return String(value == null ? '' : value).normalize('NFC').trim().replace(/\s+/g, ' ');
}
function lower_(value) { return clean_(value).toLowerCase(); }
function plainName_(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
}

// Only fully unaccented input in direct mode may omit Vietnamese marks.
// Never combine distinct spellings with the same birthday.
function matchPeople_(rows,base) {
  if (!base.plain || base.name!==base.plain) {
    return rows.filter(row=>row.name===base.name && row.dob===base.dob);
  }
  const matches = rows.filter(row=>row.dob===base.dob && plainName_(row.name)===base.plain);
  return new Set(matches.map(row=>row.name)).size===1 ? matches : [];
}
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
// A review applies only while the same row, name, number and source dates agree.
function partsChoice_(id,index,name,number,raw,parts) {
  if (LAYOUTS_[id].group!=='conference') return null;
  const [day,month,year] = parts.map(Number);
  const date = iso_(day,month,year);
  if (!date || day===month || day>12 || year>new Date().getFullYear()-14 ||
      date_(raw)!==iso_(month,day,year)) return null;
  return {key:'birth.parts.'+id+'.'+index, date,
    fingerprint:digest_([id,index,lower_(name),number,raw,parts])};
}
function record_(id,index,cells,onReview) {
  const l = LAYOUTS_[id];
  const cell = col => clean_(cells[column_(col)]);
  const get = key => cell(l[key]);
  const name = safe_(get('name')), number = number_(get('number'));
  if (!name || !number || !(get('dob') || get('course') || l.group === 'teacher')) return null;
  const raw = get('dob'), parts = l.parts.map(cell);
  let dob = birth_(raw,parts);
  if (!dob) {
    const choice = partsChoice_(id,index,name,number,raw,parts);
    if (choice) {
      if (onReview) onReview(choice);
      if (PropertiesService.getScriptProperties().getProperty(choice.key)===choice.fingerprint) dob=choice.date;
    }
  }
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

// Keep each native read bounded. The optional Sheets service combines multiple ranges
// into a single request. Either path ignores calculated values and preserves row numbers.
const NAME_CHUNK_ = 5000;
const RANGE_BATCH_ = 12;
const MAX_GRANT_ = 60;

function readRanges_(book, ranges, visit) {
  const advanced = typeof Sheets !== 'undefined';
  let tz;
  const sheets = new Map();
  for (let start=0; start<ranges.length; start+=RANGE_BATCH_) {
    const batch = ranges.slice(start,start+RANGE_BATCH_);
    if (advanced) {
      const addresses = batch.map(({id,first,last,names}) => {
        const l = LAYOUTS_[id], tab = l.sheet.replace(/'/g,"''");
        return "'" + tab + "'!" + (names ? l.name : "A") + first + ":" + (names ? l.name : l.status) + last;
      });
      const response = Sheets.Spreadsheets.Values.batchGet(book.getId(), {
        ranges:addresses, majorDimension:'ROWS', valueRenderOption:'FORMULA', dateTimeRenderOption:'SERIAL_NUMBER'
      });
      if (response.valueRanges.length !== batch.length) throw Error('incomplete');
      batch.forEach((spec,i) => {
        const values = response.valueRanges[i].values || [];
        if (values.length > spec.last-spec.first+1) throw Error('range');
        values.forEach((row,j) => visit(spec,spec.first+j,row.map(v =>
          typeof v === 'string' && v.startsWith('=') ? '' : v)));
      });
      continue;
    }
    for (const spec of batch) {
      const {id,first,last,names} = spec;
      const l = LAYOUTS_[id];
      if (!sheets.has(id)) sheets.set(id,book.getSheetByName(l.sheet));
      const range = sheets.get(id).getRange(first,names ? column_(l.name)+1 : 1,
        last-first+1,names ? 1 : column_(l.status)+1);
      // Name hits only identify candidates. Always re-read and verify their raw cells.
      const values = range.getValues();
      const formulas = names ? null : range.getFormulas();
      values.forEach((row,i) => visit(spec,first+i,names ? row : row.map((value,j) => {
        if (formulas[i][j]) return '';
        if (!(value instanceof Date)) return value;
        if (!tz) tz = book.getSpreadsheetTimeZone();
        return Utilities.formatDate(value,tz,'yyyy-MM-dd');
      })));
    }
  }
}

function headers_(ids) {
  return ids.map(id => ({id,first:LAYOUTS_[id].header,last:LAYOUTS_[id].header,header:true}));
}

function rowsByRefs_(book,refs,scan=false) {
  const ordered = new Map(), found = new Map();
  for (const ref of refs) {
    const match = /^([3-8])-([1-9]\d{0,6})$/.exec(ref);
    if (!match || +match[2] <= LAYOUTS_[match[1]].header) throw Error('ref');
    const id = match[1];
    if (!ordered.has(id)) ordered.set(id,[]);
    ordered.get(id).push(+match[2]);
  }
  const ranges = scan ? [] : headers_([...ordered.keys()]);
  for (const [id,indices] of ordered) {
    let span;
    for (const index of indices.sort((a,b)=>a-b)) {
      // Merge adjacent approved rows only. Do not fetch an intervening person's row.
      if (span && index === span.last+1 && index-span.first < MAX_GRANT_) span.last = index;
      else {
        span = {id,first:index,last:index};
        ranges.push(span);
      }
    }
  }
  let headers = 0;
  readRanges_(book,ranges,({id,header},index,values)=>{
    if (header) { checkHeader_(LAYOUTS_[id],values); headers++; return; }
    const row = record_(id,index,values);
    if (row) found.set(row.ref,row);
  });
  if (scan) return [...found.values()];
  if (headers !== ordered.size || found.size !== refs.length) throw Error('changed');
  return refs.map(ref=>found.get(ref));
}

// Coarse buckets route lookups to rows. Never use a bucket as proof of identity.
// Keep only row references in the script cache, never names, dates or results.
function nameBucket_(name) {
  let n = 0;
  for (let i=0; i<name.length; i++) n = (Math.imul(n,31)+name.charCodeAt(i)) | 0;
  return (n ^ (n >>> 16)) & 65535;
}

function directCandidates_(file,bookId,base) {
  base = {...base,plain:plainName_(base.name)};
  if (!base.plain) return [];
  let cache, prefix, shards;
  try {
    const version = file.getLastUpdated().getTime();
    if (!Number.isFinite(version)) throw Error('version');
    cache = CacheService.getScriptCache();
    prefix = 'rows.v2.'+digest_([bookId,version])+'.';
    const bucket = nameBucket_(base.plain);
    const saved = cache.get(prefix+(bucket%4));
    if (saved) {
      const refs = JSON.parse(saved)[bucket] || [];
      if (!refs.length) return [];
      // Read headers and current cells, including after a row was edited or moved.
      const rows = rowsByRefs_(SpreadsheetApp.openById(bookId),refs);
      return matchPeople_(rows,base);
    }
    shards = [{},{},{},{}];
  } catch (_) {
    // Missing or outdated references fall through to the normal live scan.
  }
  const rows = candidates_(SpreadsheetApp.openById(bookId),base,shards);
  if (shards) {
    try {
      const entries = {};
      shards.forEach((part,i)=>{
        const text = JSON.stringify(part);
        if (text.length<95000) entries[prefix+i] = text;
      });
      cache.putAll(entries,180);
    } catch (_) { /* Cache availability must not affect live results. */ }
  }
  return rows;
}

function candidates_(book,base,shards) {
  if (!base.dob) return [base];
  const ids = Object.keys(LAYOUTS_);
  const ranges = headers_(ids), refs = [];
  for (const id of ids) {
    const l = LAYOUTS_[id], last = book.getSheetByName(l.sheet).getLastRow();
    if (last-l.header>50000) throw Error('range');
    for (let first=l.header+1; first<=last; first+=NAME_CHUNK_) {
      ranges.push({id,first,last:Math.min(last,first+NAME_CHUNK_-1),names:true});
    }
  }
  let headers = 0;
  readRanges_(book,ranges,({id,header},index,row)=>{
    if (header) { checkHeader_(LAYOUTS_[id],row); headers++; return; }
    const name = lower_(row[0]);
    if (!name) return;
    const lookup = base.plain ? plainName_(name) : name;
    const ref = id+'-'+index;
    if (shards) {
      const bucket = nameBucket_(lookup), part = shards[bucket%shards.length];
      if (!part[bucket]) part[bucket] = [];
      part[bucket].push(ref);
    }
    if (lookup===(base.plain || base.name)) refs.push(ref);
  });
  if (headers!==ids.length) throw Error('header');
  return matchPeople_(rowsByRefs_(book,refs,true),base);
}

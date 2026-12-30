'use strict';

const byId = id => document.getElementById(id);
const mode = document.querySelector('meta[name="demo"]').content;
const direct = mode === 'direct';
const drive = mode === 'apps' || direct;
const demo = mode === 'static' || mode === 'true';
const form = byId('search');
// demo:start
const samples = [
  {name: 'Nguyễn Minh An', dob: '1990-04-03', group: 'conference', number: '0123'},
  {name: 'Nguyễn Minh An', dob: '1992-09-18', group: 'diploma', number: '0168'}
];
const examples = [
  ['Hội nghị, hội thảo', 'An toàn người bệnh trong thực hành lâm sàng', '0123', '12/08/2026', '1,5 giờ', 'Hoàn tất', '4 tiết', '11/08/2026'],
  ['Giấy chứng nhận', 'Cập nhật kỹ năng cấp cứu cơ bản', '002-DEMO', '05/07/2026', '16 giờ', 'Đang trình ký', '16 tiết', '03/07/2026'],
  ['Chứng chỉ', 'Chăm sóc và theo dõi người bệnh sau phẫu thuật', '003-DEMO', '20/05/2026', '40 giờ', 'Đang phát CME', '40 tiết', '18/05/2026']
].map(([type,title,number,date,hours,status,periods,endDate]) => ({type,title,number,date,hours,status,periods,endDate}));
const otherExample = [
  {type:'Chứng chỉ', title:'Thực hành kiểm soát nhiễm khuẩn', number:'0168',
    date:'21/09/2026', hours:'24 giờ', status:'Hoàn tất', periods:'24 tiết', endDate:'20/09/2026'}
];
// demo:end
let grant = null;
let timer;
let generation = 0;
let expires = 0;
const minutes = n => n * 60000;

// entry:start
function message(id, text = '') {
  const node = byId(id);
  node.textContent = text;
  node.hidden = !text;
}
// entry:end

function choose(serial) {
  byId('personal').hidden = !serial;
  byId('serial').hidden = serial || direct;
  form.classList.toggle('by-number',serial);
  byId('identity').hidden = byId('identity').disabled = serial;
  byId('document').hidden = byId('document').disabled = !serial;
  message('error');
}

// entry:start
function searching(active) {
  const submit = byId('submit');
  submit.disabled = active;
  for (const id of ['serial','personal','group']) {
    if (byId(id)) byId(id).disabled = active;
  }
  submit.setAttribute('aria-busy',String(active));
  submit.querySelector('span').textContent = active ? 'Đang tra cứu…' : 'Tra cứu';
  for (const input of form.querySelectorAll('input')) input.readOnly = active;
  message('progress',active ? 'Đang kiểm tra thông tin. Vui lòng giữ trang mở.' : '');
}
// entry:end

function retire() {
  generation++;
  clearTimeout(timer);
  grant = null;
  expires = 0;
  form.reset();
  clearRecords();
  byId('sampleResult').textContent = '';
  byId('demo').hidden = !demo;
  byId('summary').textContent = byId('ticket').textContent = '';
  byId('results').hidden = byId('waiting').hidden = true;
  form.hidden = byId('home').hidden = false;
  searching(false);
  byId('check').disabled = false;
  message('pendingNotice');
  choose(false);
}

function deadline(duration) {
  clearTimeout(timer);
  expires = Date.now() + duration;
  timer = setTimeout(retire, duration);
}

// entry:start
function dateISO() {
  const raw = byId('dob').value.trim();
  const parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw) || /^(\d{2})(\d{2})(\d{4})$/.exec(raw);
  if (!parts) return '';
  const [, d, m, y] = parts;
  const iso = [y,m.padStart(2,'0'),d.padStart(2,'0')].join('-');
  const date = new Date(iso + 'T00:00:00Z');
  return +y >= 1900 && date < new Date() && date.toISOString().slice(0,10) === iso ? iso : '';
}

function formatBirth() {
  const iso = dateISO();
  if (iso) byId('dob').value = iso.split('-').reverse().join('/');
}

function collect() {
  const name = byId('name').value.normalize('NFC').trim().replace(/\s+/g,' ');
  byId('name').value = name;
  if (!name) return;
  if (byId('identity').disabled) {
    const number = byId('number').value.trim();
    if (!/^[0-9]{1,20}$/.test(number) || /^0+$/.test(number)) return;
    return {name, group: byId('group').value, number};
  }
  const dob = dateISO();
  if (!dob) {
    message('error', 'Hãy nhập ngày sinh hợp lệ theo dạng ngày/tháng/năm, ví dụ 03/04/1990.');
    byId('dob').focus();
    return;
  }
  return {name, dob};
}
// entry:end

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

// Search only records that the server has released to the current session.
let entries = [];
let visible = [];
let rendered = 0;
const pageSize = 8;
let state = 'all';
let newestFirst = true;
const tabs = document.querySelectorAll('[data-state]');
const fold = text => text.normalize('NFD').toLowerCase().replace(/\p{M}/gu,'')
  .replaceAll('đ','d').replace(/\s+/g,' ').trim();

function clearRecords() {
  if (byId('recordDetail').open) byId('recordDetail').close();
  byId('detailBody').replaceChildren();
  entries = [];
  visible = [];
  rendered = 0;
  byId('more').hidden = true;
  byId('more').textContent = '';
  byId('records').replaceChildren();
  byId('visibleCount').textContent = '';
  for (const tab of tabs) tab.querySelector('span').textContent = '';
  byId('month').options.length = byId('type').options.length = 1;
  byId('query').value = '';
  state = 'all';
  newestFirst = true;
}

function dateBlock(record, date) {
  const block = element('div','');
  block.className = 'date-block';
  if (date) {
    const [day,month,year] = date.split('/');
    block.append(element('strong',day), element('span','TH' + month), element('span',year));
    const prefix = record.endDate ? 'Kết thúc' : 'Ngày cấp';
    block.title = prefix + ' ' + date;
    block.setAttribute('aria-label',block.title);
    if (!record.endDate) block.append(element('small',prefix));
  } else {
    block.classList.add('undated');
    block.textContent = 'Chưa có ngày';
  }
  return block;
}

function periodWords(value) {
  if (!/^[1-9][0-9]{0,3} tiết$/.test(value)) return '';
  const n = parseInt(value,10);
  const digits = 'không một hai ba bốn năm sáu bảy tám chín'.split(' ');
  const parts = [];
  const thousands = Math.floor(n / 1000), hundreds = Math.floor(n / 100) % 10;
  const tens = Math.floor(n / 10) % 10, units = n % 10;
  if (thousands) parts.push(digits[thousands], 'nghìn');
  if (hundreds || (thousands && n % 100)) parts.push(digits[hundreds], 'trăm');
  if (tens > 1) parts.push(digits[tens], 'mươi');
  else if (tens) parts.push('mười');
  else if (units && n >= 100) parts.push('linh');
  if (units === 1 && tens > 1) parts.push('mốt');
  else if (units === 5 && tens) parts.push('lăm');
  else if (units) parts.push(digits[units]);
  return parts.join(' ') + ' tiết học';
}

function showDetails(record) {
  if (!expires || Date.now() >= expires) return retire();
  const detail = record.detail || {};
  const body = byId('detailBody');
  const list = element('dl','');
  function field(label, value, note) {
    const line = element('div','');
    const content = element('dd',value || 'Chưa cập nhật');
    if (note) content.append(element('small',note));
    line.append(element('dt',label),content);
    list.append(line);
  }
  const end = detail.toDate || record.endDate;
  const range = detail.startDate && detail.startDate === end ? end :
    [detail.startDate && 'từ ' + detail.startDate, end && 'đến ' + end].filter(Boolean).join(' ');
  field('Họ và tên',detail.name);
  field('Ngày sinh',detail.dob);
  field('Đơn vị công tác',detail.organization);
  field('Loại hồ sơ',record.type + ' · Số ' + record.number);
  if (detail.format) field('Hình thức',detail.format);
  if (detail.topic && detail.topic !== record.title) field('Chủ đề',detail.topic);
  field('Phụ trách chương trình',detail.instructor);
  field('Thời gian',[detail.duration,range].filter(Boolean).join(', '));
  field('Tổng số tiết học',record.periods,periodWords(record.periods));
  if (record.hours) field('Giờ quy đổi',record.hours);
  field('Tình trạng cấp',record.status,record.date && 'Ngày cấp ' + record.date);
  body.replaceChildren(element('h3',record.title),list);
  byId('recordDetail').showModal();
  byId('recordDetail').scrollTop = 0;
}

byId('recordDetail').addEventListener('close',() => {
  if (!byId('recordDetail').open) byId('detailBody').replaceChildren();
});

function indexRecord(record) {
  const date = record.endDate || record.date;
  const key = date.split('/').reverse().join('');
  const status = !record.status ? 'unknown' : record.status === 'Hoàn tất' ? 'done' : 'pending';
  return {
    record, date, key, month:key.slice(0,6) || 'unknown', type:record.type, status,
    text:fold([record.title,record.type,record.number,record.status,record.detail?.topic || ''].join(' '))
  };
}

function recordCard({record,date,status}) {
  const card = document.createElement('article');
  const content = element('div','');
  const tags = element('div','');
  tags.className = 'tags';
  const chip = element('span',record.status || 'Chưa cập nhật');
  chip.className = status;
  tags.append(chip,element('span',record.type));

  const info = element('div','');
  info.className = 'info';
  info.append(element('span','Số ' + record.number));
  if (record.endDate) info.append(element('span','Kết thúc ' + record.endDate));
  if (record.date) info.append(element('span','Cấp ngày ' + record.date));
  if (record.hours) info.append(element('span',record.hours + ' quy đổi'));
  const title = element('h3','');
  const open = element('button',record.title);
  open.type = 'button';
  open.setAttribute('aria-haspopup','dialog');
  open.setAttribute('aria-label','Xem chi tiết ' + record.title + ', số ' + record.number);
  open.addEventListener('click',() => showDetails(record));
  title.append(open);
  const hint = element('span','Chi tiết ›');
  hint.className = 'open-detail';
  info.append(hint);
  content.append(title,tags,info);

  const total = element('div','');
  total.className = 'periods';
  const value = record.periods ? record.periods.replace(/ tiết$/,'') : '—';
  total.append(element('strong',value),element('span','tiết'));
  if (!record.periods) total.title = 'Chưa cập nhật số tiết';
  card.append(dateBlock(record,date),content,total);
  return card;
}

function appendPage(focusFirst=false) {
  const start = rendered;
  const fragment = document.createDocumentFragment();
  const end = Math.min(start+pageSize,visible.length);
  for (; rendered<end; rendered++) {
    const item = visible[rendered];
    if (!item.card) item.card = recordCard(item);
    fragment.append(item.card);
  }
  byId('records').append(fragment);
  const remaining = visible.length-rendered;
  byId('more').hidden = !remaining;
  byId('more').textContent = remaining ? 'Xem thêm ' + Math.min(pageSize,remaining) + ' hồ sơ' : '';
  byId('visibleCount').textContent = 'Hiển thị ' + rendered + (remaining ? ' / ' + visible.length : '') + ' hồ sơ';
  if (focusFirst && start<end) visible[start].card.querySelector('button').focus();
}

byId('more').addEventListener('click',()=>{
  if (!expires || Date.now()>=expires) return retire();
  appendPage(true);
});

function filterRecords() {
  const words = fold(byId('query').value).split(' ');
  const month = byId('month').value;
  const type = byId('type').value;
  const counts = {all:0,done:0,pending:0,unknown:0};
  visible = [];
  for (const item of entries) {
    if ((month && month !== item.month) || (type && type !== item.type) ||
        !words.every(word=>item.text.includes(word))) continue;
    counts.all++;
    counts[item.status]++;
    if (state==='all' || state===item.status) visible.push(item);
  }
  for (const tab of tabs) {
    const group = tab.dataset.state;
    tab.querySelector('span').textContent = counts[group];
    tab.setAttribute('aria-pressed', String(group === state));
  }
  rendered = 0;
  byId('records').replaceChildren();
  appendPage();
  byId('sort').querySelector('span').textContent = newestFirst ? 'Mới → cũ' : 'Cũ → mới';
  byId('noMatch').hidden = visible.length !== 0;
  byId('reset').hidden = !(words[0] || month || type || state !== 'all');
}

function sortEntries() {
  entries.sort((a,b) => {
    if (!a.key || !b.key) return Number(!a.key) - Number(!b.key);
    return newestFirst ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key);
  });
}

function display(records) {
  retire();
  if (demo) {
    const second = records[0].number === '0168';
    byId('sampleResult').hidden = false;
    byId('sampleResult').textContent = 'Mẫu · ' + (second ? '18/09/1992' : '03/04/1990');
  }
  byId('home').hidden = true;
  byId('results').hidden = false;
  entries = records.map(indexRecord);
  sortEntries();
  const states = new Set(entries.map(item=>item.status));
  for (const tab of tabs) tab.hidden = tab.dataset.state!=='all' && !states.has(tab.dataset.state);
  const months = new Set(entries.map(item => item.month));
  const unknown = months.delete('unknown');
  for (const month of [...months].sort().reverse()) {
    byId('month').add(new Option('Tháng ' + month.slice(4) + '/' + month.slice(0,4),month));
  }
  if (unknown) byId('month').add(new Option('Chưa có ngày','unknown'));
  const types = new Set(entries.map(item => item.type));
  for (const type of [...types].sort((a,b) => a.localeCompare(b,'vi'))) {
    byId('type').add(new Option(type,type));
  }

  // Don't double-count a correction or convert periods into hours.
  let summary = records.length + ' hồ sơ';
  if (records.every(r => r.type !== 'Điều chỉnh và bổ sung' && /^\d+(?:[,.]\d+)? giờ$/.test(r.hours))) {
    const hours = records.reduce((sum,r) => sum + parseFloat(r.hours.replace(',','.')),0);
    summary += ' · ' + hours.toLocaleString('vi-VN') + ' giờ quy đổi';
  }
  byId('summary').textContent = summary;
  filterRecords();
  byId('resultTitle').focus();
  window.scrollTo(0, 0);
  deadline(minutes(5));
}

byId('month').addEventListener('change',filterRecords);
byId('type').addEventListener('change',filterRecords);
tabs.forEach(tab => tab.addEventListener('click',() => {
  state = tab.dataset.state;
  filterRecords();
}));
byId('sort').addEventListener('click',() => {
  newestFirst = !newestFirst;
  sortEntries();
  filterRecords();
});
byId('reset').addEventListener('click',() => {
  state = 'all';
  byId('query').value = byId('month').value = byId('type').value = '';
  filterRecords();
});
async function send(path, data) {
  const response = await fetch('/api/' + path, {
    method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
    referrerPolicy: 'no-referrer', headers: {'Content-Type':'application/json'},
    body: JSON.stringify(data), signal: AbortSignal.timeout(15000)
  });
  if (response.status === 429) throw new Error('limit');
  if (response.status === 403) throw new Error('denied');
  if (response.status === 202) return null;
  if (response.status !== 200) throw new Error();
  return response.json();
}

function problem(error) {
  if (error.message === 'noMatch') return 'Chưa xác định được hồ sơ. Hãy thử nhập đầy đủ họ tên có dấu và kiểm tra ngày sinh theo thứ tự ngày/tháng/năm.';
  if (error.message === 'slowDown') return 'Đã đạt giới hạn tra cứu. Vui lòng thử lại sau.';
  if (error.message === 'timeout') return 'Dịch vụ chưa phản hồi. Mã có thể đã được dùng. Vui lòng liên hệ Phòng Đào tạo nếu cần cấp lại.';
  if (error.message === 'limit') return 'Bạn thao tác quá nhanh. Vui lòng thử lại sau một phút.';
  if (error.message === 'denied') return 'Không thể xác minh yêu cầu. Vui lòng kiểm tra lại hoặc liên hệ Phòng Đào tạo.';
  return 'Không thể kết nối dịch vụ tra cứu. Vui lòng thử lại sau.';
}

async function redeemCode(data) {
  let timeout;
  try {
    return await new Promise((resolve,reject) => {
      timeout = setTimeout(()=>reject(new Error('timeout')),60000);
      google.script.run.withSuccessHandler(resolve).withFailureHandler(()=>reject(new Error())).redeem(data);
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function check() {
  if (!grant || byId('check').disabled) return;
  const current = generation;
  byId('check').disabled = true;
  message('pendingNotice');
  try {
    const result = await send('lookup',grant);
    if (generation !== current) return;
    if (result === null) {
      message('pendingNotice', 'Yêu cầu chưa được duyệt. Hãy xác minh với Phòng Đào tạo.');
    } else {
      display(result.records);
    }
  } catch (error) {
    if (generation === current) message('pendingNotice',problem(error));
  } finally {
    byId('check').disabled = false;
  }
}

form.addEventListener('submit',async event => {
  event.preventDefault();
  if (byId('submit').disabled) return;
  message('error');
  const data = collect();
  if (!data) {
    if (byId('error').hidden) message('error','Hãy kiểm tra các trường đã nhập.');
    return;
  }
  // demo:start
  if (demo) {
    const norm = value => value.normalize('NFC').toLowerCase().replace(/\s+/g,' ');
    const match = samples.findIndex(person => Object.keys(data).every(k =>
      k === 'number' ? +data[k] === +person[k] : norm(data[k]) === norm(person[k])));
    if (match < 0) {
      message('error','Bản thử chỉ nhận thông tin mẫu. Chọn một ngày sinh bên dưới để điền mẫu.');
      return;
    }
    if (mode === 'static') {
      const person = samples[match];
      const rows = match === 0 ? examples : otherExample;
      display(rows.map(record => ({...record, detail: {
        name:person.name, dob:person.dob.split('-').reverse().join('/'),
        organization:match ? 'Bệnh viện Mẫu B' : 'Bệnh viện Mẫu A',
        instructor:'Nhóm giảng viên mô phỏng',
        startDate:({'0123':'11/08/2026','002-DEMO':'02/07/2026','003-DEMO':'14/05/2026','0168':'18/09/2026'})[record.number],
        toDate:record.endDate
      }})));
      return;
    }
  }
  // demo:end
  const current = generation;
  searching(true);
  try {
    if (drive) {
      if (!direct) {
        const code = byId('code').value.replace(/[\s-]/g,'').toUpperCase();
        byId('code').value = '';
        if (!/^[A-F0-9]{32}$/.test(code)) throw new Error('denied');
        data.code = code;
      }
      const response = await redeemCode(data);
      if (current !== generation) return;
      if (response?.limited) throw new Error('slowDown');
      if (!response?.records?.length) throw new Error(direct ? 'noMatch' : 'denied');
      display(response.records);
      return;
    }
    const request = await send('request',data);
    if (current !== generation) return;
    grant = {ticket:request.ticket, secret:request.secret};
    form.reset();
    byId('demo').hidden = true;
    form.hidden = true;
    byId('waiting').hidden = false;
    byId('ticket').textContent = grant.ticket;
    byId('waitingTitle').focus();
    deadline(minutes(30));
    if (demo) await check();
  } catch (error) {
    if (current === generation) message('error',problem(error));
  } finally {
    if (current === generation) searching(false);
  }
});

byId('check').addEventListener('click',check);
byId('personal').addEventListener('click', () => choose(false));
byId('serial').addEventListener('click', () => choose(true));
byId('query').addEventListener('input',filterRecords);
// entry:start
byId('dob').addEventListener('blur',formatBirth);
byId('dob').addEventListener('input',event => {
  if (/^\d{8}$/.test(event.target.value)) formatBirth();
});
document.querySelectorAll('[data-dialog]').forEach(button =>
  button.addEventListener('click',() => byId(button.dataset.dialog).showModal()));
document.querySelectorAll('dialog .close').forEach(button =>
  button.addEventListener('click',() => button.closest('dialog').close()));
// entry:end
document.querySelectorAll('[data-clear]').forEach(button =>
  button.addEventListener('click',() => { retire(); byId('formTitle').focus(); }));
window.addEventListener('pagehide',retire);
window.addEventListener('pageshow',event => { if (event.persisted) retire(); });
document.addEventListener('visibilitychange',() => {
  if (expires && Date.now() >= expires) retire();
});
if (direct) {
  byId('serial').hidden = byId('serialGuide').hidden = true;
  // entry:start
  byId('dob').placeholder = 'DD/MM/YYYY';
  byId('name').placeholder = 'Họ tên đầy đủ, có hoặc không dấu';
  byId('nameGuide').textContent = 'Nhập đầy đủ họ tên và ngày sinh. Bạn có thể nhập không dấu. Nếu có nhiều tên cùng khớp, hãy nhập đúng dấu như trong hồ sơ.';
  byId('notice').textContent = 'Kết quả tự đóng sau 5 phút.';
  byId('realGuide').textContent = 'Nếu hồ sơ thiếu ngày sinh hoặc cần điều chỉnh thông tin, hãy liên hệ Phòng Đào tạo.';
  byId('policy').textContent = 'Trang đối chiếu họ tên và ngày sinh đầy đủ. Người khác biết cả hai thông tin này cũng có thể tra cứu.';
  // entry:end
} else if (drive) {
  byId('access').hidden = byId('access').disabled = false;
  byId('notice').textContent = 'Mã do Phòng Đào tạo cấp sau khi xác minh, dùng một lần trong 30 phút.';
  byId('realGuide').textContent = 'Nhận mã riêng từ Phòng Đào tạo sau khi xác minh danh tính. Dán mã, rồi chọn Tra cứu. Nếu mã đã dùng hoặc hết hạn, hãy liên hệ Phòng Đào tạo.';
  byId('policy').textContent = 'Hệ thống kiểm tra thông tin và mã một lần trên máy chủ Google. Chỉ hồ sơ đã duyệt cho mã đó mới hiển thị.';
}
// demo:start
if (demo) {
  byId('demo').hidden = byId('demoGuide').hidden = false;
  byId('realGuide').hidden = true;
  byId('notice').textContent = 'Bản dùng thử. Vui lòng không nhập thông tin thật.';
  byId('policy').textContent = 'Bản thử chỉ sử dụng dữ liệu giả để minh họa hai người trùng tên.';
  samples.forEach((person,index) => {
    byId(index ? 'sample2' : 'sample').addEventListener('click', () => {
      message('error');
      byId('name').value = person.name;
      byId('dob').value = person.dob.split('-').reverse().join('/');
      byId('number').value = person.number;
      byId('group').value = person.group;
      byId('submit').focus();
    });
  });
}
// demo:end
function connectPortal(main) {
  const channel = main.dataset.portal;
  if (!channel) {
    byId('submit').disabled = false;
    return;
  }
  const origin = 'https://phongdaotaobvtn.github.io';
  if (window.top === window || !/^[0-9a-f]{32}$/.test(channel)) return;
  function accept(event) {
    if (event.source !== window.top || event.origin !== origin ||
        event.data !== 'cme:show:'+channel) return;
    window.removeEventListener('message',accept);
    main.removeAttribute('inert');
    main.hidden = false;
    byId('submit').disabled = false;
    const port = event.ports[0];
    // Older Pages clients still hand the entire UI to Google at startup.
    if (!port) {
      window.top.postMessage('cme:visible:'+channel,origin);
      return;
    }
    port.onmessage = ({data})=>{
      if (!data || typeof data.name!=='string' || data.name.length>120 ||
          !data.name.trim() || typeof data.dob!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.dob)) return;
      port.onmessage = null;
      byId('name').value = data.name;
      byId('dob').value = data.dob.split('-').reverse().join('/');
      port.postMessage('accepted');
      port.close();
      if (direct) form.requestSubmit();
      else byId('code').focus();
    };
    port.postMessage('ready');
  }
  window.addEventListener('message',accept);
  window.top.postMessage('cme:ready:'+channel,origin);
}
connectPortal(document.querySelector('main'));

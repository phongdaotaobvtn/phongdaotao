// Browser smoke test for the built Apps Script portal. Uses synthetic records and a fake RPC.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {chromium} = require('playwright-core');

async function verify(browser,width) {
  const page = await browser.newPage({viewport:{width,height:780},locale:'vi-VN'});
  const errors = [];
  page.setDefaultTimeout(4500);
  page.on('request',()=>errors.push('unexpected request'));
  page.on('pageerror',err=>errors.push(err.message));
  const source = fs.readFileSync('.local/pages/CME.gs.txt','utf8');
  await page.setContent(vm.runInNewContext(source+'\nportalHtml_()'));
  await page.evaluate(()=>{
    window.pending = [];
    let success;
    window.google={script:{run:{
      withSuccessHandler(fn){success=fn;return this;},
      withFailureHandler(){return this;},
      redeem(){window.pending.push(success);}
    }}};
    window.fixture = Array.from({length:60},(_,index)=>({
      type:'Chứng chỉ',title:'Khóa học '+(index+1),number:String(index+1),
      date:'',endDate:'02/01/2026',periods:'960 tiết',hours:'1 giờ',status:'Hoàn tất',
      detail:{name:'Học viên mẫu',dob:'03/04/1990',topic:index===59?'Tiêm chủng':'Thực hành'}
    }));
  });
  const submit = async()=>{
    await page.fill('#name','Học viên mẫu');
    await page.fill('#dob','03041990');
    await page.fill('#code','A'.repeat(32));
    await page.click('#submit');
    assert(await page.isDisabled('#submit'));
    assert(await page.isVisible('#progress'));
    assert.equal(await page.inputValue('#code'),'');
  };
  const finish=()=>page.evaluate(()=>window.pending.shift()({records:window.fixture}));
  const retire=()=>page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await submit();
  await finish();
  const cards=page.locator('article');
  assert.equal(await cards.count(),8);
  assert.match(await cards.first().locator('.info').textContent(),/Kết thúc 02\/01\/2026/);
  assert.equal(await page.textContent('#visibleCount'),'Hiển thị 8 / 60 hồ sơ');
  await page.click('#more');
  assert.equal(await cards.count(),16);
  await page.fill('#query','tiem chung');
  assert.equal(await cards.count(),1);
  assert.equal(await cards.first().locator('h3').textContent(),'Khóa học 60');
  assert(await page.isHidden('#more'));
  await page.click('#reset');
  assert.equal(await cards.count(),8);
  for(let i=0;i<7;i++) await page.click('#more');
  assert.equal(await cards.count(),60);
  assert(await page.isHidden('#more'));
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await cards.last().locator('button').click();
  assert.match(await page.innerText('#detailBody'),/chín trăm sáu mươi/);
  await retire();
  assert.equal(await cards.count(),0);
  assert.equal(await page.textContent('#detailBody'),'');
  assert.equal(await page.textContent('#more'),'');
  await submit();
  await retire();
  await finish();
  assert.equal(await cards.count(),0);
  assert(await page.isHidden('#results'));
  await page.goto('about:blank');
  await page.setContent(vm.runInNewContext(source+'\nportalHtml_(true)'));
  await page.evaluate(()=>{
    window.queries=[];
    let answer;
    window.google={script:{run:{
      withSuccessHandler(done){answer=done;return this;},
      withFailureHandler(){return this;},
      redeem(data){
        window.queries.push(data);
        answer({records:[{type:'Chứng chỉ',title:'Học thử',number:'05',date:'',hours:'',
          status:'Hoàn tất',periods:'4 tiết',detail:{name:data.name,dob:'03/04/1990'}}]});
      }
    }}};
  });
  for (let attempt=0;attempt<2;attempt++){
    assert(await page.isHidden('#code'));
    assert(await page.isHidden('#serial'));
    assert.match(await page.getAttribute('#name','placeholder'),/không dấu/);
    await page.fill('#name',attempt ? '   hoc   vien\u00a0mau    ' : 'Học viên mẫu');
    await page.fill('#dob','03041990');
    await page.click('#submit');
    await page.waitForSelector('#results');
    assert.equal(await cards.count(),1);
    assert.deepEqual(await page.evaluate(()=>window.queries.at(-1)),{name:attempt ? 'hoc vien mau' : 'Học viên mẫu',dob:'1990-04-03'});
    await page.click('#results [data-clear]');
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('OK',width,'progressive cards, filters, detail, cleanup, late RPC');
}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
  try {
    for(const width of [320,390,1366]) await verify(browser,width);
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

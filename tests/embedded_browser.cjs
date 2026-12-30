// Run after the production build. Mock the Google wrapper and its nested sandbox.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {chromium} = require('playwright-core');
const file = name => fs.readFileSync('.local/pages/'+name);
const url = 'https://phongdaotaobvtn.github.io/phongdaotao/';
const google = 'https://script.google.com';
const sandbox = 'https://test-script.googleusercontent.com';
const context = vm.createContext({
  PropertiesService:{getScriptProperties:()=>({getProperty:()=>true})},
  HtmlService:{XFrameOptionsMode:{ALLOWALL:1},createHtmlOutput:html=>({
    html,setTitle(){return this;},addMetaTag(){return this;},setXFrameOptionsMode(mode){this.mode=mode;}
  })}
});
vm.runInContext(file('CME.gs.txt').toString(),context);
const render = portal=>context.doGet({parameter:{portal}});
assert.equal(render().mode,undefined);
assert.equal(render('invalid').mode,undefined);
assert.equal(render('a'.repeat(31)).mode,undefined);
assert.equal(render('a'.repeat(32)+'X').mode,undefined);
assert(!render().html.includes('data-portal='));
assert(render().html.includes('data:image/png;base64,'));
assert(!render('b'.repeat(32)).html.includes('data:image/png;base64,'));
assert(render('a'.repeat(32)).html.includes('<main hidden inert data-portal='));
assert.equal(render('a'.repeat(32)).mode,1);

async function run(browser,origin,mode='normal') {
  let block=mode==='blocked';
  let resume;
  const gate=new Promise(done=>{resume=done;});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(5000);
  const errors=[];
  const assets=[];
  page.on('pageerror',e=>errors.push(e.message));
  const calls=[];
  await page.exposeFunction('noteLookup',data=>calls.push(data));
  await page.addInitScript(()=>{
    window.google={script:{run:{
      withSuccessHandler(done){this.done=done;return this;},
      withFailureHandler(){return this;},
      redeem(data){
        window.noteLookup(data);
        this.done({records:[{type:'Chứng chỉ',title:'Lớp thử',number:'01',date:'',endDate:'',hours:'',periods:'',status:''}]});
      }
    }}};
  });
  await page.route('**/*',async route=>{
    const req=new URL(route.request().url());
    if(req.origin===new URL(origin).origin){
      const name=req.pathname.split('/').pop()||'index.html';
      assets.push(name);
      return route.fulfill({path:'.local/pages/'+name});
    }
    const key=req.searchParams.get('portal');
    if(req.origin===google){
      await gate;
      if(block) return route.fulfill({status:302,headers:{location:'https://accounts.google.com/'}});
      const html='<iframe src="'+sandbox+'/?portal='+key+'"></iframe>';
      return route.fulfill({contentType:'text/html',body:html});
    }
    if(req.origin===sandbox){
      const html=render(key).html;
      return route.fulfill({contentType:'text/html',body:html});
    }
    return route.abort();
  });
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  if(origin===url) {
    assert(await page.isVisible('#name') && await page.isEnabled('#submit'));
    await page.click('[data-dialog="guide"]');
    await page.click('#guide .close');
    await page.fill('#name','  Hoc   Vien Mau  ');
    await page.fill('#dob','31022000');
    await page.click('#submit');
    assert(await page.isVisible('#error'));
    await page.fill('#name','  Hoc   Vien Mau  ');
    await page.fill('#dob','03041990');
    if(mode==='early') {
      await page.click('#submit');
      assert(await page.isDisabled('#submit'));
      assert.deepEqual(calls,[]);
    }
  }
  resume();
  await page.waitForLoadState('load');
  assert(assets.every(name=>['index.html','logo-bvtn.png'].includes(name)));
  assert(!((await page.locator('body').innerText()).includes('Đang tải trang tra cứu…')));
  const portal=page.locator('#portal');
  if(block){
    await page.locator('#login').waitFor({timeout:15000});
    assert(await portal.isHidden());
    assert(await page.isVisible('#retry'));
    block=false;
    await page.click('#retry');
    assert.equal(await page.inputValue('#name'),'  Hoc   Vien Mau  ');
    assert.equal(await page.inputValue('#dob'),'03/04/1990');
    assert(await page.isHidden('#connect'));
  } else {
    const app=page.frames().find(f=>f.url().startsWith(sandbox));
    assert(app);
    if (origin===url) {
      if(mode!=='early') {
        await page.waitForFunction(()=>ready===true);
        assert(await portal.isHidden());
        assert.equal(await page.inputValue('#name'),'  Hoc   Vien Mau  ');
        assert.equal(await page.inputValue('#dob'),'03/04/1990');
        assert.deepEqual(calls,[]);
        await page.click('#submit');
      }
      await portal.waitFor();
      await app.waitForFunction(()=>document.querySelector('header img').naturalWidth>0);
      assert(await page.isHidden('#opening'));
      assert.equal(await app.textContent('#notice'),'Kết quả tự đóng sau 5 phút.');
      await app.locator('#results').waitFor();
      assert.equal(await page.inputValue('#name'),'');
      assert.equal(await page.inputValue('#dob'),'');
      assert.deepEqual(calls,[{name:'Hoc Vien Mau',dob:'1990-04-03'}]);
      assert(!((await page.content()).includes('Lớp thử')));
      await app.click('#results [data-clear]');
      assert(await app.isVisible('#name') && await app.isVisible('#dob'));
      assert(await app.isHidden('#code'));
      assert.equal(page.url(),url);
    } else {
      // Even an active reply by the wrong top-level origin must not open the form.
      await page.evaluate(()=>{
        const frame=document.getElementById('portal');
        const key=new URL(frame.src).searchParams.get('portal');
        frame.contentWindow.frames[0].postMessage('cme:show:'+key,'https://test-script.googleusercontent.com');
      });
      await page.waitForTimeout(150);
      assert(await portal.isHidden());
      assert(await app.isHidden('main'));
      assert(await app.isDisabled('#submit'));
    }
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true});
  try{
    await run(browser,url);
    await run(browser,url,'early');
    await run(browser,'https://example.org/');
    await run(browser,url,'blocked');
    console.log('OK instant entry, early and late submit, denied other origin, Google login retry');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});

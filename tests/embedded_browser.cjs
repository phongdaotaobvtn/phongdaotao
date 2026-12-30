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

async function run(browser,origin,block=false) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(5000);
  const errors=[];
  const assets=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=new URL(route.request().url());
    if(req.origin===new URL(origin).origin){
      const name=req.pathname.split('/').pop()||'index.html';
      assets.push(name);
      return route.fulfill({path:'.local/pages/'+name});
    }
    const key=req.searchParams.get('portal');
    if(req.origin===google){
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
  await page.goto(origin);
  assert(assets.every(name=>['index.html','logo-bvtn.png'].includes(name)));
  assert.equal(await page.textContent('#status'),'Đang tải trang tra cứu…');
  const portal=page.locator('#portal');
  if(block){
    await page.locator('#login').waitFor({timeout:11000});
    assert(await portal.isHidden());
    assert(await page.isVisible('#retry'));
    await page.click('#retry');
    assert.equal(await page.textContent('#status'),'Đang tải trang tra cứu…');
    assert(await page.isHidden('#connect'));
  } else {
    const app=page.frames().find(f=>f.url().startsWith(sandbox));
    assert(app);
    if (origin===url) {
      await portal.waitFor();
      await app.waitForFunction(()=>document.querySelector('header img').naturalWidth>0);
      assert(await page.isHidden('#opening'));
      assert.equal(await app.textContent('#notice'),'Kết quả tự đóng sau 5 phút.');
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
    await run(browser,'https://example.org/');
    await run(browser,url,true);
    console.log('OK official portal, denied other origin, Google login fallback');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});

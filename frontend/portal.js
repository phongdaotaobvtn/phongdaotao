'use strict';

// The only messages exchanged with the Google frame are startup signals.
// Names, dates, codes and results stay in Google's frame.
const app = document.getElementById('portal');
const wait = document.getElementById('opening');
const help = document.getElementById('connect');
const statusText = document.getElementById('status');
const loadingMessage = statusText.textContent;
let channel, timer, waitingForLogin = false;

function start() {
  if (window.top !== window.self) return;
  window.clearTimeout(timer);
  waitingForLogin = false;
  channel = Array.from(crypto.getRandomValues(new Uint8Array(16)),
    n=>n.toString(16).padStart(2,'0')).join('');
  app.hidden = true;
  wait.hidden = false;
  help.hidden = true;
  statusText.textContent = loadingMessage;
  app.src = app.dataset.url + '?portal=' + channel;
  timer = window.setTimeout(()=>{
    statusText.textContent = 'Chưa kết nối được với Google. Nếu đã đăng nhập, hãy thử lại.';
    help.hidden = false;
  },8000);
}

function fromApp(source) {
  // HtmlService nests the actual form inside its own Google sandbox.
  for (let depth=0; source && depth<6; depth++) {
    if (source === app.contentWindow) return true;
    if (source === window) break;
    source = source.parent;
  }
  return false;
}

window.addEventListener('message',event=>{
  if (!channel || typeof event.data !== 'string' ||
      !/^https:\/\/(?:script\.google\.com|[a-z0-9.-]+\.googleusercontent\.com)$/.test(event.origin) ||
      !fromApp(event.source)) return;
  if (event.data === 'cme:ready:'+channel) {
    event.source.postMessage('cme:show:'+channel,event.origin);
  } else if (event.data === 'cme:visible:'+channel) {
    window.clearTimeout(timer);
    wait.hidden = true;
    app.hidden = false;
    channel = null;
    waitingForLogin = false;
  }
});
document.getElementById('retry').addEventListener('click',start);
document.getElementById('login').addEventListener('click',()=>{waitingForLogin=true;});
window.addEventListener('focus',()=>{if (waitingForLogin) start();});
window.addEventListener('pageshow',event=>{if (event.persisted) start();});
start();

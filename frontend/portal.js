'use strict';

const byId = id => document.getElementById(id);
const form = byId('search');
// Shared entry form code is inserted here at build time.
const app = byId('portal');
const opening = byId('opening');
const help = byId('connect');
let channel, port, timer, pending, ready, sent, waitingForLogin;

function disconnect() {
  clearTimeout(timer);
  port?.close();
  port = channel = pending = null;
  ready = sent = waitingForLogin = false;
}

function unavailable() {
  disconnect();
  searching(false);
  help.hidden = false;
}

function submitWhenReady() {
  if (!ready || !pending || sent) return;
  sent = true;
  // One dedicated channel, one user-initiated submission. No results cross back.
  port.postMessage(pending);
  pending = null;
  timer = setTimeout(unavailable,5000);
}

function start() {
  if (window.top !== window.self) return;
  disconnect();
  channel = Array.from(crypto.getRandomValues(new Uint8Array(16)),
    n=>n.toString(16).padStart(2,'0')).join('');
  app.hidden = true;
  opening.hidden = false;
  help.hidden = true;
  message('error');
  searching(false);
  app.src = app.dataset.url + '?portal=' + channel;
  timer = setTimeout(unavailable,12000);
}

form.addEventListener('submit',event=>{
  event.preventDefault();
  if (pending || sent || window.top!==window) return;
  message('error');
  const data = collect();
  if (!data) {
    if (byId('error').hidden) message('error','Vui lòng nhập đầy đủ họ tên.');
    return;
  }
  if (!channel) start();
  formatBirth();
  pending = data;
  searching(true);
  submitWhenReady();
});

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
  if (!channel || port || event.data !== 'cme:ready:'+channel ||
      !/^https:\/\/(?:script\.google\.com|(?:[a-z0-9-]+[.-])?script\.googleusercontent\.com)$/.test(event.origin) ||
      !fromApp(event.source)) return;
  const link = new MessageChannel();
  port = link.port1;
  port.onmessage = ({data})=>{
    if (port!==link.port1) return;
    if (data==='ready' && !ready) {
      clearTimeout(timer);
      ready = true;
      submitWhenReady();
    } else if (data==='accepted' && sent) {
      disconnect();
      form.reset();
      document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
      opening.hidden = true;
      app.hidden = false;
      app.focus();
    }
  };
  event.source.postMessage('cme:show:'+channel,event.origin,[link.port2]);
});
document.getElementById('retry').addEventListener('click',start);
document.getElementById('login').addEventListener('click',()=>{waitingForLogin=true;});
window.addEventListener('focus',()=>{if (waitingForLogin) start();});
window.addEventListener('pagehide',()=>{
  disconnect();
  form.reset();
  app.hidden = true;
});
window.addEventListener('pageshow',event=>{if (event.persisted) start();});
start();

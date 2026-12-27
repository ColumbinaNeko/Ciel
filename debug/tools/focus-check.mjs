import assert from "node:assert/strict";
import {preview,build} from 'vite';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../../',import.meta.url)));
const outDir=mkdtempSync(join(tmpdir(),'ciel-preview-'));
await build({build:{outDir},logLevel:'error'});
const server=await preview({build:{outDir},preview:{host:'127.0.0.1',port:5237,open:false}});

const url='http://127.0.0.1:5237/';
const profile=mkdtempSync(join(tmpdir(),'ciel-focus-'));let port;
const child=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--no-first-run','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sockets=[];
async function tab(){
const t=await (await fetch('http://127.0.0.1:'+port+'/json/new?'+url,{method:'PUT'})).json();
const ws=new WebSocket(t.webSocketDebuggerUrl);sockets.push(ws);
await new Promise(r=>ws.onopen=r);
let id=0;

const callbacks=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id)callbacks.get(m.id)?.(m.result)};
const send=(method,params={})=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(method)),6000);callbacks.set(++id,r=>{clearTimeout(timer);resolve(r)});ws.send(JSON.stringify({id,method,params}))});
const run=async expression=>(await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true})).result.value;
await send('Page.bringToFront');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
const wait=async selector=>{for(let i=0;i<100;i++){if(await run('!!document.querySelector('+JSON.stringify(selector)+')'))return;await sleep(100)}throw Error(await run("document.body.innerText.slice(0,300)"))};
const click=async (selector,drag=false)=>{
await wait(selector);
const {x,y}=await run("(()=>{const r=document.querySelector("+JSON.stringify(selector)+").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
for(const type of ['mousePressed',...(drag?['mouseMoved']:[]),'mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:x+(type!=='mousePressed'&&drag?40:0),y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
await sleep(120)};
const key=async (code,k,n,modifiers=0)=>{for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,code,key:k,windowsVirtualKeyCode:n,modifiers,text:type==='keyDown'&&code==='Enter'?'\r':undefined});await sleep(150)};
mkdirSync('debug/screenshots',{recursive:true});
const snap=async name=>writeFileSync('debug/screenshots/after-'+name+'.png',Buffer.from((await send('Page.captureScreenshot')).data,'base64'));
const state=async label=>console.log(label,JSON.stringify(await run("(()=>{const a=document.activeElement;return [a.tagName,a.type,a.className,a.matches(':focus-visible'),getComputedStyle(a).outline,document.querySelector('.cm-ctrl.play')?.textContent,document.querySelector('.cm-now-title')?.textContent,window.last]})()")));
await sleep(1100);console.log(await run('document.body.innerText.slice(0,90)'));await click('.cm-row');
await run("window.rates=[];const prop=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'playbackRate');Object.defineProperty(HTMLMediaElement.prototype,'playbackRate',{...prop,set(v){rates.push(v);prop.set.call(this,v)}});true");
await run("window.addEventListener('keydown',e=>setTimeout(()=>window.last=[e.code,e.defaultPrevented,e.target.tagName],0))");
await sleep(450);
await click('.cm-progress input',true);
await state('drag');assert.equal(await run('document.activeElement.tagName'),'BODY');await key('Space',' ',32);await state('space');await snap('focus-library');
await key('ArrowRight','ArrowRight',39);await state('right');
await key('Slash','/',191);await state('slash');await key('Escape','Escape',27);await state('esc');
await click('.cm-rate input');await key('Tab','Tab',9);await state('tab');await key('ArrowLeft','ArrowLeft',37);await state('left');
await key('Tab','Tab',9);await key('Tab','Tab',9);await state('tab-enter');await key('Enter','Enter',13);await state('enter-focused');
assert.equal(await run('last[1]'),false,'Enter must activate the focused button');await wait('.ce-root');await sleep(1000);await snap('focus-editor');
const transport=()=>run("document.querySelector('button[aria-label=播放音频],button[aria-label=暂停播放]')?.ariaLabel");
const initial=await transport();
assert.ok(initial);
await key('Space',' ',32,2);assert.equal(await transport(),initial);await state('ctrl-space');console.log('transport',await run("document.querySelector('.ce-root').innerText.slice(-180)"));
await key('Space',' ',32);await state('space-editor');assert.notEqual(await transport(),initial);
await send("Input.dispatchKeyEvent",{type:"rawKeyDown",code:"KeyS",key:"s",windowsVirtualKeyCode:83});await sleep(200);
await run("window.dispatchEvent(new Event('blur'))");await sleep(150);assert.equal(await run('rates.includes(0.25)&&rates.at(-1)===1'),true);
await send("Input.dispatchKeyEvent",{type:"keyUp",code:"KeyS",key:"s",windowsVirtualKeyCode:83});
await key('F3','F3',114);await sleep(220);
await run("window.calls=0;const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.calls++;return play.call(this)};window.events=[];for(const t of ['play','pause'])document.addEventListener(t,()=>events.push(t),true)");
const beforeTiming=await transport();await key('Space',' ',32);await sleep(350);assert.notEqual(await transport(),beforeTiming,'timing should toggle playback once');
console.log("timing",await run("[calls,events,document.querySelector('.ce-root').innerText.slice(0,110)]"));
await key('F1','F1',112);await sleep(150);
await run("Array.from(document.querySelectorAll('button')).find(e=>e.innerText.includes('偏好设置'))?.click()");
await wait('.cs-search-input');
await snap('focus-settings');
await key('Space',' ',32);await state('embedded-space');assert.equal(await run('last[1]'),false);
await key('KeyF','f',70,2);await key('Escape','Escape',27);console.log('search closed',await run("[!!document.querySelector('.cs-search-input'),document.activeElement.tagName]"));
console.log("switches",await run("Array.from(document.querySelectorAll('.cs-switch')).slice(0,2).map(x=>[x.className,getComputedStyle(x).backgroundColor,getComputedStyle(x.firstChild).backgroundColor])"));
await run("document.getElementById('cs-tab-editor').click()");await sleep(200);await run("document.querySelector('.cs-keybtn')?.scrollIntoView({block:'center'})");
await sleep(250);console.log('keys',await run("document.querySelector('.cs-keybtn')?.outerHTML"));
if(await run("!!document.querySelector('.cs-keybtn')")){
await click('.cs-keybtn');await key('KeyJ','j',74,2);console.log('ctrl+j binding',await run("document.querySelector('.cs-keybtn')?.innerText"));
await snap('focus-keys');await key('Tab','Tab',9);assert.equal(await run("document.querySelector('.cs-keybtn').innerText"),'/');console.log('tab binding',await run("document.querySelector('.cs-keybtn')?.innerText"));
}
await run("Array.from(document.querySelectorAll('.cs-keybtn')).filter(b=>b.ariaLabel.startsWith('播放 / 暂停')).at(-1).click()");
await sleep(100);
await key('KeyJ','j',74);
assert.equal(await run("Array.from(document.querySelectorAll('.cs-keybtn')).filter(b=>b.ariaLabel.startsWith('播放 / 暂停')).at(-1).innerText"),"J");
await run("document.activeElement.blur()");await key('Escape','Escape',27);await state('settings-esc');assert.equal(await run("!!document.querySelector('.ce-root')&&!document.querySelector('.cs-search-input')"),true);console.log('after esc',await run("[!!document.querySelector('.ce-root'),!!document.querySelector('.cs-search-input'),document.body.innerText.slice(0,60)]"));
await key("F3","F3",114);
await wait(".timing-view");
const beforeRebind=await transport();
await key("Space"," ",32);
assert.equal(await transport(),beforeRebind,"old Space must not play in timing");
await key("KeyJ","j",74);
assert.notEqual(await transport(),beforeRebind,"new J must work in timing");
console.log("Focus and rebinding checks passed");
}
try{
for(let i=0;i<80;i++){try{port=Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);await fetch('http://127.0.0.1:'+port+'/json/list');break}catch{await sleep(100)}}
await tab()
}finally{for(const ws of sockets)ws.close();child.kill();server.httpServer.closeAllConnections();server.httpServer.close()}

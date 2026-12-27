import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildSync} from 'esbuild';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../../',import.meta.url)));
const code=buildSync({stdin:{contents:"export * from './app/storage';export * from './app/projectRepository';export * from './editor/lib/sv';export * from './editor/lib/saveEditedSet';export * from './editor/osuEdit'",resolveDir:process.cwd()},bundle:true,format:'iife',globalName:'c',write:false,logLevel:'silent'}).outputFiles[0].text;
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/bundle.js'?'application/javascript':'text/html');res.end(req.url==='/bundle.js'?code:'<script src="/bundle.js"></script>')});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/';
const child=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--no-first-run','--disable-gpu','--remote-debugging-port=9498','--user-data-dir='+mkdtempSync(join(tmpdir(),'ciel-recheck-')),'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sockets=[];
async function tab(){
const t=await (await fetch('http://127.0.0.1:9498/json/new?'+url,{method:'PUT'})).json();
const ws=new WebSocket(t.webSocketDebuggerUrl);sockets.push(ws);
await new Promise(r=>ws.onopen=r);
let id=0;
const run=expression=>new Promise((r,j)=>{ws.onmessage=e=>{let m=JSON.parse(e.data);if(m.id===id){if(m.result.exceptionDetails)j(Error(m.result.exceptionDetails.exception.description));else r(m.result.result.value)}};ws.send(JSON.stringify({method:'Runtime.evaluate',id:++id,params:{expression,awaitPromise:true,returnByValue:true}}))});
for(let i=0;i<100;i++){if(await run('typeof c==="object"'))break;await sleep(100)}
await run('c.initDesktopStorage()');return run
}
try{
for(let i=0;i<80;i++){try{await fetch('http://127.0.0.1:9498/json/list');break}catch{await sleep(100)}}
const a=await tab(),b=await tab();
await a("c.writeLocalChartText('set','A','first')");
console.log('after A',await (await tab())("c.readLocalChartText('set','A')"));
assert.equal(await b('c.writeJSON(c.STORAGE_KEYS.favs,["favorite"])'),false);
const d=await tab();console.log('fresh after unrelated B',await d("[c.readLocalChartText('set','A'),c.readStorage(c.STORAGE_KEYS.favs)]"));
console.log('SV',await d(`(()=>{let p=[{time:0,bpm:120,uninherited:true},{time:1000,bpm:240,uninherited:true}];return [c.dominantBpm(p,60000),c.effectiveRateAt(c.buildSvMap(p,{endMs:60000}),30000)]})()`));
await a("c.writeLocalChartText('set','C','third'); c.saveLocalProjects([{folder:'set',diffs:[{file:'C'}]}]);c.writeLocalChartText('set','C','fourth');localStorage.setItem(JSON.parse(localStorage.getItem('ciel_data.txn.manifest')).files['library/charts.json'],'{bad')");
const e=await tab();console.log('corrupt',await e("c.writeJSON(c.STORAGE_KEYS.language,'en');[c.loadLocalProjects().length,c.readLocalChartText('set','C'),localStorage.getItem(JSON.parse(localStorage.getItem('ciel_data.txn.manifest')).files['library/charts.json'])]"));
assert.equal(await d("c.readLocalChartText('set','A')"),'first');
assert.equal(await e("c.readLocalChartText('set','C')"),'third');
assert.equal(await e("localStorage.getItem(JSON.parse(localStorage.getItem('ciel_data.txn.manifest')).files['library/charts.json'])"),'{bad');
}finally{for(const ws of sockets)ws.close();child.kill();server.closeAllConnections();server.close()}

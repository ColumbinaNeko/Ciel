/** 通过远程调试端口触发一次真实的 plugin:window|close，并收集关闭失败时的控制台报错（诊断用）。 */
const port = process.argv[2] || '9229';
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
let nextId = 1; const pending = new Map(); const events = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method && /exception|console|Log\.entryAdded/.test(m.method)) { events.push(m); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const send = (method, params) => new Promise((res) => { const id = nextId++; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
const r = await send('Runtime.evaluate', { expression: "window.__TAURI_INTERNALS__.invoke('plugin:window|close',{label:'main'}).then(()=> 'close-ok').catch(e=>'close-err: '+String(e))", awaitPromise: true, returnByValue: true });
console.log('invoke result:', JSON.stringify(r.result?.result?.value ?? r.result));
await new Promise((res) => setTimeout(res, 1500));
for (const m of events) console.log(m.method, JSON.stringify(m.params).slice(0, 600));
try { const after = await Promise.race([send('Runtime.evaluate', { expression: '1+1', returnByValue: true }), new Promise((res) => setTimeout(() => res('timeout'), 500))]); console.log('page still alive:', JSON.stringify(after.result?.result?.value ?? after)); } catch (e) { console.log('page gone:', String(e)); }
ws.close();

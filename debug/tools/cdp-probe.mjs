/** 用 WebView2 的远程调试端口跑一段表达式（诊断用）：node debug/tools/cdp-probe.mjs <端口> '<js 表达式>' */
const port = process.argv[2] || '9229';
const expr = process.argv[3] || '1';
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((t) => t.type === 'page');
if (!target) { console.error('no page target'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
let nextId = 1; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const send = (method, params) => new Promise((res) => { const id = nextId++; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) console.error(JSON.stringify(r.result.exceptionDetails));
console.log(JSON.stringify(r.result?.result?.value ?? r.result ?? r, null, 2));
ws.close();

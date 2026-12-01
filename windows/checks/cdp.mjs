// Minimal Chrome DevTools Protocol client for driving a debug build of Lumina.
// Debug builds expose WebView2's DevTools on 127.0.0.1:9223 (release builds do not).
//
//   node checks/cdp.mjs targets
//   node checks/cdp.mjs eval <page> "<js expression>"
//   node checks/cdp.mjs shot <page> <file.png>
//
// <page> is a substring of the page URL, e.g. studio.html, wallpaper.html, widget.html.

import { writeFileSync } from 'node:fs';

const PORT = process.env.LUMINA_CDP_PORT || 9223;

export async function targets() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  return (await res.json()).filter((t) => t.type === 'page');
}

export async function connect(match, index = 0) {
  const list = (await targets()).filter((t) => t.url.includes(match));
  const target = list[index];
  if (!target) throw new Error(`no page matching "${match}" (have: ${(await targets()).map((t) => t.url).join(', ')})`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('websocket failed'));
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return {
    target,
    send,
    close: () => ws.close(),
    /// Evaluates an expression (may be async) and returns its JSON value.
    async eval(expression) {
      const result = await send('Runtime.evaluate', {
        expression: `(async () => { return (${expression}); })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      }
      return result.result.value;
    },
    async screenshot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(file, Buffer.from(data, 'base64'));
      return file;
    },
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (import.meta.url === `file:///${process.argv[1].replaceAll('\\', '/')}`) {
  const [cmd, page, arg] = process.argv.slice(2);
  if (cmd === 'targets') {
    for (const t of await targets()) console.log(t.url, '|', t.title);
  } else {
    const c = await connect(page);
    if (cmd === 'eval') console.log(JSON.stringify(await c.eval(arg), null, 2));
    if (cmd === 'shot') console.log(await c.screenshot(arg));
    c.close();
  }
}

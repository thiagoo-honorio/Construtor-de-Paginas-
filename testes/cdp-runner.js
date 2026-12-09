// Runner mínimo de Chrome/DevTools Protocol usado pela suíte de testes.
// Sem dependências externas: inicia o Chrome headless, abre uma página file://
// e executa uma expressão no contexto dela. Use CHROME_PATH para trocar o executável.
const { spawn, spawnSync } = require('child_process');
const http = require('http');
const fs = require('fs');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(new Error('JSON inválido: ' + d.slice(0, 200))); } });
    }).on('error', reject);
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    };
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('Falha no WebSocket do DevTools'));
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch (e) { /* já fechado */ } }
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    return { __exception: r.exceptionDetails.text || 'excecao', detalhes: r.exceptionDetails };
  }
  return r.result ? r.result.value : undefined;
}

async function runScenario(opts) {
  const port = 9400 + Math.floor(Math.random() * 400);
  const args = [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--disable-extensions', '--allow-file-access-from-files', '--window-size=1440,900',
    '--remote-allow-origins=*', `--remote-debugging-port=${port}`,
    `--user-data-dir=${opts.profile}`, 'about:blank'
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); });
  let cdp = null;
  try {
    let list = null;
    for (let i = 0; i < 120; i++) {
      try {
        list = await httpJson(`http://127.0.0.1:${port}/json/list`);
        if (list && list.length) break;
      } catch (e) { /* Chrome ainda subindo */ }
      await sleep(100);
    }
    if (!list || !list.length) throw new Error('DevTools não respondeu. stderr=' + stderr.slice(-1500));
    const page = list.find((t) => t.type === 'page') || list[0];
    cdp = new CDP(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    // Sem isso o Chrome headless considera a janela sem foco e não dispara focus/focusin.
    try { await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (e) { /* opcional */ }
    if (opts.viewport) {
      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: opts.viewport.width,
          height: opts.viewport.height,
          deviceScaleFactor: opts.viewport.scale || 1,
          mobile: !!opts.viewport.mobile
        });
      } catch (e) { /* opcional */ }
    }
    if (opts.prelude) await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: opts.prelude });

    const loadPromise = new Promise((resolve) => {
      const iv = setInterval(() => {
        const loads = cdp.events.filter((e) => e.method === 'Page.loadEventFired').length;
        if (loads > 0) { clearInterval(iv); resolve(); }
      }, 50);
      setTimeout(() => { clearInterval(iv); resolve(); }, opts.waitMs || 8000);
    });
    await cdp.send('Page.navigate', { url: opts.url });
    await loadPromise;

    const start = Date.now();
    let cond = false;
    while (Date.now() - start < (opts.waitMs || 8000)) {
      const ok = await evaluate(cdp, `(function(){try{return !!(${opts.waitFor || 'true'});}catch(e){return false;}})()`);
      if (ok === true) { cond = true; break; }
      await sleep(100);
    }
    await sleep(opts.settleMs == null ? 400 : opts.settleMs);

    const result = opts.action ? await evaluate(cdp, `(function(){try{ ${opts.action} }catch(e){return {erro:String((e&&e.stack)||e)};}})()`) : null;
    const erros = await evaluate(cdp, 'JSON.stringify(window.__apbErros||[])');
    return { cond, result, erros, stderr };
  } finally {
    if (cdp) cdp.close();
    try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* já encerrado */ }
    try { proc.kill(); } catch (e) { /* já encerrado */ }
  }
}

module.exports = { runScenario, sleep, CHROME, fs };

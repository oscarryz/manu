// Runs a test in a real Chrome without a window, with the real extension.
//
// Two things are pretended, so a test never touches the real blog: the website and GitHub. Both are the same
// list of files in memory (site.mjs), as if every publish reached the website at once.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeSite, pretendGitHub } from './site.mjs';

const EXTENSION = fileURLToPath(new URL('../../chrome-extension', import.meta.url));
const CHROME = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(p => p && existsSync(p));
const KEYS = { Enter: 13, Escape: 27, Backspace: 8, Tab: 9, ArrowDown: 40, End: 35 };
const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function until(f, what = f) {
  for (let i = 0; i < 100; i++) { const v = await Promise.resolve().then(f).catch(() => null); if (v) return v; await sleep(50); }
  throw new Error('Waited too long for ' + what);
}

export function browserTest(name, run, site = makeSite()) {
  test(name, { timeout: 60_000 }, async t => {
    const temp = mkdtempSync(join(tmpdir(), 'manu-')), chrome = {};
    t.after(async () => {
      await chrome.close?.();
      rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    const p = await start(chrome, temp, site);
    await run(p);
    assert.deepEqual(p.errors, [], 'the page reported errors');
  });
}

export async function start(chrome, temp, site, { online = false } = {}) {
  if (!CHROME) throw new Error('Chrome was not found. Say where it is with CHROME=/path/to/chrome');
  const program = spawn(CHROME, ['--headless=new', '--no-first-run', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--window-size=1280,1000', `--user-data-dir=${join(temp, 'chrome')}`, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const closed = new Promise(r => program.on('exit', r));
  chrome.close = () => { program.kill(); return closed; };

  /* ---------- talking to Chrome ---------- */
  const waiting = new Map(), events = {};
  let last = 0, rest = '';
  const say = (sessionId, method, params = {}) => new Promise((ok, no) => {
    waiting.set(++last, { ok, no, method });
    program.stdio[3].write(JSON.stringify({ id: last, method, params, sessionId }) + '\0');
  });
  program.stdio[4].on('data', data => {
    const parts = (rest + data).split('\0');
    rest = parts.pop();
    for (const part of parts) {
      const d = JSON.parse(part);
      if (!d.id) { events[d.method]?.(d.params, d.sessionId); continue; }
      const w = waiting.get(d.id);
      waiting.delete(d.id);
      d.error ? w.no(new Error(`${w.method}: ${d.error.message}`)) : w.ok(d.result);
    }
  });
  const attach = async targetId => (await say(undefined, 'Target.attachToTarget', { targetId, flatten: true })).sessionId;
  const targets = async () => (await say(undefined, 'Target.getTargets')).targetInfos;
  const evaluate = async (session, f, ...args) => {
    const r = await say(session, 'Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };

  /* ---------- the extension, the website and GitHub ---------- */
  const { id } = await say(undefined, 'Extensions.loadUnpacked', { path: EXTENSION });
  const page = await attach((await until(async () => (await targets()).find(t => t.type === 'page'))).targetId);
  const worker = await attach((await until(async () => (await targets()).find(t => t.type === 'service_worker' && t.url.includes(id)))).targetId);
  const github = pretendGitHub(site);
  const p = { site, github, temp, extension: id, sleep, until, errors: [], live: null };   // live: what the website still shows, if it's behind
  events['Fetch.requestPaused'] = async ({ requestId, request }, session) => {
    const url = new URL(request.url);
    let status = 404, body = 'Not found', type = 'text/plain';
    if (url.hostname === 'api.github.com') {
      [status, body] = github.answer(request.method, url, request.postData ? JSON.parse(request.postData) : null, request.headers);
      type = 'application/json';
      body = JSON.stringify(body);
    } else if (url.hostname === 'oscarryz.com') {
      const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1), files = p.live ?? site.files;
      if (files.has(path)) { status = 200; body = files.get(path); type = TYPES[path.split('.').at(-1)] ?? type; }
    } else if (online) return say(session, 'Fetch.continueRequest', { requestId });
    say(session, 'Fetch.fulfillRequest', {
      requestId, responseCode: status, body: Buffer.from(body).toString('base64'),
      responseHeaders: [{ name: 'Content-Type', value: type }, { name: 'Access-Control-Allow-Origin', value: '*' }],
    }).catch(() => {});
  };
  events['Runtime.exceptionThrown'] = e => p.errors.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text);
  events['Runtime.consoleAPICalled'] = e => { if (['error', 'warning'].includes(e.type)) p.errors.push(e.args.map(a => a.description ?? a.value).join(' ')); };
  let loaded, dragged;
  events['Page.loadEventFired'] = () => loaded?.();
  events['Input.dragIntercepted'] = e => { dragged = e.data; };
  for (const s of [page, worker]) { await say(s, 'Runtime.enable'); await say(s, 'Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] }); }
  await say(page, 'Page.enable');
  p.worker = (f, ...args) => evaluate(worker, f, ...args);
  await until(() => p.worker(() => !!chrome.storage), 'the extension');
  await p.worker(() => chrome.storage.sync.set({ token: 'secret' }));

  /* ---------- the page ---------- */
  const send = (method, params) => say(page, method, params);
  p.send = send;
  p.run = (f, ...args) => evaluate(page, f, ...args);
  p.size = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
  p.open = async path => {
    for (const url of ['about:blank', 'https://oscarryz.com' + path]) {     // leaves first, or the same address wouldn't load again
      const done = new Promise(r => { loaded = r; });
      await send('Page.navigate', { url });
      await done;
    }
    await p.until(() => p.run(() => !!document.querySelector('.manu-bar')));
    await sleep(150);
  };
  p.text = s => p.run(s => document.querySelector(s)?.textContent ?? null, s);
  p.html = () => p.run(() => document.querySelector('#context-text').innerHTML);
  p.draft = async (key = 'new') => { await sleep(650); return (await p.worker(k => chrome.storage.local.get(k), 'draft:' + key))['draft:' + key]; };
  p.buttons = () => p.run(() => [...document.querySelectorAll('.manu-bar button')].filter(b => !b.hidden).map(b => b.textContent));
  p.says = text => p.until(async () => (await p.text('.manu-whisper.on'))?.includes(text), 'the message ' + text);
  p.shot = async file => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

  /* ---------- mouse and keys ---------- */
  const mouse = (type, x, y, more) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...more });
  const drag = (type, x, y, data) => send('Input.dispatchDragEvent', { type, x, y, data });
  p.box = (s, nth = 0) => p.run((s, nth) => { const { left, top, right, bottom, width, height } = [...document.querySelectorAll(s)].at(nth).getBoundingClientRect(); return { left, top, right, bottom, width, height }; }, s, nth);
  p.middle = async (s, nth) => { const b = await p.box(s, nth); return [(b.left + b.right) / 2, (b.top + b.bottom) / 2]; };
  p.click = async (x, y, times = 1) => {
    await mouse('mouseMoved', x, y, { button: 'none' });
    for (let clickCount = 1; clickCount <= times; clickCount++) { await mouse('mousePressed', x, y, { clickCount }); await mouse('mouseReleased', x, y, { clickCount }); }
    await sleep(100);
  };
  p.press = async (s, { nth = 0, times = 1 } = {}) => p.click(...await p.middle(s, nth), times);
  p.button = async label => {
    const i = await p.until(async () => 1 + await p.run(l => [...document.querySelectorAll('.manu button')].findIndex(b => b.textContent === l && !b.hidden && !b.disabled), label), 'the button ' + label);
    await p.press('.manu button', { nth: i - 1 });
  };
  p.key = async (key, modifiers = 0) => {
    const k = { key, modifiers, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, windowsVirtualKeyCode: KEYS[key] ?? key.toUpperCase().charCodeAt(0) };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
    await sleep(30);
  };
  // One character at a time, because Markdown is recognised while typing. \n is Enter.
  p.type = async text => {
    for (const c of text) {
      if (c === '\n') await p.key('Enter');
      else { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: c }); }
    }
    await sleep(50);
  };
  p.over = async (files, x, y) => { for (const type of ['dragEnter', 'dragOver']) await drag(type, x, y, { items: [], files, dragOperationsMask: 1 }); await sleep(250); };
  p.drop = async (files, x, y) => {
    const before = (await p.html()).split('<img').length;
    await p.over(files, x, y);
    await drag('drop', x, y, { items: [], files, dragOperationsMask: 1 });
    await p.until(async () => (await p.html()).split('<img').length > before, 'the photo');
  };
  p.drag = async ([x, y], [toX, toY]) => {
    dragged = null;
    await send('Input.setInterceptDrags', { enabled: true });
    await mouse('mouseMoved', x, y, { button: 'none' });
    await sleep(100);
    await mouse('mousePressed', x, y, { clickCount: 1 });
    for (const d of [15, 40]) await mouse('mouseMoved', x + d, y + d / 4, { buttons: 1 });
    await until(() => dragged, 'the drag');
    for (const type of ['dragEnter', 'dragOver', 'drop']) await drag(type, toX, toY, dragged);
    await mouse('mouseReleased', 5, 5);
    await send('Input.setInterceptDrags', { enabled: false });
    await sleep(200);
  };
  return p;
}

// Does what the pages ask for: publishing a draft, and making the whole site again. The token never leaves here.
import { getConfig } from './config.js';
import { commit } from './github.js';
import { allPages, publish } from './publish.js';

// An entry needs these to look right. They are published with every entry.
const STYLES = ['css/main.css', 'js/entries.js'];

// Everything else the site uses. "Rebuild Site" publishes these too, and every entry. About me isn't here: it's edited on the site.
const ASSETS = [
  'css/all.css',
  'img/favicon.ico',
  'img/or-logo.png',
  'img/about-me.png',
  ...['fa-brands-400', 'fa-regular-400', 'fa-solid-900'].flatMap(f => ['eot', 'svg', 'ttf', 'woff', 'woff2'].map(e => `webfonts/${f}.${e}`)),
];

const actions = {
  PUBLISH: async ({ draft }) => publish(await getConfig(), draft, await bundled(STYLES)),
  REBUILD: async () => {
    const files = await bundled([...STYLES, ...ASSETS]);
    await commit(await getConfig(), 'Rebuild site', async site => {
      files.push(...allPages(JSON.parse(await site.read('feed.json'))));
      return files;
    });
    return { total: files.length };
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, answer) => {
  actions[msg.type]?.(msg).then(answer, e => { console.error(e); answer({ error: e.message, conflict: e.conflict }); });
  return true;                                           // the answer comes later
});

const bundled = paths => Promise.all(paths.map(async path => {
  const r = await fetch(chrome.runtime.getURL(path));
  if (/\.(css|js|html)$/.test(path)) return { path, text: await r.text() };
  const bytes = new Uint8Array(await r.arrayBuffer());
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return { path, base64: btoa(s) };
}));

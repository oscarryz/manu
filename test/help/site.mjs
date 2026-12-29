// A small made-up blog, and a pretend GitHub that keeps it.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const bundled = path => readFileSync(new URL('../../chrome-extension/' + path, import.meta.url));

// Pages as they were published before the editor was on the page: with buttons, and without data-modified.
const oldPage = ({ id, title, content_html }) => `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" /><title>${title}</title><link rel="stylesheet" href="css/main.css" />
<script async src="js/entries.js"></script></head><body><div class="grid-container">
<footer class="footer"><nav id="footer-nav"><a href="about-me.html">About me</a> <a href="/feed.json">JSON feed</a> <a href="#" onclick="toggleTheme()">Theme: Light / Dark</a></nav></footer>
<header class="header"><div class="toolbar"><button class="action-button" onClick="newEntry(); return false;">New</button><button class="action-button">Edit</button></div></header>
<main class="main" data-id="${id}"><div class="big-title">${title}</div><div id="context-text" class="content">${content_html}</div></main>
<div class="entries"><div class="entries-filter">Other entries</div><div class="entries-list"><iframe src="entries.html" onload="resizeIframe(this)" scrolling="no" frameborder="0"></iframe></div></div>
</div></body></html>`;
const words = 'The ducks did their morning routine next to the canal, and nobody was in a hurry. '.repeat(4).trim();

export function makeSite() {
  const items = [
    ['Walks', `<h1>Walks</h1><p>${words}</p><p>I <strong>like</strong> <a href="https://example.com/canals">canals</a>.</p><ul><li><p>one</p></li></ul>`],
    ['One long paragraph', `<h1>One long paragraph</h1><p>${words}<br><br>${words}<br><br>${words}</p>`],
    ['Old title', `<h2>Old title</h2><p>Before titles were h1.</p>`],
  ].map(([title, content_html], i) => ({
    id: 'id-' + i, title, content_html, date_published: `2026-01-0${9 - i}T10:00:00.000Z`, date_modified: `2026-01-0${9 - i}T10:00:00.000Z`,
    url: `https://oscarryz.com/${title.toLowerCase().replaceAll(' ', '-')}.html`,
  }));
  const files = new Map([
    ['feed.json', Buffer.from(JSON.stringify({ version: 'https://jsonfeed.org/version/1', title: 'blog', items }))],
    ['entries.html', Buffer.from('<ul></ul>')],
    ['index.html', Buffer.from('<meta http-equiv="Refresh" content="0; url=/walks.html" />')],
    ['css/main.css', bundled('css/main.css')],
    ['js/entries.js', bundled('js/entries.js')],
    ['about-me.html', Buffer.from(oldPage({ id: 'x', title: 'Someone', content_html: '<h1 class="display">Someone</h1><h6 class="highlight">about</h6><p>Lives somewhere</p>' }))],
    ...items.map(i => [new URL(i.url).pathname.slice(1), Buffer.from(oldPage(i))]),
  ]);
  return { files, commits: [] };
}

// The six answers of GitHub's Git API that the extension uses.
export function pretendGitHub(site) {
  const sha = x => createHash('sha1').update(x).digest('hex');
  const blobs = new Map(), trees = new Map(), commits = new Map();
  const keep = data => { const s = sha(data); blobs.set(s, data); return s; };
  const keepTree = files => { const s = sha(JSON.stringify([...files].sort())); trees.set(s, files); return s; };
  const now = () => keepTree(new Map([...site.files].map(([path, data]) => [path, keep(data)])));
  let head = 'start';
  commits.set(head, { tree: now() });
  const github = { fail: null, before: null };
  github.answer = (method, url, body, headers) => {
    const [kind, id] = url.pathname.split('/git/')[1].split(/\/(.*)/);
    if (github.fail) return github.fail;
    if (headers.Authorization !== 'Bearer secret') return [401, { message: 'Bad credentials' }];
    if (method === 'GET') {
      if (kind === 'ref') return [200, { object: { sha: head } }];
      if (kind === 'commits') return [200, { tree: { sha: commits.get(id).tree } }];
      if (kind === 'trees') return [200, { tree: [...trees.get(id)].map(([path, sha]) => ({ path, sha, type: 'blob' })) }];
      if (kind === 'blobs') return [200, { content: blobs.get(id).toString('base64').replace(/.{60}/g, '$&\n') }];
    }
    if (kind === 'blobs') return [201, { sha: keep(Buffer.from(body.content, 'base64')) }];
    if (kind === 'trees') {
      const files = new Map(trees.get(body.base_tree));
      for (const e of body.tree) files.set(e.path, e.sha ?? keep(Buffer.from(e.content)));
      return [201, { sha: keepTree(files) }];
    }
    if (kind === 'commits') { const s = sha(JSON.stringify(body)); commits.set(s, body); return [201, { sha: s }]; }
    if (kind === 'refs' && method === 'PATCH') {
      const made = commits.get(body.sha);
      if (made.parents[0] !== head) return [422, { message: 'Update is not a fast forward' }];
      const old = trees.get(commits.get(head).tree), files = trees.get(made.tree);
      head = body.sha;
      site.commits.push({ message: made.message, changed: [...files].filter(([p, s]) => old.get(p) !== s).map(([p]) => p).sort() });
      site.files.clear();
      for (const [path, s] of files) site.files.set(path, blobs.get(s));
      return [200, {}];
    }
    return [404, { message: 'Not found' }];
  };
  return github;
}

// A PNG that fades to dark at the bottom.
export function photo(file, width, height, [r, g, b] = [90, 140, 200]) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const light = 1 - 0.6 * y / height, start = y * (width * 3 + 1) + 1;
    for (let x = 0; x < width; x++) rows.set([r * light, g * light, b * light], start + x * 3);
  }
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const size = Buffer.alloc(13);
  size.writeUInt32BE(width); size.writeUInt32BE(height, 4); size.set([8, 2, 0, 0, 0], 8);
  writeFileSync(file, Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', size), part('IDAT', deflateSync(rows)), part('IEND', Buffer.alloc(0))]));
  return file;
}

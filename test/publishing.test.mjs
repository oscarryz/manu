import assert from 'node:assert/strict';
import { join } from 'node:path';
import { browserTest } from './help/browser.mjs';
import { photo } from './help/site.mjs';

const WALKS = '/walks.html';
const text = (p, path) => p.site.files.get(path).toString();
const feed = p => JSON.parse(text(p, 'feed.json')).items;
const at = (p, path) => p.until(() => p.run(path => location.pathname + location.hash === path && !!document.querySelector('.manu-bar'), path), path);

browserTest('a new entry is published in one commit, as plain HTML', async p => {
  const file = photo(join(p.temp, 'a.png'), 800, 600);
  await p.open(WALKS);
  await p.button('New');
  await at(p, '/walks.html#new');
  await p.type('Café & <friends>\nHello **you**');
  const b = await p.box('#context-text p');
  await p.drop([file], b.left + 10, b.top);
  await p.button('Publish');
  await at(p, '/cafe-friends.html');
  assert.deepEqual(p.site.commits, [{
    message: 'Add: Café & <friends>',
    changed: ['cafe-friends.html', 'entries.html', 'feed.json', 'img/blog/cafe-friends.webp', 'index.html'],
  }]);
  const html = '<h1>Café &amp; &lt;friends&gt;</h1><img class="left" src="https://oscarryz.com/img/blog/cafe-friends.webp" alt="" width="800" height="600"><p>Hello <strong>you</strong></p>';
  const [entry] = feed(p), page = text(p, 'cafe-friends.html');
  assert.equal(entry.title, 'Café & <friends>');
  assert.equal(entry.content_html, html);
  assert.equal(entry.url, 'https://oscarryz.com/cafe-friends.html');
  const now = new Date(), day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const date = `<time datetime="${day}">${now.toLocaleDateString('en-GB', { dateStyle: 'long' })}</time>`;
  assert.equal(entry.date_published.slice(0, 10), day, 'the day it is here, not in UTC');
  assert.ok(page.includes(`<div id="context-text" class="content">${html.replace('</h1>', '</h1>' + date)}</div>`));
  assert.ok(page.includes('<title>Café &amp; &lt;friends&gt;</title>'));
  assert.doesNotMatch(page, /ProseMirror|contenteditable|data:image|manu/);
  assert.match(text(p, 'entries.html'), /<li><a href="\/cafe-friends.html" target="_parent" class="archive-link">Café &amp; &lt;friends&gt;<\/a><time /);
  assert.match(text(p, 'index.html'), /url=\/cafe-friends.html/);
  assert.equal(p.site.files.get('img/blog/cafe-friends.webp').subarray(8, 12).toString(), 'WEBP');
  assert.equal(await p.draft(), undefined);
  assert.deepEqual(await p.buttons(), ['New']);
});

browserTest('an edited entry keeps its address, its date and its place', async p => {
  await p.open(WALKS);
  await p.press('#context-text h1', { times: 2 });
  await p.key('End');
  await p.type(' and more');
  await p.button('Publish');
  await p.until(() => p.site.commits.length);
  await p.until(async () => (await p.run(() => document.querySelector('.main').dataset.modified)) && !(await p.draft(WALKS)));
  const entry = feed(p)[0];
  assert.deepEqual(p.site.commits[0].changed, ['entries.html', 'feed.json', 'walks.html']);
  assert.equal(entry.title, 'Walks and more');
  assert.equal(entry.id, 'id-0');
  assert.equal(entry.url, 'https://oscarryz.com/walks.html');
  assert.equal(entry.date_published, '2026-01-09T10:00:00.000Z');
  assert.notEqual(entry.date_modified, '2026-01-09T10:00:00.000Z');
  assert.equal(feed(p).length, 3);
});

browserTest('a second entry with the same title gets its own page', async p => {
  await p.open(WALKS + '#new');
  await p.type('Walks\nAgain');
  await p.button('Publish');
  await at(p, '/walks-2.html');
  assert.match(text(p, 'walks.html'), /ducks/);
});

browserTest('old entries whose title was an h2', async p => {
  await p.open('/old-title.html');
  await p.press('#context-text p', { times: 2 });
  await p.key('End');
  await p.type(' Yes.');
  assert.equal((await p.draft('/old-title.html')).html, '<h1>Old title</h1><p>Before titles were h1. Yes.</p>');
});

browserTest('About me is published on its own', async p => {
  await p.open('/about-me.html');
  await p.press('#context-text p', { times: 2 });
  await p.key('End');
  await p.type(' else');
  await p.button('Publish');
  await p.until(() => p.site.commits.length);
  assert.deepEqual(p.site.commits[0].changed, ['about-me.html']);
  assert.match(text(p, 'about-me.html'), /<h1>Someone<\/h1><time datetime="[\d-]+">\w+ \d{4}<\/time><h6>about<\/h6><p>Lives somewhere else<\/p>/);
  assert.equal(feed(p).length, 3);
});

browserTest('an entry changed somewhere else is not overwritten without asking', async p => {
  await p.open(WALKS);
  await p.press('#context-text p', { times: 2 });
  await p.type('MINE');
  await p.draft(WALKS);
  const other = JSON.parse(text(p, 'feed.json'));
  other.items[0].date_modified = '2026-02-01T10:00:00.000Z';
  const answer = p.github.answer, blob = Buffer.from(JSON.stringify(other)).toString('base64');
  p.github.answer = (method, url, ...rest) => {
    const r = answer(method, url, ...rest);
    return method === 'GET' && url.pathname.includes('/blobs/') && Buffer.from(r[1].content, 'base64').includes('"items"') ? [200, { content: blob }] : r;
  };
  await p.button('Publish');
  await p.says('also changed somewhere else');
  assert.equal(p.site.commits.length, 0);
  p.errors.length = 0;
  await p.button('Publish mine');
  await p.until(() => p.site.commits.length);
  assert.match(text(p, 'walks.html'), /MINE/);
});

browserTest('when publishing fails the draft stays, and says why', async p => {
  await p.open(WALKS);
  await p.press('#context-text p', { times: 2 });
  await p.type('MINE');
  p.github.fail = [401, { message: 'Bad credentials' }];
  await p.button('Publish');
  await p.says('token has expired');
  assert.match((await p.draft(WALKS)).html, /MINE/);
  assert.equal(p.site.commits.length, 0);
  p.errors.length = 0;
  p.github.fail = null;
  await p.button('Try again');
  await p.until(() => p.site.commits.length);
});

browserTest('while the site is still updating, the new version is shown', async p => {
  p.live = new Map(p.site.files);
  await p.open(WALKS);
  await p.press('#context-text p', { times: 2 });
  await p.type('MINE');
  await p.button('Publish');
  await p.says('The site is updating');
  await p.open(WALKS);
  assert.match(await p.html(), /MINE/);
  assert.deepEqual(await p.buttons(), ['New']);
  await p.says('The site is updating');
  p.live = null;
  await p.until(() => p.run(() => !!document.querySelector('.main').dataset.modified));
  assert.match(await p.html(), /MINE/);
  assert.equal(await p.draft(WALKS), undefined);
});

browserTest('an entry needs a name, and a photo\'s description is enough', async p => {
  const file = photo(join(p.temp, 'a.png'), 800, 600);
  await p.open(WALKS + '#new');
  await p.drop([file], 640, 260);
  await p.button('Publish');
  await p.says('needs a name');
  assert.equal(p.site.commits.length, 0);
  await p.press('#context-text img');
  await p.press('.manu-ask input');
  await p.type('Fog in Utrecht');
  await p.button('Publish');
  await at(p, '/fog-in-utrecht.html');
  assert.equal(feed(p)[0].title, 'Fog in Utrecht');
  assert.equal(feed(p)[0].content_html, '<img src="https://oscarryz.com/img/blog/fog-in-utrecht.webp" alt="Fog in Utrecht" width="800" height="600">');
});

browserTest('the date shows while editing, and is not part of the words', async p => {
  await p.open(WALKS + '#new');
  assert.equal(await p.text('#context-text time'), new Date().toLocaleDateString('en-GB', { dateStyle: 'long' }));
  await p.type('Dated\nWords');
  await p.button('Publish');
  await at(p, '/dated.html');
  const [reading, words] = [await p.box('#context-text time'), await p.box('#context-text p')];
  await p.press('#context-text p', { times: 2 });
  assert.deepEqual(await p.box('#context-text time'), reading);
  assert.deepEqual(await p.box('#context-text p'), words, 'the words moved');
  await p.key('End');
  await p.type('!');
  assert.doesNotMatch((await p.draft('/dated.html')).html, /time|20\d\d/);
  await p.key('Backspace');
  assert.equal(await p.draft('/dated.html'), undefined);
});

browserTest('a photo without a title has its date below', async p => {
  await p.open(WALKS + '#new');
  await p.drop([photo(join(p.temp, 'a.png'), 800, 600)], 640, 260);
  await p.press('#context-text img', { times: 2 });
  await p.press('.manu-ask input');
  await p.type('Fog');
  await p.click(60, 700);
  assert.ok((await p.box('#context-text time')).top >= (await p.box('#context-text img')).bottom);
  await p.button('Publish');
  await at(p, '/fog.html');
  assert.match(text(p, 'fog.html'), /class="content"><img [^>]+><time [^>]+>[^<]+<\/time><\/div>/);
  assert.ok((await p.box('#context-text img')).width > 640, 'still large');
});

browserTest('Rebuild Site makes every entry and the list again, in one commit', async p => {
  await p.send('Page.navigate', { url: `chrome-extension://${p.extension}/popup/popup.html` });
  await p.until(() => p.run(() => document.querySelector('#token')?.value === 'secret'));
  await p.press('#rebuild-btn');
  await p.until(async () => /^Done! 25 files/.test(await p.text('#status')));
  assert.equal(p.site.commits.length, 1);
  assert.ok(p.site.commits[0].changed.includes('webfonts/fa-solid-900.woff2'));
  assert.ok(!p.site.commits[0].changed.includes('about-me.html'));
  assert.ok(!p.site.commits[0].changed.includes('feed.json'));
  assert.match(text(p, 'walks.html'), /data-modified="2026-01-09T10:00:00.000Z"[\s\S]*<h1>Walks<\/h1><time datetime="2026-01-09">9 January 2026<\/time><p>The ducks/);
});

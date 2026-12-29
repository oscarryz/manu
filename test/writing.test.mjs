import assert from 'node:assert/strict';
import { join } from 'node:path';
import { browserTest } from './help/browser.mjs';
import { photo } from './help/site.mjs';

const WALKS = '/walks.html';
const CTRL = process.platform === 'darwin' ? 4 : 2;      // Cmd on a Mac
const clean = html => html.replace(/ ?(ProseMirror-\w+|empty|gone)/g, '').replace(/ class=""| data-ghost="[^"]*"| contenteditable="\w+"| draggable="\w+"/g, '').replace(/<p><br><\/p>$/, '');
const startNew = async p => { await p.open(WALKS + '#new'); };
const body = async p => clean(await p.html()).replace(/^<h1>.*?<\/h1>/, '').replace(/<time.*?<\/time>/, '').replace(/<p><br class="[^"]*"><\/p>$|<p><br><\/p>$/, '');

browserTest('looking changes nothing', async p => {
  await p.open(WALKS);
  assert.deepEqual(await p.buttons(), ['New']);
  assert.equal(await p.run(() => document.querySelector('#context-text').isContentEditable), false);
  await p.press('#context-text p');
  assert.equal(await p.run(() => document.querySelector('#context-text').isContentEditable), false);
  assert.equal(await p.draft(WALKS), undefined);
});

browserTest('double-click writes there, clicking away keeps a draft', async p => {
  await p.open(WALKS);
  const before = await p.box('#context-text p', 1);
  await p.press('#context-text strong', { times: 2 });
  assert.deepEqual(await p.box('#context-text p', 1), before, 'the words moved');
  await p.type('XX');
  await p.click(60, 600);
  assert.equal(await p.run(() => document.querySelector('#context-text').isContentEditable), false);
  await p.says('Draft saved');
  assert.match((await p.draft(WALKS)).html, /<strong>\w*XX\w*<\/strong>/);
  assert.deepEqual(await p.buttons(), ['New', 'Discard', 'Publish']);
  assert.equal(p.site.commits.length, 0);

  await p.open(WALKS);                                   // it's still there another day
  assert.match(await p.html(), /XX/);
  await p.button('Discard');
  assert.doesNotMatch(await p.html(), /XX/);
  assert.equal(await p.draft(WALKS), undefined);
  await p.button('Undo');
  assert.match(await p.html(), /XX/);
  assert.match((await p.draft(WALKS)).html, /XX/);
});

browserTest('double-click works anywhere next to the words', async p => {
  await p.open(WALKS);
  const [a, b] = [await p.box('#context-text p', 0), await p.box('#context-text p', 1)];
  for (const [x, y] of [[640, (a.bottom + b.top) / 2], [150, a.top + 5], [1200, b.top + 5]]) {
    await p.click(x, y, 2);
    assert.equal(await p.run(() => document.activeElement.id), 'context-text');
    await p.click(60, 700);
    assert.equal(await p.run(() => document.activeElement.id), '');
  }
});

browserTest('undoing every change leaves no draft', async p => {
  await p.open(WALKS);
  await p.press('#context-text p', { times: 2 });
  await p.type('X');
  assert.ok(await p.draft(WALKS));
  await p.key('Backspace');
  assert.equal(await p.draft(WALKS), undefined);
});

browserTest('Markdown turns into the real thing while typing', async p => {
  for (const [typed, html] of [
    ['a **b** c', '<p>a <strong>b</strong> c</p>'],
    ['a *b* and _c_ d', '<p>a <em>b</em> and <em>c</em> d</p>'],
    ['snake_case_name 2*3*4', '<p>snake_case_name 2*3*4</p>'],
    ['a `b *c*` ~~d~~ e', '<p>a <code>b *c*</code> <s>d</s> e</p>'],
    ['run `git commit --amend "x"` "now"', '<p>run <code>git commit --amend "x"</code> “now”</p>'],
    ['see [this](example.com/x) now', '<p>see <a href="https://example.com/x">this</a> now</p>'],
    ['## Smaller\nand on', '<h2>Smaller</h2><p>and on</p>'],
    ['# Never a second h1', '<h2>Never a second h1</h2>'],
    ['- one\ntwo\n\nafter', '<ul><li><p>one</p></li><li><p>two</p></li></ul><p>after</p>'],
    ['1. one', '<ol><li><p>one</p></li></ol>'],
    ['> said', '<blockquote><p>said</p></blockquote>'],
    ['a\n---b', '<p>a</p><hr><p>b</p>'],
    ['it\'s "so" -- yes...', '<p>it’s “so” — yes…</p>'],
  ]) {
    await startNew(p);
    await p.type('T\n' + typed);
    assert.equal(await body(p), html, typed);
    await p.click(60, 700);
    await p.button('Discard');
  }
});

browserTest('words in quotation marks are a quote, for as long as they are', async p => {
  await startNew(p);
  await p.type('T\n"Be kind."');
  assert.equal(await body(p), '<blockquote><p>“Be kind.”</p></blockquote>');
  await p.type(' they said');
  assert.equal(await body(p), '<p>“Be kind.” they said</p>');
  await p.type('\n"One.\nTwo."\n\nAfter');
  assert.equal(await body(p), '<p>“Be kind.” they said</p><blockquote><p>“One.</p><p>Two.”</p></blockquote><p>After</p>');
});

browserTest('code starts and ends with ```', async p => {
  await startNew(p);
  await p.type('T\n```JS\nif (a) {\n');
  await p.key('Tab');
  await p.type('b = "c" -- *d*;\n}\n```\nafter');
  assert.equal(await body(p), '<pre><code class="language-js">if (a) {\n  b = "c" -- *d*;\n}</code></pre><p>after</p>');
  const { html } = await p.draft();
  await p.open(WALKS + '#new');
  assert.equal((await p.draft()).html, html, 'opening a draft again changes nothing');
  assert.equal(await body(p), '<pre><code class="language-js">if (a) {\n  b = "c" -- *d*;\n}</code></pre><p>after</p>');
});

browserTest('bold, italics, underline and links from the keyboard', async p => {
  await startNew(p);
  await p.type('T\n');
  for (const k of ['b', 'i', 'u']) { await p.key(k, CTRL); await p.type(k); await p.key(k, CTRL); }
  assert.equal(await body(p), '<p><strong>b</strong><em>i</em><u>u</u></p>');
  await p.type('\nhere');
  await p.press('#context-text p', { nth: 1, times: 1 });
  await p.run(() => getSelection().selectAllChildren(document.querySelectorAll('#context-text p')[1]));
  await p.sleep(100);
  await p.key('k', CTRL);
  await p.sleep(100);
  await p.type('example.com\n');
  assert.match(await body(p), /<p><a href="https:\/\/example.com">here<\/a><\/p>/);
});

browserTest('a photo goes where it is dropped, smaller and as WebP', async p => {
  const big = photo(join(p.temp, 'big.png'), 3200, 2400);
  await p.open(WALKS);
  const second = await p.box('#context-text p', 1);
  await p.drop([big], second.right - 20, second.top + 2);
  assert.match(await p.html(), /<\/p><img class="right[^>]*><p>I <strong>like/);
  assert.match((await p.draft(WALKS)).html, /<img class="right" src="data:image\/webp;base64,[^"]+" alt="" width="1600" height="1200">/);

  await p.drag(await p.middle('#context-text img'), [330, second.top + 5]);
  assert.match(await p.html(), /<\/p><img class="left[^>]*><p>I <strong>like/, 'to the other side');
  const first = await p.box('#context-text p', 0);
  await p.drag(await p.middle('#context-text img'), [(first.left + first.right) / 2, first.top + 2]);
  assert.match(await p.html(), /<\/h1><img src[^>]*><p>The ducks/, 'to another place, in the middle');
  assert.equal((await p.html()).split('<img').length, 2);

  await p.press('#context-text img', { times: 2 });
  await p.press('.manu-ask input');
  await p.type('A blue wall\n');
  assert.match((await p.draft(WALKS)).html, /alt="A blue wall"/);
  await p.press('#context-text img');
  await p.button('Remove');
  assert.equal(await p.draft(WALKS), undefined, 'without the photo nothing is different');
});

browserTest('a photo can go at a blank line inside a long paragraph', async p => {
  const file = photo(join(p.temp, 'a.png'), 400, 300);
  await p.open('/one-long-paragraph.html');
  const y = await p.run(() => document.querySelectorAll('#context-text br')[1].getBoundingClientRect().top);
  await p.drop([file], 640, y);
  assert.match(await p.html(), /^<h1>One long paragraph<\/h1><p>[^<]+<\/p><img src[^>]+><p>[^<]+<br><br>[^<]+<\/p>$/);
});

browserTest('the page already looks as it will be published, even if the site has older styles', async p => {
  const file = photo(join(p.temp, 'a.png'), 1600, 1200);
  p.site.files.set('css/main.css', Buffer.from('.content { max-width: 40rem; margin: 0 auto; width: 100% } h1 { line-height: 3rem }'));
  await p.open(WALKS);
  const second = await p.box('#context-text p', 1);
  await p.drop([file], second.right - 20, second.top + 2);
  assert.equal((await p.box('#context-text img')).width, 320);
});

browserTest('something that is not a photo stays out', async p => {
  await p.open(WALKS);
  await p.over([join(p.temp, 'x.txt')], 640, 300).catch(() => {});
  await p.send('Input.dispatchDragEvent', { type: 'drop', x: 640, y: 300, data: { items: [], files: [join(p.temp, 'x.txt')], dragOperationsMask: 1 } });
  await p.says('Only photos');
  assert.equal(await p.draft(WALKS), undefined);
});

browserTest('an entry can be only a photo, and it shows large', async p => {
  const file = photo(join(p.temp, 'a.png'), 1600, 900);
  await startNew(p);
  await p.drop([file], 640, 260);
  await p.click(60, 700);
  const { width } = await p.box('#context-text img');
  assert.ok(width > 900, `only ${width} wide`);
  await p.press('#context-text img', { times: 2 });
  await p.sleep(100);
  await p.key('End');
  await p.press('#context-text p', { nth: 0 });
  await p.type('And then a story.');
  assert.ok((await p.box('#context-text img')).width <= 640, 'with words it is part of the text');
});

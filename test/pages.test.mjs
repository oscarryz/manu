import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entriesList, entryPage } from '../chrome-extension/pages.js';

const entry = (title, date_published) => ({ title, date_published, url: `https://oscarryz.com/${title}.html`, content_html: `<h1>${title}</h1>`, date_modified: '2026-01-01T00:00:00.000Z' });

test('the date is the day it was where the entry was written', () => {
  // A Sunday evening in Texas, when it was already Monday in UTC.
  assert.match(entryPage(entry('sunday', '2020-08-23T19:11:02-05:00')), /<time datetime="2020-08-23">23 August 2020<\/time>/);
});

test('the list goes by year, newest first, whatever the order in the feed', () => {
  const list = entriesList([entry('b', '2025-03-01T10:00:00+01:00'), entry('d', '2024-12-31T23:30:00-06:00'), entry('a', '2026-01-02T10:00:00Z'), entry('c', '2025-01-01T09:00:00Z')]);
  assert.deepEqual([...list.matchAll(/<h2>(\d+)<\/h2>|archive-link">(\w)<\/a><time datetime="[\d-]+">([^<]+)/g)].map(m => m[1] ?? `${m[2]} ${m[3]}`),
    ['2026', 'a 2 Jan', '2025', 'b 1 Mar', 'c 1 Jan', '2024', 'd 31 Dec']);
});

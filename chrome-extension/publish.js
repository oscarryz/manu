// Turns a draft into the files of the site: its page, its photos, the feed and the list of entries.
import { commit } from './github.js';
import { emptyFeed, entriesList, entryPage, homePage } from './pages.js';

// draft: { path, title, html, base }
//   path  the page being edited, such as /empathy.html, or null for a new entry
//   base  the date of the version the draft started from, to notice if it was changed somewhere else
// styles: the site files that draw an entry. They go along so that a page never arrives before its styles.
export async function publish(config, draft, styles) {
  const now = new Date().toISOString();
  let entry;
  await commit(config, `${draft.path ? 'Update' : 'Add'}: ${draft.title}`, async site => {
    const feed = JSON.parse(await site.read('feed.json') ?? 'null') ?? emptyFeed(config.siteUrl);
    const at = feed.items.findIndex(i => new URL(i.url).pathname === draft.path), old = feed.items[at];
    const there = draft.path && await site.read(draft.path.slice(1));
    if (draft.path && !there) throw new Error('This page isn’t in the repository.');
    const version = old?.date_modified ?? /data-modified="([^"]+)"/.exec(there)?.[1];
    if (draft.base && draft.base !== version) throw Object.assign(new Error('Changed somewhere else.'), { conflict: true });

    // An entry keeps its address when its title changes, so links to it still work.
    const photos = [], taken = p => site.has(p) || photos.some(f => f.path === p);
    const free = (name, end) => { for (let n = 1; ; n++) { const p = name + (n > 1 ? `-${n}` : '') + end; if (!taken(p)) return p; } };
    const page = draft.path ? draft.path.slice(1) : free(slug(draft.title), '.html');
    const content_html = draft.html.replace(/src="data:image\/(\w+)[^;"]*;base64,([^"]+)"/g, (_, type, base64) => {
      const path = free('img/blog/' + page.replace(/\.html$/, ''), '.' + type);
      photos.push({ path, base64 });
      return `src="${config.siteUrl}/${path}"`;          // a whole address, because feed readers show it too
    });

    entry = {
      id: crypto.randomUUID(), date_published: here(new Date(now)), ...old,
      title: draft.title, content_html, date_modified: now, url: `${config.siteUrl}/${page}`,
    };
    const alone = !!draft.path && !old;                  // such as About me: not in the feed or the list
    const files = [...photos, ...styles, { path: page, text: entryPage(entry, alone) }];
    if (alone) return files;
    if (old) feed.items[at] = entry; else feed.items.unshift(entry);
    return [
      ...files,
      { path: 'feed.json', text: JSON.stringify(feed, null, 2) },
      { path: 'entries.html', text: entriesList(feed.items) },
      ...old ? [] : [{ path: 'index.html', text: homePage(entry.url) }],
    ];
  });
  return { path: new URL(entry.url).pathname, date: now, html: entry.content_html };
}

// Every entry and the list, made again from the feed. For when pages.js changes.
export const allPages = feed => [
  ...feed.items.map(i => ({ path: new URL(i.url).pathname.slice(1), text: entryPage(i) })),
  { path: 'entries.html', text: entriesList(feed.items) },
];

// The same moment, written with the local time: 2026-12-29T23:50:31.353+01:00
function here(date) {
  const min = -date.getTimezoneOffset(), two = n => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  return new Date(+date + min * 60_000).toISOString().slice(0, -1) + (min < 0 ? '-' : '+') + two(min / 60) + ':' + two(min % 60);
}

const slug = title => title.normalize('NFD').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-') || 'entry';

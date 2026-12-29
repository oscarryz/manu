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
      id: crypto.randomUUID(), date_published: now, ...old,
      title: draft.title, content_html, date_modified: now, url: `${config.siteUrl}/${page}`,
    };
    const files = [...photos, ...styles, { path: page, text: entryPage(entry) }];
    if (draft.path && !old) return files;                // a page on its own, such as About me: not in the feed or the list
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

const slug = title => title.normalize('NFD').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-') || 'entry';

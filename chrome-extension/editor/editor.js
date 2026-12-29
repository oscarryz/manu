// Edits an entry on its own page. It only exists where the extension is installed: visitors get plain HTML.
//
// Double-click to write, click away to stop. Changes are kept as a draft in this browser until they are published.
(() => {
const { EditorState, Plugin, TextSelection, NodeSelection } = PM.state;
const { Schema, DOMSerializer, DOMParser: Reader } = PM.model;
const { Decoration, DecorationSet, EditorView } = PM.view;
const { InputRule, inputRules, smartQuotes, ellipsis, emDash, wrappingInputRule, textblockTypeInputRule } = PM.inputrules;
const { sinkListItem, liftListItem } = PM.schema_list;
const { toggleMark, chainCommands } = PM.commands;

const $ = s => document.querySelector(s);
const content = $('#context-text'), main = $('.main'), header = $('.header');
if (!content || !main || !header) return;

const BLANK = '<h1></h1><p></p>';
const inert = new DOMParser().parseFromString('', 'text/html');   // HTML made here doesn't load anything
const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls }, props);

/* ---------- what an entry can have ---------- */
const basic = PM.schema_basic.schema.spec;
const simple = tag => ({ tag });
const schema = new Schema({
  nodes: PM.schema_list.addListNodes(basic.nodes, 'paragraph block*', 'block')
    .update('doc', { content: 'title block+' })
    .addToEnd('title', { content: 'text*', marks: '', defining: true, parseDOM: [{ tag: 'h1', priority: 60 }], toDOM: () => ['h1', 0] })
    .update('heading', {                                 // the title is the only h1
      ...basic.nodes.get('heading'),
      parseDOM: [2, 3, 4, 5, 6].map(level => ({ tag: 'h' + level, attrs: { level } })),
      toDOM: n => ['h' + Math.max(2, n.attrs.level), 0],
    })
    .update('image', {
      group: 'block', draggable: true,
      attrs: { src: {}, alt: { default: '' }, title: { default: null }, side: { default: null }, width: { default: null }, height: { default: null } },
      parseDOM: [{ tag: 'img[src]', getAttrs: n => ({
        src: n.getAttribute('src'), alt: n.getAttribute('alt') ?? '', title: n.getAttribute('title'),
        side: ['left', 'right'].find(s => n.classList.contains(s)) ?? null, width: n.getAttribute('width'), height: n.getAttribute('height'),
      }) }],
      toDOM: ({ attrs: { side, ...rest } }) => ['img', { class: side, ...rest }],
    })
    .update('code_block', {                              // the language is kept for the day the site colours code
      ...basic.nodes.get('code_block'),
      attrs: { lang: { default: '' } },
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: n => ({ lang: /language-(\S+)/.exec(n.firstElementChild?.className)?.[1] ?? '' }) }],
      toDOM: n => ['pre', ['code', { class: n.attrs.lang ? 'language-' + n.attrs.lang : null }, 0]],
    }),
  marks: basic.marks
    .addToEnd('underline', { parseDOM: [simple('u')], toDOM: () => ['u', 0] })
    .addToEnd('strike', { parseDOM: [simple('s'), simple('del')], toDOM: () => ['s', 0] }),
});
const { title: TITLE, paragraph: P, image: PHOTO, blockquote: QUOTE, code_block: CODE, heading: HEADING, horizontal_rule: LINE, list_item: ITEM } = schema.nodes;
const { strong, em, code, link, underline, strike } = schema.marks;
const blankNode = n => n.type === P && !n.content.size;

// In HTML the last <br> of a paragraph can't be seen, and in the editor it can. One is added or taken, so both look the same.
const LINES = 'p, h2, h3, h4, h5, h6', endsInBreak = n => n.lastChild?.nodeName === 'BR';

function read(html) {
  const body = new DOMParser().parseFromString(html, 'text/html').body, first = body.firstElementChild;
  body.querySelectorAll('time').forEach(n => n.remove());   // the date isn't part of the words: see ghosts
  if (!body.querySelector('h1') && first?.tagName === 'H2' && first.textContent === document.title) {   // two old entries
    const h = inert.createElement('h1');
    h.append(...first.childNodes);
    first.replaceWith(h);
  }
  body.querySelectorAll(LINES).forEach(n => { if (endsInBreak(n)) n.lastChild.remove(); });
  return Reader.fromSchema(schema).parse(body);
}
function html(doc) {
  const box = inert.createElement('div');
  box.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content, { document: inert }));
  while (box.lastElementChild?.matches('p:empty')) box.lastElementChild.remove();
  box.querySelectorAll('h1:empty').forEach(n => n.remove());
  box.querySelectorAll(LINES).forEach(n => { if (!n.firstChild || endsInBreak(n)) n.append(inert.createElement('br')); });
  return box.innerHTML;
}
// The list of entries needs a name, even for an entry that is only a photo.
function nameOf(doc) {
  let photo = '';
  doc.forEach(n => { if (n.type === PHOTO) photo ||= n.attrs.alt.trim(); });
  return doc.firstChild.textContent.trim().replace(/\s+/g, ' ') || photo;
}

/* ---------- Markdown, turned into the real thing while typing ---------- */
function markRule(re, type, attrs) {
  return new InputRule(re, (state, m, start, end) => {
    if (!state.doc.resolve(start).parent.type.allowsMarkType(type)) return null;
    const from = start + m[0].indexOf(m[1]), to = from + m[1].length;
    return state.tr.delete(to, end).delete(start, from).addMark(start, start + m[1].length, type.create(attrs?.(m))).removeStoredMark(type);
  }, { inCodeMark: false });
}
// After a ` everything is taken as typed until the next one, so code keeps its quotes, dashes and stars.
const asTyped = rule => Object.assign(Object.create(rule), {
  handler(state, m, start, end) {
    const $s = state.doc.resolve(start), open = $s.parent.textBetween(0, $s.parentOffset, null, ' ').split('`').length % 2 === 0;
    return open ? null : rule.handler(state, m, start, end);
  },
});
const rules = inputRules({ rules: [markRule(/(?<!`)`([^`]+)`$/, code), ...[
  markRule(/(?<![*\w])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, strong),
  markRule(/(?<![*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, em),
  markRule(/(?<![_\w])__([^_\s](?:[^_]*[^_\s])?)__$/, strong),
  markRule(/(?<![_\w])_([^_\s](?:[^_]*[^_\s])?)_$/, em),
  markRule(/~~([^~\s](?:[^~]*[^~\s])?)~~$/, strike),
  markRule(/\[([^[\]]+)\]\(([^\s()]+)\)$/, link, m => ({ href: address(m[2]) })),
  new InputRule(/^(?:---|—-)$/, (state, m, start, end) => {
    const $s = state.doc.resolve(start);
    return $s.depth === 1 && $s.parent.type === P ? state.tr.delete(start, end).insert($s.before(), LINE.create()) : null;
  }),
  wrappingInputRule(/^\s*>\s$/, QUOTE),
  wrappingInputRule(/^\s*([-+*])\s$/, schema.nodes.bullet_list),
  wrappingInputRule(/^(\d+)\.\s$/, schema.nodes.ordered_list, m => ({ order: +m[1] }), (m, n) => n.childCount + n.attrs.order === +m[1]),
  textblockTypeInputRule(/^(#{1,6})\s$/, HEADING, m => ({ level: Math.max(2, m[1].length) })),
  ...smartQuotes, ellipsis, emDash,
].map(asTyped)] });

// ``` and Enter starts code, and ``` and Enter ends it.
function fence(state, dispatch) {
  const { $from, empty } = state.selection, { parent } = $from, text = parent.textContent;
  if (!empty || $from.parentOffset < parent.content.size) return false;
  const m = parent.type === P && /^```([\w+#.-]*)$/.exec(text);
  if (m) {
    dispatch?.(state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), CODE, { lang: m[1].toLowerCase() }));
    return true;
  }
  return parent.type === CODE && /(^|\n)```$/.test(text) && afterCode(text.endsWith('\n```') ? 4 : 3)(state, dispatch);
}
// Enter in the title of a new entry goes to the line below, which is already there.
function belowTitle({ selection: { $from, empty }, doc, tr }, dispatch) {
  if (!empty || $from.parent.type !== TITLE || $from.parentOffset < $from.parent.content.size || !blankNode(doc.child(1))) return false;
  dispatch?.(tr.setSelection(TextSelection.create(doc, $from.after() + 1)).scrollIntoView());
  return true;
}
const afterCode = cut => (state, dispatch) => {
  const { $from, empty } = state.selection, end = $from.end();
  if (!empty || $from.parent.type !== CODE || $from.pos < end) return false;
  if (!cut && $from.indexAfter(-1) < $from.node(-1).childCount) return false;
  const tr = state.tr.delete(end - cut, end), at = tr.mapping.map($from.after());
  dispatch?.(tr.insert(at, P.create()).setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  return true;
};
const inCode = (state, dispatch) => state.selection.$from.parent.type === CODE && (dispatch?.(state.tr.insertText('  ')), true);

const keys = PM.keymap.keymap({
  Enter: chainCommands(fence, belowTitle),
  ArrowDown: afterCode(0),
  Tab: chainCommands(inCode, sinkListItem(ITEM)),
  'Shift-Tab': liftListItem(ITEM),
  'Mod-u': toggleMark(underline),
  'Mod-k': () => { askLink(); return true; },
  Escape: () => { stop(); return true; },
});

// Like in Wendy: words that open and close with quotation marks are a quote, and stop being one when they no longer do.
const opens = n => /^\s*[“"«]/.test(n.textContent), closes = n => /\S\s*[”"»][.,!?…]?\s*$/.test(n.textContent);
const quotes = new Plugin({
  appendTransaction(trs, { doc: old }, { doc, selection: { $from }, tr }) {
    if (!trs.some(t => t.docChanged) || trs.some(t => PM.history.isHistoryTransaction(t))) return null;
    const at = $from.index(0), was = old.maybeChild(at);
    if ($from.depth === 1 && $from.parent.type === P && closes($from.parent) && !(was?.type === P && closes(was))) {
      for (let i = at, pos = $from.before(); i > 0; i--, pos -= doc.child(i).nodeSize) {
        const n = doc.child(i);
        if (n.type !== P || (i < at && closes(n))) return null;
        if (opens(n)) return tr.wrap(doc.resolve(pos + 1).blockRange($from), [{ type: QUOTE }]);
      }
    }
    const q = $from.depth === 2 && $from.node(1), whole = n => opens(n.firstChild) && closes(n.lastChild);
    if (q && q.type === QUOTE && was?.type === QUOTE && was.childCount === q.childCount && whole(was) && !whole(q)) {
      return tr.lift(doc.resolve($from.start(1) + 1).blockRange(doc.resolve($from.end(1) - 1)), 0);
    }
    return null;
  },
});

/* ---------- the page ---------- */
const original = content.innerHTML, bigTitle = $('.big-title');
let view = null, editing = false, locked = false;
let key = '', draft = null, base, clean = '';            // clean: the published version, to know if there is anything to publish
let timer = 0, saving = Promise.resolve(), failed = false, visit = 0;
const isNew = () => location.hash === '#new';

// The date readers see, shown while editing too, but not part of what is edited.
const published = content.querySelector('time'), today = el('time', '', { textContent: new Date().toLocaleDateString('en-GB', { dateStyle: 'long' }) });
const ghosts = ({ doc }) => {
  const out = [], first = doc.firstChild, last = doc.lastChild, title = first.textContent, words = doc.textContent !== title;
  let photos = false;
  doc.forEach(n => { photos ||= n.type === PHOTO; });
  const whisperOn = editing || !(title || words || photos);
  const add = (from, to, text) => out.push(Decoration.node(from, to, whisperOn ? { class: 'empty', 'data-ghost': text } : { class: 'empty gone' }));
  if (!title) add(0, first.nodeSize, 'Title');
  if (blankNode(last) && !words && doc.childCount <= (photos ? Infinity : 2)) add(doc.content.size - last.nodeSize, doc.content.size, 'Write something');
  const date = isNew() ? today : published;
  if (date) out.push(Decoration.widget(photos && !title ? doc.content.size : first.nodeSize, () => date.cloneNode(true), { side: -1, ignoreSelection: true, key: date.textContent }));
  return DecorationSet.create(doc, out);
};

// Puts an entry in the editor. Until something needs that, this is exactly the page visitors see.
function show(source) {
  const state = EditorState.create({ doc: read(source), plugins: [
    keys, rules, quotes,
    PM.keymap.keymap(PM.example_setup.buildKeymap(schema, { Escape: false })),
    PM.keymap.keymap(PM.commands.baseKeymap),
    PM.history.history(), PM.gapcursor.gapCursor(),
    new Plugin({ props: { decorations: ghosts } }),
  ] });
  if (view) view.updateState(state);
  else {
    view = new EditorView({ mount: content }, {
      state,
      editable: () => editing,
      handlePaste: paste,
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr));
        if (tr.docChanged) changed();
        if (tr.docChanged || tr.selectionSet) photoBar();
      },
    });
  }
  names();
}
const ready = () => { if (!view) show(original); };
function names() {
  const name = nameOf(view.state.doc);
  document.title = name || 'New entry';
  if (bigTitle) bigTitle.textContent = view.state.doc.firstChild.textContent;
}

function write(point) {
  if (editing || locked) return;
  ready();
  editing = true;
  view.setProps({});                                     // asks again if it can be edited
  let selection = TextSelection.create(view.state.doc, view.state.doc.firstChild.nodeSize - 1);
  if (point) {
    const r = content.getBoundingClientRect(), within = (v, a, b) => Math.min(Math.max(v, a + 1), b - 1);
    const hit = view.posAtCoords({ left: within(point.clientX, r.left, r.right), top: within(point.clientY, r.top, r.bottom) });
    if (hit) {
      const n = hit.inside < 0 ? null : view.state.doc.nodeAt(hit.inside);
      selection = n?.type === PHOTO ? NodeSelection.create(view.state.doc, hit.inside) : TextSelection.near(view.state.doc.resolve(hit.pos));
    }
  }
  view.focus();
  view.dispatch(view.state.tr.setSelection(selection));
}
function stop() {
  if (!editing) return;
  editing = false;
  closeAsk();
  view.setProps({});
  view.dom.blur();
  getSelection().removeAllRanges();
  if (timer) save().then(() => { if (!failed && draft) whisper('Draft saved'); });
}
main.addEventListener('dblclick', e => { if (!e.target.closest('.manu')) write(e); });
document.addEventListener('mousedown', e => { if (!e.target.closest('#context-text, .manu')) stop(); }, true);

/* ---------- drafts ---------- */
function changed() {
  names();
  clearTimeout(timer);
  timer = setTimeout(save, 500);
}
// One at a time, so an older version never lands on top of a newer one.
function save() {
  clearTimeout(timer);
  timer = 0;
  const { doc } = view.state, now = html(doc), at = key;
  draft = now === clean ? null : { title: nameOf(doc), html: now, base: draft ? draft.base : base };
  const mine = draft;
  buttons();
  return saving = saving.then(async () => {
    try {
      if (mine) await chrome.storage.local.set({ [at]: mine }); else await chrome.storage.local.remove(at);
      if (failed) whisper('Draft saved');
      failed = false;
    } catch (e) {
      failed = true;
      console.error(e);
      whisper('Not saved. Your words are still on the page.', { 'Try again': save }, true);   // also when the extension was just updated
    }
  });
}
addEventListener('pagehide', () => { if (timer) save(); });
addEventListener('beforeunload', e => { if (timer) save(); if (failed) e.preventDefault(); });

// Pages published before there was data-modified: the feed knows the date.
async function dateOf(path) {
  if (main.dataset.modified) return main.dataset.modified;
  const feed = await (await fetch('/feed.json', { cache: 'no-store' })).json();
  return feed.items.find(i => new URL(i.url).pathname === path)?.date_modified;
}

async function open() {
  visit++;
  if (timer) save();
  await saving;
  stop();
  whisper('');
  locked = false;
  key = 'draft:' + (isNew() ? 'new' : location.pathname);
  draft = (await chrome.storage.local.get(key))[key] ?? null;
  clean = html(read(isNew() ? BLANK : original));
  base = undefined;
  if (draft?.published) {
    if (main.dataset.modified >= draft.published) { await chrome.storage.local.remove(key); draft = null; }
    else { show(draft.html); buttons(); return waitForSite(location.pathname, draft.published); }
  }
  if (draft) show(draft.html);
  else if (isNew()) show(BLANK);
  else if (view) show(original);
  buttons();
  if (isNew() && !draft) write();
  if (!isNew()) {
    base = await dateOf(location.pathname).catch(() => undefined);
    if (draft && !draft.base) draft.base = base;
  }
}
addEventListener('hashchange', open);

async function discard() {
  clearTimeout(timer); timer = 0;
  stop();
  const old = html(view.state.doc);
  show(isNew() ? BLANK : original);
  await save();
  whisper('Draft discarded', { Undo: () => { show(old); save(); } });
}

/* ---------- publishing ---------- */
async function publish(over = false) {
  stop();
  await save();
  if (!draft || failed) return;
  if (!draft.title) {
    write();
    return whisper(draft.html ? 'The list of entries needs a name. Write a title, or click the photo and describe it.' : 'There is nothing to publish yet.');
  }
  locked = true;
  buttons();
  whisper('Publishing…', {}, true);
  const path = isNew() ? null : location.pathname;
  const r = await chrome.runtime.sendMessage({ type: 'PUBLISH', draft: { ...draft, path, base: over ? undefined : draft.base } })
    .catch(e => ({ error: e.message })) ?? { error: 'The extension didn’t answer.' };
  if (r.error) {
    locked = false;
    buttons();
    if (r.conflict) return whisper('This entry was also changed somewhere else.', {
      'Use that version': async () => { await chrome.storage.local.remove(key); location.reload(); },
      'Publish mine': () => publish(true),
    }, true);
    return whisper('Not published. ' + r.error, { 'Try again': () => publish() }, true);
  }
  // The new version is remembered until the site has it, in case this page is opened before that.
  if (path) await chrome.storage.local.set({ [key]: { html: r.html, published: r.date } });
  else await chrome.storage.local.remove(key);
  waitForSite(r.path, r.date);
}
async function waitForSite(path, date) {
  const started = visit;
  locked = true;
  buttons();
  const go = async () => {
    await chrome.storage.local.remove('draft:' + path);
    if (path === location.pathname) location.reload(); else location.href = path;
  };
  whisper('Published. The site is updating…', {}, true);
  for (let end = Date.now() + 180_000; Date.now() < end;) {
    const page = await fetch(path, { cache: 'no-store' }).then(r => r.text(), () => '');
    if (visit !== started) return;                       // on to something else
    if (page.includes(`data-modified="${date}"`)) return go();
    await new Promise(r => setTimeout(r, 2000));
  }
  whisper('Published, but the site hasn’t updated yet. Vercel may say why.', { 'Stop waiting': go }, true);
}

/* ---------- photos ---------- */
const LONGEST = 1600;                                    // twice the width of the text, for sharp screens
const toDataUrl = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});
// Smaller, as WebP, and without what the camera wrote in it, such as the place.
async function forWeb(file) {
  const bmp = await createImageBitmap(file), scale = file.type === 'image/gif' ? 1 : Math.min(1, LONGEST / Math.max(bmp.width, bmp.height));
  const width = Math.round(bmp.width * scale), height = Math.round(bmp.height * scale);
  if (file.type === 'image/gif') return { src: await toDataUrl(file), width, height };   // it may move
  const c = new OffscreenCanvas(width, height), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  return { src: await toDataUrl(await c.convertToBlob({ type: 'image/webp', quality: .82 })), width, height };
}
async function addPhotos(files, side, where) {
  const ready = [], odd = [];
  whisper('Adding…', {}, true);
  for (const f of files) {
    try { ready.push(PHOTO.create({ ...await forWeb(f), side })); } catch (e) { console.warn(e); odd.push(f.name); }
  }
  whisper('');
  if (ready.length) view.dispatch(place(view.state.tr, where(), ready));
  if (odd.length) whisper(`Chrome can’t show ${odd.join(', ')}. Save it as JPEG and try again.`, { OK: () => {} }, true);
}
// spot: { pos } between two blocks, or { pos, end } the blank lines inside a paragraph
function place(tr, spot, photos) {
  let pos = tr.mapping.map(spot.pos);
  if (spot.end) { tr.delete(pos, tr.mapping.map(spot.end)).split(pos); pos++; }
  tr.insert(pos, photos);
  if (tr.doc.lastChild.type === PHOTO) tr.insert(tr.doc.content.size, P.create());   // somewhere to keep writing
  return tr;
}

// Every place where a photo can go: between blocks, and at the blank lines inside a long paragraph.
function spots() {
  const out = [], { doc } = view.state;
  doc.forEach((n, pos, i) => {
    if (!i) return;
    const r = view.nodeDOM(pos).getBoundingClientRect();
    out.push({ pos, y: r.top });
    if (i === doc.childCount - 1 && !blankNode(n)) out.push({ pos: pos + n.nodeSize, y: r.bottom });
    if (n.type !== P) return;
    let from = null;
    n.forEach((c, offset) => {
      if (c.type.name === 'hard_break') { from ??= pos + 1 + offset; return; }
      const end = pos + 1 + offset;
      if (from > pos + 1 && end - from > 1) { const l = view.coordsAtPos(from + 1); out.push({ pos: from, end, y: (l.top + l.bottom) / 2 }); }
      from = null;
    });
  });
  return out;
}
const spotAt = y => spots().reduce((a, b) => Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a);
function sideAt(x) {
  const r = content.getBoundingClientRect(), f = (x - r.left) / r.width;
  return f < 1 / 3 ? 'left' : f > 2 / 3 ? 'right' : null;
}

let held = null;                                         // the photo being moved across the page
const zone = el('div', 'manu manu-zone');
function mark(e) {
  zone.classList.toggle('on', !!e);
  if (!e) return;
  const r = content.getBoundingClientRect(), side = sideAt(e.clientX);
  Object.assign(zone.style, {
    top: spotAt(e.clientY).y + 'px', width: (side ? r.width / 2 : r.width) + 'px', left: (side === 'right' ? r.left + r.width / 2 : r.left) + 'px',
  });
}
const landable = e => !locked && (held !== null || e.dataTransfer?.types.includes('Files'));
main.addEventListener('pointerover', e => { if (e.target.tagName === 'IMG') ready(); });    // so that it can be moved
content.addEventListener('dragstart', e => { held = view && e.target.tagName === 'IMG' ? view.posAtDOM(e.target, 0) : null; });
addEventListener('dragend', () => { held = null; mark(); });
addEventListener('dragleave', e => { if (!e.relatedTarget) mark(); });
for (const type of ['dragenter', 'dragover']) addEventListener(type, e => {
  if (!landable(e)) return;
  e.preventDefault(); e.stopPropagation();
  ready();
  mark(e);
}, true);
addEventListener('drop', e => {
  if (!landable(e)) return;
  e.preventDefault(); e.stopPropagation();
  mark();
  const side = sideAt(e.clientX), spot = spotAt(e.clientY);
  if (held === null) {
    const files = [...e.dataTransfer.files].filter(f => /^image\/(?!svg)/.test(f.type) || /\.hei[cf]$/i.test(f.name));
    return files.length ? addPhotos(files, side, () => spot) : whisper('Only photos can go on a page.');
  }
  const photo = view.state.doc.nodeAt(held), { tr } = view.state;
  if (spot.pos === held || spot.pos === held + 1) tr.setNodeAttribute(held, 'side', side);
  else place(tr.delete(held, held + 1), spot, [photo.type.create({ ...photo.attrs, side })]);
  held = null;
  view.dispatch(tr);
}, true);

function paste(v, e) {
  const text = e.clipboardData.getData('text/plain').trim(), files = [...e.clipboardData.files].filter(f => /^image\/(?!svg)/.test(f.type));
  if (files.length && !text) {
    addPhotos(files, null, () => { const { $to } = view.state.selection; return { pos: $to.depth ? Math.max($to.after(1), view.state.doc.firstChild.nodeSize) : $to.pos }; });
    return true;
  }
  const { from, to, empty, $from } = v.state.selection;
  if (!/^https?:\/\/\S+$/.test(text) || !$from.parent.type.allowsMarkType(link)) return false;
  const mark = link.create({ href: text });
  v.dispatch(empty ? v.state.tr.replaceSelectionWith(schema.text(text, [mark]), false) : v.state.tr.addMark(from, to, mark));
  return true;
}

/* ---------- a small field next to what it's about: a photo's description, or a link's address ---------- */
const ask = el('div', 'manu manu-ask');
let asked = null;                                        // what the field is about
function openAsk(what, rect, placeholder, value, more) {
  if (asked !== what) {
    asked = what;
    const input = el('input', '', { placeholder, value });
    input.setAttribute('aria-label', placeholder);
    more(input);
  }
  ask.classList.add('on');
  ask.style.top = rect.bottom + scrollY + 8 + 'px';
  ask.style.left = Math.max(8, Math.min(rect.left, innerWidth - ask.offsetWidth - 8)) + scrollX + 'px';
}
function closeAsk() { asked = null; ask.classList.remove('on'); }

function photoBar() {
  const { selection } = view.state;
  if (!editing || !(selection instanceof NodeSelection) || selection.node.type !== PHOTO) { if (asked !== 'link') closeAsk(); return; }
  const pos = selection.from;
  openAsk('photo' + pos + selection.node.attrs.src.slice(0, 200), view.nodeDOM(pos).getBoundingClientRect(), 'Describe the photo, for those who can’t see it', selection.node.attrs.alt, input => {
    const at = () => view.state.selection.from;
    input.oninput = () => view.dispatch(view.state.tr.setNodeAttribute(at(), 'alt', input.value));
    input.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); view.focus(); } };
    const off = el('button', '', { textContent: 'Remove', onclick: () => { view.dispatch(view.state.tr.deleteSelection()); view.focus(); } });
    ask.replaceChildren(input, off);
  });
}

const address = s => /^([a-z][a-z\d+.-]*:|[/#])/i.test(s) ? s : 'https://' + s;
function askLink() {
  let { from, to, empty, $from } = view.state.selection;
  let old = null;
  view.state.doc.nodesBetween(from, to, n => { old ??= link.isInSet(n.marks) ?? null; });
  if (empty) {                                           // inside a link: all of it
    old = link.isInSet($from.marks()) ?? null;
    if (!old) return whisper('Select the words that will be the link first.');
    let start = $from.start(), run = null;
    $from.parent.forEach((n, offset) => {
      const a = start + offset, b = a + n.nodeSize;
      if (!old.isInSet(n.marks)) return;
      run = run && run[1] === a ? [run[0], b] : (run && run[1] >= from) ? run : [a, b];
    });
    [from, to] = run;
  }
  if (!$from.parent.type.allowsMarkType(link)) return;
  const a = view.coordsAtPos(from);
  asked = null;
  openAsk('link', a, 'Paste the address', old?.attrs.href ?? '', input => {
    input.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      if (e.key === 'Enter') {
        const tr = view.state.tr.removeMark(from, to, link), to_ = input.value.trim();
        view.dispatch(to_ ? tr.addMark(from, to, link.create({ href: address(to_) })) : tr);
      }
      closeAsk();
      view.focus();
    };
    ask.replaceChildren(input);
    setTimeout(() => input.select());
  });
}
content.addEventListener('mousedown', () => { if (asked === 'link') closeAsk(); });

/* ---------- buttons and short messages ---------- */
const bar = el('div', 'manu manu-bar'), note = el('div', 'manu manu-whisper');
note.setAttribute('role', 'status');
const button = (text, act) => el('button', 'action-button', { textContent: text, onclick: act });
const newButton = button('New', () => { location.hash = 'new'; });
const discardButton = button('Discard', discard), publishButton = button('Publish', () => publish());
bar.append(newButton, discardButton, publishButton);

async function buttons() {
  newButton.hidden = isNew();
  discardButton.hidden = publishButton.hidden = !draft || !!draft.published;
  discardButton.disabled = publishButton.disabled = locked;
  const waiting = (await chrome.storage.local.get('draft:new').catch(() => ({})))['draft:new'];
  newButton.textContent = waiting ? 'Continue new entry' : 'New';
}
let hush;
function whisper(text, options = {}, stay = false) {
  clearTimeout(hush);
  note.classList.toggle('on', !!text);
  if (!text) return;
  note.replaceChildren(text, ...Object.entries(options).map(([label, act]) => el('button', '', { textContent: label, onclick: () => { whisper(''); act(); } })));
  if (!stay) hush = setTimeout(() => whisper(''), Object.keys(options).length ? 7000 : Math.max(1800, text.length * 60));
}

// The styles that will be published, in case the site still has older ones: what you see is what readers will get.
document.head.append(el('link', '', { rel: 'stylesheet', href: chrome.runtime.getURL('css/main.css') }));
header.replaceChildren(bar);
document.body.append(zone, ask, note);
open();
})();

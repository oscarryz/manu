# manu

A minimalist blogging platform that powers https://oscarryz.com.

The design is largely based on https://manuelmoreale.com/ blog (he was very kind to share some tips) and https://www.proseful.com (defunct) which shares some principles on what blogging should be like. Editing works like in [Wendy](https://github.com/oscarryz/wendy).

# Writing

With the extension installed, https://oscarryz.com is its own editor. There is no other page to go to.

- **Double-click** the words to change them, and click away to stop. Changes are kept as a draft in that browser.
- **New** starts an entry: a title, Enter, and keep writing.
- **Publish** puts the draft on the site, and **Discard** forgets it.

Markdown turns into formatted code while typing. The Markdown itself isn't kept.

| Type                                                          | To get                                                            |
|---------------------------------------------------------------|-------------------------------------------------------------------|
| `**bold**`, `*italics*`, `~~struck~~`, `` `code` ``           | that, or Cmd+B and Cmd+I                                          |
| Cmd+U                                                         | underline                                                         |
| `## ` to `###### `                                            | a smaller title                                                   |
| `- `, `1. `                                                   | a list. Tab and Shift+Tab change its level                        |
| `> `, or words that open and close with quotation marks       | a quote                                                           |
| ```` ```js ```` and Enter                                     | a code block. ```` ``` ```` and Enter, or the down arrow, ends it |
| `---`                                                         | a line                                                            |
| `[words](address)`, Cmd+K, or paste an address over the words | a link                                                            |

**Photos:** drop one on the page, on the left, in the middle or on the right. Drag it to move it. Click it while editing to describe it or remove it. They are made smaller (at most 1600 pixels), saved as WebP, and lose what the camera wrote in them, such as the place. An entry with only photos shows them large.

**Dates:** the day an entry was first published shows under its title and in the list, by itself. Editing it doesn't change it. About me shows the month it was last edited instead.

# "Architecture"

Visitors get plain HTML files, made when an entry is published. Only the editing is JavaScript, and it's in the Chrome extension, not on the site.

`feed.json` has all the entries, and works in feed readers. Publishing writes these files to the `gh-pages` branch, in one commit, and Vercel puts them online:

- the entry's page, and its photos in `img/blog/`
- `feed.json`, and `entries.html` (the list under every entry, by year)
- `index.html`, which goes to the newest entry, if it's a new one
- `css/main.css` and `js/entries.js`, if they changed in the extension

A page that isn't in the feed, such as About me, is published on its own. An entry keeps its address when its title changes.

In `chrome-extension/`:

| File                     | What it does                                            |
|--------------------------|---------------------------------------------------------|
| `editor/`                | Editing on the page, with ProseMirror                   |
| `publish.js`, `pages.js` | Turn a draft into the files of the site                 |
| `github.js`              | Makes the commit                                        |
| `background.js`          | Runs those two. The GitHub token never reaches the page |

# Install

- Clone

```
git clone git@github.com:oscarryz/manu.git
```

- In `chrome://extensions`, load `chrome-extension` as an unpacked extension
- Create a token in GitHub that can read and write the contents of the repository
- Click the extension's icon and enter the token

"Rebuild Site", in the same place, makes every entry again from `feed.json`, along with the list, styles, fonts and icons. It's needed after changing `pages.js`.

# Tests

They need Node and Chrome. The website and GitHub are pretended, so nothing is published.

```
node --test "test/*.test.mjs"
```

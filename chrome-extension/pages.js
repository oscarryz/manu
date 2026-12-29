// The HTML of the site. What these functions return is exactly what visitors get.

const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// data-modified lets the editor know when a new version has reached the site.
export function entryPage({ title, content_html, date_modified }) {
  return `<!doctype html>
<html lang="en" data-theme="dark">
    <head>
        <link rel="shortcut icon" href="img/favicon.ico" type="image/x-icon" />
        <link rel="icon" href="img/favicon.ico" type="image/x-icon" />
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no" />
        <link rel="alternate" type="application/json" href="https://oscarryz.com/feed.json" title="OscarRyz JSON Feed" />
        <link rel="me" href="https://mastodon.social/@oscarryz" />
        <title>${escape(title)}</title>
        <link rel="stylesheet" href="css/main.css" />
        <script type="text/javascript" async src="js/entries.js"></script>
    </head>
    <body>
        <div class="grid-container">
            <footer class="footer">
                <nav id="footer-nav">
                    <a href="about-me.html">About me</a>
                    <a href="/feed.json">JSON feed</a>
                    <a href="#" onclick="toggleTheme()">Theme: Light / Dark</a>
                </nav>
            </footer>
            <header class="header"></header>
            <main class="main" data-modified="${date_modified}">
                <div class="big-title">${escape(title)}</div>
                <div id="context-text" class="content">${content_html}</div>
            </main>
            <div class="entries">
                <div id="entries-filter" class="entries-filter">Other entries</div>
                <div id="entries-list" class="entries-list">
                    <iframe src="entries.html" onload="resizeIframe(this)" scrolling="no" frameborder="0"></iframe>
                </div>
            </div>
        </div>
    </body>
    <script>
        (function setTheme() {
            const currentTheme = localStorage.getItem("theme") || "dark";
            document.querySelector("html").dataset.theme = currentTheme;
        })();
    </script>
</html>`;
}

export function entriesList(items) {
  const lis = items.map(i => `            <li><a href="${new URL(i.url).pathname}" target="_parent" class="archive-link">${escape(i.title)}</a></li>`);
  return `<html data-theme="dark">
    <head>
        <meta charset="UTF-8" />
        <link rel="stylesheet" href="css/main.css" />
        <script type="text/javascript" async src="/js/entries.js"></script>
        <script>
            (function setTheme() {
                const currentTheme = localStorage.getItem("theme") || "dark";
                document.querySelector("html").dataset.theme = currentTheme;
            })();
        </script>
    </head>
    <div id="entries-list" class="entries-list">
        <ul>
${lis.join('\n')}
        </ul>
    </div>
</html>`;
}

export const homePage = url => `<meta http-equiv="Refresh" content="0; url=${new URL(url).pathname}" />`;

export const emptyFeed = siteUrl => ({
  version: 'https://jsonfeed.org/version/1',
  title: 'oscarryz blog',
  home_page_url: siteUrl,
  feed_url: siteUrl + '/feed.json',
  icon: siteUrl + '/img/favicon.ico',
  author: { name: 'OscarRyz', url: 'https://twitter.com/oscarryz' },
  items: [],
});

// Writes to the site's repository. All the files of a change go in one commit, so the site is never half updated.
//
// `build` gets the site as it is now, and returns the files to write: { path, text } or { path, base64 }.
export async function commit(config, message, build) {
  const { object: { sha: head } } = await call(config, `ref/heads/${config.branch}`);
  const { tree } = await call(config, `commits/${head}`);
  const { tree: list } = await call(config, `trees/${tree.sha}?recursive=1`);
  const found = new Map(list.map(f => [f.path, f.sha]));
  const files = await build({
    has: path => found.has(path),
    read: async path => found.has(path) ? fromBase64((await call(config, `blobs/${found.get(path)}`)).content) : null,
  });
  const entries = [];
  for (const { path, text, base64 } of files) {
    const entry = { path, mode: '100644', type: 'blob' };
    if (base64 === undefined) entry.content = text;
    else entry.sha = (await call(config, 'blobs', 'POST', { content: base64, encoding: 'base64' })).sha;
    entries.push(entry);
  }
  const next = await call(config, 'trees', 'POST', { base_tree: tree.sha, tree: entries });
  if (next.sha === tree.sha) return;                     // nothing is different
  const made = await call(config, 'commits', 'POST', { message, tree: next.sha, parents: [head] });
  await call(config, `refs/heads/${config.branch}`, 'PATCH', { sha: made.sha });
}

async function call(config, path, method = 'GET', body) {
  if (!config.token) throw new Error('Enter your GitHub token in the extension’s popup first.');
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${config.owner}/${config.repo}/git/${path}`, {
      method,
      cache: 'no-store',                                 // GitHub lets the browser keep answers for a minute, long enough to build on an old commit
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: body && JSON.stringify(body),
    });
  } catch { throw new Error('GitHub couldn’t be reached. Check your connection.'); }
  if (r.ok) return r.json();
  if (r.status === 401) throw new Error('Your GitHub token has expired or isn’t valid. Update it in the extension’s popup.');
  if (r.status === 422 && method === 'PATCH') throw new Error('Something else was published at the same moment.');
  const { message = '' } = await r.json().catch(() => ({}));
  throw new Error(`GitHub answered ${r.status} ${message} (${method} ${path.split('/')[0]}). `
    + ([403, 404].includes(r.status) ? 'The token may not have permission to write to the repository.' : ''));
}

const fromBase64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

export type RepoFile = { path: string; content: string };
export type Repo = { owner: string; name: string; branch: string; files: RepoFile[]; readme: string; truncated: boolean };

const CODE = /\.(tsx?|jsx?|mjs|cjs|py|go|rs|java|rb|php|cs|swift|kt|vue|svelte|css|scss|html|json|md|ya?ml|toml|sh)$/i;
const SKIP = /(^|\/)(node_modules|dist|build|\.next|vendor|\.git|coverage|__pycache__)\/|(package-lock|yarn\.lock|pnpm-lock|\.min\.)/;
const MAX_FILES = 150;
const MAX_BYTES = 60_000;

export function parseRepoUrl(url: string) {
  const m = url.trim().match(/github\.com[/:]([^/\s]+)\/([^/\s#?]+)/i);
  if (!m) throw new Error("Not a GitHub repo URL");
  return { owner: m[1], name: m[2].replace(/\.git$/, "") };
}

const auth = (token?: string): HeadersInit => (token ? { Authorization: `Bearer ${token}` } : {});

// Retry network failures and 5xx; never 4xx (rate limit / not found won't fix itself).
async function fetchRetry(url: string, init?: RequestInit, tries = 3): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, init);
      if (r.status < 500 || i >= tries - 1) return r;
    } catch (e) {
      if (i >= tries - 1) throw e;
    }
    await new Promise((res) => setTimeout(res, 600 * 2 ** i));
  }
}

async function gh(url: string, token?: string) {
  const r = await fetchRetry(url, { headers: auth(token) });
  if (r.status === 403 || r.status === 429) throw new Error("GitHub rate limit hit (60 req/hr without a token). Add a GitHub token or try later.");
  if (r.status === 401) throw new Error("GitHub token rejected");
  if (r.status === 404) throw new Error("Repo not found or private");
  if (!r.ok) throw new Error(`GitHub error ${r.status}`);
  return r.json();
}

export async function loadRepo(url: string, token: string, onProgress?: (s: string) => void): Promise<Repo> {
  const { owner, name } = parseRepoUrl(url);
  onProgress?.("Reading repo…");
  const meta = await gh(`https://api.github.com/repos/${owner}/${name}`, token);
  const branch: string = meta.default_branch;
  const tree = await gh(`https://api.github.com/repos/${owner}/${name}/git/trees/${branch}?recursive=1`, token);
  const all = (tree.tree as { path: string; type: string; size?: number }[]).filter(
    (n) => n.type === "blob" && CODE.test(n.path) && !SKIP.test(n.path) && (n.size ?? 0) <= MAX_BYTES,
  );
  // source files first, docs/config last, so the cap drops the least useful
  const rank = (p: string) => (/\.(md|json|ya?ml|toml)$/i.test(p) ? 1 : 0) + p.split("/").length / 100;
  const picked = all.sort((a, b) => rank(a.path) - rank(b.path)).slice(0, MAX_FILES);
  const files: RepoFile[] = [];
  for (let i = 0; i < picked.length; i += 12) {
    onProgress?.(`Downloading files ${Math.min(i + 12, picked.length)}/${picked.length}…`);
    const chunk = await Promise.all(
      picked.slice(i, i + 12).map(async (f) => {
        const r = await fetchRetry(`https://raw.githubusercontent.com/${owner}/${name}/${branch}/${f.path}`, { headers: auth(token) });
        return r.ok ? { path: f.path, content: await r.text() } : null;
      }),
    );
    files.push(...(chunk.filter(Boolean) as RepoFile[]));
  }
  const readme = files.find((f) => /^readme(\.md)?$/i.test(f.path))?.content ?? "";
  return { owner, name, branch, files, readme, truncated: all.length > MAX_FILES };
}

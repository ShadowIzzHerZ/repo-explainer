import type { RepoFile } from "./github";

export type GNode = { id: string; group: string; deg: number; x?: number; y?: number; fx?: number | null; fy?: number | null };
export type GLink = { source: string; target: string };

const JS = /\.(tsx?|jsx?|mjs|cjs|vue|svelte)$/i;
const PY = /\.py$/i;
const EXT = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];

function norm(parts: string[]) {
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}

export function buildGraph(files: RepoFile[]) {
  const paths = new Set(files.map((f) => f.path));
  const links = new Map<string, GLink>();
  const add = (s: string, t: string) => s !== t && links.set(`${s}→${t}`, { source: s, target: t });
  const find = (base: string, exts: string[]) => exts.map((e) => base + e).find((p) => paths.has(p));

  for (const f of files) {
    const dir = f.path.split("/").slice(0, -1);
    if (JS.test(f.path)) {
      const re = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["']([^"']+)["']/g;
      for (const m of f.content.matchAll(re)) {
        const spec = m[1];
        let cands: string[] = [];
        if (spec.startsWith(".")) cands = [norm([...dir, ...spec.split("/")])];
        else if (spec.startsWith("@/") || spec.startsWith("~/")) cands = [spec.slice(2), "src/" + spec.slice(2)];
        else if (spec.startsWith("src/")) cands = [spec];
        for (const c of cands) {
          // TS ESM projects import "./x.js" for a file that is really x.ts
          const hit = find(c, EXT) ?? find(c.replace(/\.[mc]?jsx?$/, ""), EXT);
          if (hit) { add(f.path, hit); break; }
        }
      }
    } else if (PY.test(f.path)) {
      const re = /^\s*(?:from\s+(\.*)([\w.]*)\s+import|import\s+([\w.]+))/gm;
      for (const m of f.content.matchAll(re)) {
        const dots = m[1]?.length ?? 0;
        const mod = (m[2] ?? m[3] ?? "").split(".").filter(Boolean);
        const base = dots ? norm([...dir.slice(0, dir.length - (dots - 1)), ...mod]) : norm(mod);
        const hit = find(base, [".py", "/__init__.py"]) ?? find(norm([...dir, ...mod]), [".py", "/__init__.py"]);
        if (hit) add(f.path, hit);
      }
    }
  }
  const L = [...links.values()];
  const deg = new Map<string, number>();
  for (const l of L) for (const id of [l.source, l.target]) deg.set(id, (deg.get(id) ?? 0) + 1);
  // isolated files (no edges) are dropped from the map to keep it readable
  const nodes: GNode[] = files
    .filter((f) => deg.has(f.path))
    .map((f) => ({ id: f.path, group: f.path.split("/")[0], deg: deg.get(f.path)! }));
  return { nodes, links: L };
}

console.assert(
  buildGraph([
    { path: "a.ts", content: "import x from './b'" },
    { path: "b.ts", content: "" },
  ]).links.length === 1,
);

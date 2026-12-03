"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import Graph from "@/components/Graph";
import { loadRepo, type Repo } from "@/lib/github";
import { buildGraph } from "@/lib/graph";
import { ask, type Msg, type Provider } from "@/lib/llm";

type Analysis = { summary: string; architecture: string; startingPoints: { path: string; why: string }[] };

const EXAMPLES = ["sindresorhus/ky", "pallets/flask", "expressjs/express"];

const KEY_LINKS: Record<Provider, string> = {
  gemini: "https://aistudio.google.com/apikey",
  grok: "https://console.x.ai",
};

export default function Home() {
  const [url, setUrl] = useState("");
  const [provider, setProvider] = useState<Provider>("gemini");
  const [keys, setKeys] = useState<Record<Provider, string>>({ gemini: "", grok: "" });
  const [ghToken, setGhToken] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [repo, setRepo] = useState<Repo | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [chat, setChat] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      setKeys({ gemini: localStorage.getItem("key-gemini") ?? "", grok: localStorage.getItem("key-grok") ?? "" });
      setGhToken(localStorage.getItem("gh-token") ?? "");
      setProvider((localStorage.getItem("provider") as Provider) ?? "gemini");
    } catch {}
  }, []);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [chat]);

  const graph = useMemo(() => (repo ? buildGraph(repo.files) : null), [repo]);
  const starts = useMemo(() => new Set(analysis?.startingPoints.map((s) => s.path)), [analysis]);
  const key = keys[provider];

  function setKey(v: string) {
    setKeys((k) => ({ ...k, [provider]: v }));
    try { localStorage.setItem(`key-${provider}`, v); } catch {}
  }

  function context(r: Repo, g: ReturnType<typeof buildGraph>) {
    const tree = r.files.map((f) => f.path).join("\n");
    const hubs = [...g.nodes].sort((a, b) => b.deg - a.deg).slice(0, 12).map((n) => n.id);
    const snip = (p: string) => `--- ${p}\n${r.files.find((f) => f.path === p)?.content.split("\n").slice(0, 80).join("\n")}`;
    const pkg = r.files.find((f) => f.path === "package.json");
    return `Repo: ${r.owner}/${r.name}\n\nFILES:\n${tree}\n\nMOST-CONNECTED FILES: ${hubs.join(", ")}\n\nREADME:\n${r.readme.slice(0, 4000)}\n\n${pkg ? snip("package.json") : ""}\n\n${hubs.slice(0, 8).map(snip).join("\n\n")}`;
  }

  async function analyze() {
    setError(""); setRepo(null); setAnalysis(null); setChat([]); setSelected(null);
    if (!key) return setError(`Paste your ${provider === "gemini" ? "Gemini" : "Grok"} API key first.`);
    try {
      setBusy(true);
      const r = await loadRepo(url, ghToken, setStatus);
      const g = buildGraph(r.files);
      setRepo(r);
      setStatus("Asking the model…");
      const text = await ask(provider, key, [
        { role: "system", content: "You explain codebases to beginners. Reply with JSON only: {\"summary\": string (what the project does, 3-5 sentences), \"architecture\": string (markdown, how the main parts fit together), \"startingPoints\": [{\"path\": string (must be an exact path from FILES), \"why\": string}] (3-5 files a beginner should read first, in order)}" },
        { role: "user", content: context(r, g) },
      ], true);
      const a = JSON.parse(text.replace(/^```(?:json)?|```$/g, "").trim()) as Analysis;
      setAnalysis(a);
      setStatus("");
    } catch (e) {
      setError((e as Error).message); setStatus("");
    } finally { setBusy(false); }
  }

  async function send(text: string) {
    if (!repo || !graph || !text.trim() || busy) return;
    const next: Msg[] = [...chat, { role: "user", content: text }];
    setChat(next); setInput(""); setBusy(true);
    try {
      const file = selected ? repo.files.find((f) => f.path === selected) : null;
      const sys: Msg = {
        role: "system",
        content: `You answer questions about this codebase for a beginner. Be concise and cite file paths.\n\n${context(repo, graph)}${file ? `\n\nUSER SELECTED FILE ${file.path}:\n${file.content.slice(0, 12000)}` : ""}`,
      };
      const reply = await ask(provider, key, [sys, ...next]);
      setChat([...next, { role: "assistant", content: reply }]);
    } catch (e) {
      setChat([...next, { role: "assistant", content: `Error: ${(e as Error).message}` }]);
    } finally { setBusy(false); }
  }

  const input$ = "rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400";

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-neutral-100">
      <header>
        <h1 className="text-2xl font-semibold">Repo Explainer</h1>
        <p className="text-sm text-neutral-400">Paste a public GitHub link. Get an explanation, a file map, where to start, and chat.</p>
      </header>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); analyze(); }}>
        <div className="flex gap-2">
          <input className={`${input$} flex-1 py-3 text-base`} placeholder="https://github.com/owner/repo" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button disabled={busy || !url} className="rounded-md bg-white px-6 text-sm font-medium text-black disabled:opacity-40">{busy ? "Working…" : "Analyze"}</button>
        </div>
        {!repo && (
          <p className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
            Try:
            {EXAMPLES.map((e) => (
              <button type="button" key={e} onClick={() => setUrl(`https://github.com/${e}`)} className="rounded-full border border-neutral-800 px-2.5 py-1 text-neutral-300 hover:border-neutral-500">{e}</button>
            ))}
          </p>
        )}
        <details open={!key} className="rounded-md border border-neutral-800 text-sm">
          <summary className="cursor-pointer px-3 py-2 text-neutral-300">Settings <span className="text-neutral-500">· {provider === "gemini" ? "Gemini" : "Grok"}{key ? " key set" : " key needed"}</span></summary>
          <div className="flex flex-wrap gap-2 border-t border-neutral-800 p-3">
            <select className={input$} value={provider} onChange={(e) => { setProvider(e.target.value as Provider); try { localStorage.setItem("provider", e.target.value); } catch {} }}>
              <option value="gemini">Gemini</option>
              <option value="grok">Grok</option>
            </select>
            <input className={`${input$} w-64`} type="password" placeholder={`${provider === "gemini" ? "Gemini" : "Grok"} API key`} value={key} onChange={(e) => setKey(e.target.value)} />
            <input className={`${input$} w-64`} type="password" placeholder="GitHub token (optional)" value={ghToken}
              onChange={(e) => { setGhToken(e.target.value); try { localStorage.setItem("gh-token", e.target.value); } catch {} }} />
            <p className="w-full text-xs text-neutral-500">
              Keys stay in this browser; your model key is forwarded only to {provider === "gemini" ? "Google" : "xAI"}. Get one at{" "}
              <a className="underline" href={KEY_LINKS[provider]} target="_blank" rel="noreferrer">{KEY_LINKS[provider].replace("https://", "")}</a>.
              A GitHub token (no scopes) lifts the limit from 60 to 5,000 requests/hour.
            </p>
          </div>
        </details>
      </form>

      {status && <p className="flex items-center gap-2 text-sm text-neutral-400"><span className="h-3 w-3 animate-spin rounded-full border-2 border-neutral-600 border-t-white" />{status}</p>}
      {error && <p className="rounded-md border border-red-900 bg-red-950 p-3 text-sm text-red-300">{error}</p>}

      {repo && graph && (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="space-y-6">
            {analysis && (
              <section className="space-y-3">
                <h2 className="text-lg font-medium">What it does</h2>
                <p className="text-sm leading-relaxed text-neutral-300">{analysis.summary}</p>
                <div className="md text-sm text-neutral-300"><ReactMarkdown>{analysis.architecture}</ReactMarkdown></div>
              </section>
            )}
            <section className="space-y-2">
              <h2 className="text-lg font-medium">File map <span className="text-xs font-normal text-neutral-500">{graph.nodes.length} connected files · yellow ring = start here · drag, scroll to zoom, click to select</span></h2>
              {graph.nodes.length ? <Graph nodes={graph.nodes} links={graph.links} starts={starts} selected={selected} onSelect={setSelected} />
                : <p className="text-sm text-neutral-500">No import links found for this language.</p>}
              {selected && (() => {
                const out = graph.links.filter((l) => l.source === selected).map((l) => l.target);
                const inn = graph.links.filter((l) => l.target === selected).map((l) => l.source);
                const list = (title: string, ids: string[]) => (
                  <div><h3 className="mb-1 text-xs uppercase tracking-wide text-neutral-500">{title} ({ids.length})</h3>
                    {ids.length ? ids.map((id) => <button key={id} onClick={() => setSelected(id)} className="block truncate font-mono text-xs text-neutral-300 hover:text-white hover:underline">{id}</button>) : <span className="text-xs text-neutral-600">none</span>}
                  </div>);
                return (
                  <div className="grid gap-4 rounded-md border border-neutral-800 p-3 sm:grid-cols-2">
                    <p className="col-span-full font-mono text-sm text-yellow-300">{selected}</p>
                    {list("Imports", out)}{list("Imported by", inn)}
                  </div>);
              })()}
              {repo.truncated && <p className="text-xs text-neutral-500">Large repo: analyzed the first 150 files only.</p>}
            </section>
            {analysis && (
              <section className="space-y-2">
                <h2 className="text-lg font-medium">Start here</h2>
                <ol className="space-y-2">
                  {analysis.startingPoints.map((s, i) => (
                    <li key={s.path} className="rounded-md border border-neutral-800 p-3 text-sm">
                      <button className="font-mono text-yellow-300 hover:underline" onClick={() => setSelected(s.path)}>{i + 1}. {s.path}</button>
                      <p className="text-neutral-400">{s.why}</p>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>

          <aside className="flex h-[640px] flex-col rounded-lg border border-neutral-800 lg:sticky lg:top-6">
            <div className="border-b border-neutral-800 p-3 text-sm">
              {selected ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs">{selected}</span>
                  <button className="shrink-0 rounded bg-neutral-800 px-2 py-1 text-xs hover:bg-neutral-700" onClick={() => send(`Explain ${selected} for a beginner.`)}>Explain</button>
                </div>
              ) : <span className="text-neutral-500">Chat about the repo. Click a node to focus a file.</span>}
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
              {chat.map((m, i) => (
                <div key={i} className={m.role === "user" ? "text-right" : ""}>
                  <div className={`inline-block max-w-full rounded-lg px-3 py-2 text-left ${m.role === "user" ? "bg-neutral-700" : "bg-neutral-900"}`}>
                    <div className="md"><ReactMarkdown>{m.content}</ReactMarkdown></div>
                  </div>
                </div>
              ))}
              {busy && chat.length > 0 && <p className="text-neutral-500">Thinking…</p>}
              <div ref={chatEnd} />
            </div>
            <form className="flex gap-2 border-t border-neutral-800 p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
              <input className={`${input$} flex-1`} placeholder="Ask anything…" value={input} onChange={(e) => setInput(e.target.value)} />
              <button disabled={busy} className="rounded-md bg-white px-3 text-sm font-medium text-black disabled:opacity-40">Send</button>
            </form>
          </aside>
        </div>
      )}
    </main>
  );
}

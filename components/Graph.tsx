"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide } from "d3-force";
import type { GNode, GLink } from "@/lib/graph";

const W = 900, H = 560;
const hue = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0) * 37, 0) % 360;

export default function Graph({ nodes, links, starts, selected, onSelect }: {
  nodes: GNode[]; links: GLink[]; starts: Set<string>; selected: string | null; onSelect: (id: string) => void;
}) {
  const [, tick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const sim = useMemo(() => {
    const n = nodes.map((d) => ({ ...d }));
    const l = links.map((d) => ({ ...d }));
    return { n, l };
  }, [nodes, links]);
  const drag = useRef<{ id?: string; px: number; py: number } | null>(null);

  useEffect(() => {
    const s = forceSimulation(sim.n)
      .force("link", forceLink(sim.l).id((d) => (d as GNode).id).distance(70))
      .force("charge", forceManyBody().strength(-260))
      .force("center", forceCenter(W / 2, H / 2))
      .force("collide", forceCollide<GNode>().radius((d) => 6 + Math.sqrt(d.deg) * 2.5))
      .stop();
    s.tick(300); // settle synchronously so the map appears fitted at once
    const xs = sim.n.map((n) => n.x!), ys = sim.n.map((n) => n.y!);
    const w = Math.max(...xs) - Math.min(...xs) + 80, h = Math.max(...ys) - Math.min(...ys) + 80;
    const k = Math.min(2, W / w, H / h);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    setView({ k, x: W / 2 - cx * k, y: H / 2 - cy * k });
    tick((t) => t + 1);
    return () => { s.stop(); };
  }, [sim]);

  const nb = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of links) {
      (m.get(l.source) ?? m.set(l.source, new Set()).get(l.source)!).add(l.target);
      (m.get(l.target) ?? m.set(l.target, new Set()).get(l.target)!).add(l.source);
    }
    return m;
  }, [links]);
  const ks = Math.max(1, 0.9 / view.k); // keep nodes legible when the fit zooms out
  const focus = hover ?? selected;
  const lit = (id: string) => !focus || id === focus || nb.get(focus)?.has(id);
  const pt = (e: React.PointerEvent) => ({ px: e.clientX, py: e.clientY });

  return (
    <div className="relative">
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full rounded-lg border border-neutral-800 bg-neutral-950 touch-none"
      onWheel={(e) => setView((v) => ({ ...v, k: Math.min(4, Math.max(0.3, v.k * (e.deltaY < 0 ? 1.1 : 0.9))) }))}
      onPointerDown={(e) => { if (!drag.current) drag.current = pt(e); }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return;
        const dx = (e.clientX - d.px) / view.k, dy = (e.clientY - d.py) / view.k;
        drag.current = pt(e);
        if (d.id) { const n = sim.n.find((x) => x.id === d.id)!; n.x! += dx; n.y! += dy; tick((t) => t + 1); }
        else setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerLeave={() => (drag.current = null)}
    >
      <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
        {sim.l.map((l, i) => {
          const s = l.source as unknown as GNode, t = l.target as unknown as GNode;
          const on = !focus || s.id === focus || t.id === focus;
          return <line key={i} x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke="#6b7280" strokeOpacity={on ? 0.6 : 0.07} strokeWidth={ks} />;
        })}
        {sim.n.map((n) => {
          const r = (4 + Math.sqrt(n.deg) * 2.5) * ks;
          return (
            <g key={n.id} transform={`translate(${n.x},${n.y})`} opacity={lit(n.id) ? 1 : 0.15} className="cursor-pointer"
              onPointerDown={(e) => { e.stopPropagation(); drag.current = { id: n.id, ...pt(e) }; }}
              onClick={() => onSelect(n.id)} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}>
              <circle r={r + 8} fill="transparent" />
              <title>{n.id}</title>
              {starts.has(n.id) && <circle r={r + 5} fill="none" stroke="#facc15" strokeWidth={2} />}
              <circle r={r} fill={`hsl(${hue(n.group)} 65% 55%)`} stroke={selected === n.id ? "#fff" : "none"} strokeWidth={2} />
              {(lit(n.id) && focus) || n.deg > 6 ? <text y={-r - 4} textAnchor="middle" fontSize={10 * ks} fill="#e5e5e5">{n.id.split("/").pop()}</text> : null}
            </g>
          );
        })}
      </g>
    </svg>
    <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[80%] flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-400">
      {[...new Set(nodes.map((n) => n.group))].slice(0, 8).map((g) => (
        <span key={g} className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full" style={{ background: `hsl(${hue(g)} 65% 55%)` }} />{g}</span>
      ))}
    </div>
    </div>
  );
}

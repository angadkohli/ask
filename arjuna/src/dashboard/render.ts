// Server-rendered dashboard shell. Phone-first (~430px), "dawn paper"
// palette, monospace for market data, one warm accent, green/red reserved
// strictly for market semantics.
import type { MemoZones } from '../deterministic/zones.js';

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const CSS = `
:root{--paper:#faf6ee;--ink:#2b2823;--dim:#8a8378;--line:#e6dfd0;--accent:#b4551f;--card:#fffdf8;
--up:#1e7a45;--dn:#b03a2e}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:Georgia,'Times New Roman',serif;
font-size:16px;line-height:1.45;max-width:430px;margin-inline:auto;padding:0 14px 80px}
.mono{font-family:ui-monospace,Menlo,'SF Mono',Consolas,monospace;font-size:.86em}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 0 10px;border-bottom:1px solid var(--line)}
header .brand{letter-spacing:.28em;font-size:.95rem;color:var(--dim)}
.mode-chip{font-family:ui-monospace,monospace;font-size:.72rem;background:var(--ink);color:var(--paper);
padding:3px 9px;border-radius:999px}
nav{display:flex;gap:14px;padding:10px 0;border-bottom:1px solid var(--line);font-size:.85rem}
nav a{color:var(--dim);text-decoration:none}nav a.active{color:var(--accent);border-bottom:2px solid var(--accent)}
.lineofday{margin:22px 0;padding:18px;background:var(--card);border:1px solid var(--line);border-radius:10px}
.lineofday .lod-label{font-size:.7rem;letter-spacing:.2em;text-transform:uppercase;color:var(--accent)}
.lineofday p{margin:.4em 0 0;font-size:1.25rem;line-height:1.35;font-style:italic}
.regimes{margin:10px 0}.regime{display:inline-block;font-family:ui-monospace,monospace;font-size:.72rem;
border:1px solid var(--accent);color:var(--accent);border-radius:999px;padding:2px 9px;margin:2px}
.regime.none{border-color:var(--line);color:var(--dim)}
.cards{display:flex;flex-direction:column;gap:10px;margin:14px 0}
.card{display:block;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;
text-decoration:none;color:var(--ink)}
.card .row{display:flex;justify-content:space-between;align-items:center}
.card .sym{font-weight:bold;letter-spacing:.04em}
.card .px{font-size:1.3rem;margin-top:4px}
.card .zone{color:var(--dim);font-size:.8rem;margin-top:2px}
.up{color:var(--up)}.dn{color:var(--dn)}
.chip{font-family:ui-monospace,monospace;font-size:.68rem;padding:2px 8px;border-radius:999px}
.chip.NORMAL{background:#e8efe4;color:var(--up)}
.chip.PRICE_BREACH{background:#f7e6d8;color:var(--accent)}
.chip.THESIS_AT_RISK{background:#f5e9c8;color:#8a6d1a}
.chip.THESIS_BROKEN,.chip.UNRECONCILED{background:#f3dbd7;color:var(--dn)}
h1{font-size:1.3rem;font-weight:normal}h2{font-size:.8rem;letter-spacing:.15em;text-transform:uppercase;
color:var(--dim);margin:26px 0 8px;border-bottom:1px solid var(--line);padding-bottom:4px}
.sym-h{display:flex;align-items:baseline;gap:10px}.ver{font-size:.75rem;color:var(--dim)}
.list{list-style:none;padding:0;margin:0}.list li{padding:8px 0;border-bottom:1px dashed var(--line);font-size:.88rem}
.dim{color:var(--dim)}
pre{white-space:pre-wrap;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;
font-size:.78rem;overflow-x:auto}
.scoreboard{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;font-size:1rem}
.empty{color:var(--dim);font-style:italic}
svg.chart{width:100%;height:auto;background:var(--card);border:1px solid var(--line);border-radius:10px;margin:12px 0}
footer{position:fixed;bottom:0;left:0;right:0;text-align:center;font-size:.68rem;color:var(--dim);
background:var(--paper);border-top:1px solid var(--line);padding:8px;max-width:430px;margin-inline:auto}
`;

export function page(title: string, active: string, body: string, mode: string): string {
  const nav = [
    ['home', '/app', 'Home'],
    ['forecasts', '/app/forecasts', 'Forecasts'],
    ['journal', '/app/journal', 'Journal'],
    ['portfolio', '/app/portfolio', 'Portfolio'],
  ]
    .map(([key, href, label]) => `<a href="${href}" class="${active === key ? 'active' : ''}">${label}</a>`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${CSS}</style></head><body>
<header><span class="brand">ARJUNA</span><span class="mode-chip">🕶 ${esc(mode)}</span></header>
<nav>${nav}</nav>
${body}
<footer>Read-only through PH6 · Not advice. Your rules, applied.</footer>
</body></html>`;
}

export function statChip(state: string): string {
  return `<span class="chip ${esc(state)}">${esc(state)}</span>`;
}

/** Inline SVG price chart (adjusted series) with memo zone lines. */
export function svgPriceChart(points: Array<{ day: string; price: number }>, zones: MemoZones): string {
  if (points.length < 2) return `<p class="empty">Not enough price history for a chart yet.</p>`;
  const W = 400;
  const H = 220;
  const PAD = 8;
  const prices = points.map((p) => p.price);
  const zoneLevels = [zones.accumulate_below, zones.strong_buy_below, zones.thesis_break_below, zones.trim_above].filter(
    (z) => Number.isFinite(z)
  );
  const lo = Math.min(...prices, ...zoneLevels.filter((z) => z > Math.min(...prices) * 0.7)) * 0.99;
  const hi = Math.max(...prices, Math.min(...zoneLevels.filter((z) => z < Math.max(...prices) * 1.3).concat(Infinity))) * 1.01;
  const x = (i: number) => PAD + (i / (points.length - 1)) * (W - 2 * PAD);
  const y = (p: number) => H - PAD - ((p - lo) / (hi - lo)) * (H - 2 * PAD);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ');
  const zoneLines = (
    [
      ['accumulate', zones.accumulate_below],
      ['strong buy', zones.strong_buy_below],
      ['break', zones.thesis_break_below],
      ['trim', zones.trim_above],
    ] as Array<[string, number]>
  )
    .filter(([, lvl]) => lvl >= lo && lvl <= hi)
    .map(
      ([label, lvl]) =>
        `<line x1="${PAD}" x2="${W - PAD}" y1="${y(lvl).toFixed(1)}" y2="${y(lvl).toFixed(1)}" stroke="#b4551f" stroke-width="0.7" stroke-dasharray="4 4"/>
         <text x="${W - PAD}" y="${(y(lvl) - 3).toFixed(1)}" text-anchor="end" font-size="8" fill="#b4551f" font-family="ui-monospace,monospace">${label} ${lvl}</text>`
    )
    .join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="price chart">
${zoneLines}
<path d="${path}" fill="none" stroke="#2b2823" stroke-width="1.4"/>
</svg>`;
}

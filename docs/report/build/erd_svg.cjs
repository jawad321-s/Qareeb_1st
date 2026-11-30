// Draws the complete ERD (diagrams/22-erd-full.mmd) as a neat, hand-laid-out
// SVG: entity boxes on a fixed layout (erd_layout.cjs), right-angled lines,
// 1 / ∞ at the ends of each relationship, and a light background per group.
// Also writes PNG and PDF of the same drawing.
//
// Usage: node erd_svg.cjs ../diagrams/22-erd-full.mmd ../diagrams/22-erd-full
//        node erd_svg.cjs ../diagrams/22-erd-full.mmd --sizes   (box sizes only)
// Needs Playwright with Chromium (text is measured and rendered in the browser).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const [src, out] = process.argv.slice(2);
const LAY = require(path.join(__dirname, 'erd_layout.cjs'));
let L = LAY;

// ── Parse the Mermaid erDiagram ─────────────────────────────────────────────
const entities = {};
const rels = [];
let current = null;
for (const raw of fs.readFileSync(src, 'utf8').split('\n')) {
  const s = raw.trim();
  if (!s || s.startsWith('%%')) continue;
  if (current) {
    if (s === '}') { current = null; continue; }
    const m = s.match(/^(\w+)\s+(\w+)\s*((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)?\s*(?:"([^"]*)")?/);
    if (m) entities[current].attrs.push({ type: m[1], name: m[2], key: (m[3] || '').replace(/\s/g, ''), note: m[4] || '' });
    continue;
  }
  let m = s.match(/^(\w+)\s*\{$/);
  if (m) { current = m[1]; entities[current] = { name: current, attrs: [] }; continue; }
  m = s.match(/^(\w+)\s+([|}][|o])(--|\.\.)([o|][|{])\s+(\w+)\s*:\s*"?([^"]*?)"?\s*$/);
  if (m) rels.push({ a: m[1], l: m[2], dashed: m[3] === '..', r: m[4], b: m[5], label: m[6] });
}
for (const e of Object.values(entities)) {
  const sub = e.attrs.find((a) => a.note.includes('/'));
  e.sub = sub ? sub.note : '';
}
const many = (end) => (/[{}]/.test(end) ? '∞' : '1');

// ── Style ───────────────────────────────────────────────────────────────────
const C = { blue: '#2B4C9B', pale: '#EEF3FC', ink: '#111827', muted: '#6B7280', key: '#B45309', line: '#475569', odd: '#F5F8FD' };
const F = 'Arial, "Liberation Sans", Helvetica, sans-serif';
const HEAD = 32, SUB = 18, ROW = 21, KEYW = 50, PADX = 10;

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ deviceScaleFactor: 2 })).newPage();
  // Text widths, measured with the same font the drawing uses.
  const texts = [];
  for (const e of Object.values(entities)) {
    texts.push(['bold 15px ' + F, e.name], ['italic 11px ' + F, e.sub]);
    for (const a of e.attrs) texts.push(['13px ' + F, a.name], ['12px ' + F, a.type]);
  }
  const widths = await page.evaluate((texts) => {
    const c = document.createElement('canvas').getContext('2d');
    return texts.map(([font, t]) => { c.font = font; return c.measureText(t).width; });
  }, texts);
  let k = 0;
  for (const e of Object.values(entities)) {
    const title = widths[k++], sub = widths[k++];
    let nameW = 0, typeW = 0;
    for (const a of e.attrs) { nameW = Math.max(nameW, widths[k++]); typeW = Math.max(typeW, widths[k++]); }
    e.w = Math.ceil(Math.max(title + 30, sub + 20, KEYW + nameW + 18 + typeW + PADX, (L.minW || {})[e.name] || 0) / 2) * 2;
    e.h = HEAD + (e.sub ? SUB : 0) + e.attrs.length * ROW + 4;
  }
  if (out === '--sizes') {
    for (const e of Object.values(entities)) console.log(e.name.padEnd(22), e.w, 'x', e.h);
    await browser.close();
    return;
  }

  // The layout may be computed from the box sizes.
  if (LAY.layout) L = { ...LAY, ...LAY.layout((n) => [entities[n].w, entities[n].h]) };

  // ── Place the boxes ───────────────────────────────────────────────────────
  for (const [name, [x, y]] of Object.entries(L.pos)) {
    if (!entities[name]) throw new Error('layout names unknown entity ' + name);
    Object.assign(entities[name], { x, y });
  }
  for (const e of Object.values(entities)) if (e.x === undefined) throw new Error('no position for ' + e.name);

  // ── Lines: each end on a side (t, b, l, r) of its box; ends that share a
  // side are spread along it in the order of where the other end is. ───────
  const routes = rels.map((rel, i) => {
    const spec = L.routes[`${rel.a}>${rel.b}>${rel.label}`] || L.routes[`${rel.a}>${rel.b}`];
    if (!spec) throw new Error(`no route for ${rel.a} -> ${rel.b} (${rel.label})`);
    return { i, rel, ...spec };
  });
  const sideOf = (e, side) => ({ t: [e.x, e.y, 1, 0], b: [e.x, e.y + e.h, 1, 0], l: [e.x, e.y, 0, 1], r: [e.x + e.w, e.y, 0, 1] }[side]);
  const centre = (e) => [e.x + e.w / 2, e.y + e.h / 2];
  const ends = new Map(); // "entity:side" -> [{route, end}]
  for (const r of routes) {
    for (const [end, ent, side] of [['a', r.rel.a, r.from], ['b', r.rel.b, r.to]]) {
      const key = `${ent}:${side}`;
      if (!ends.has(key)) ends.set(key, []);
      ends.get(key).push({ r, end });
    }
  }
  for (const [key, list] of ends) {
    const [ent, side] = key.split(':');
    const e = entities[ent];
    const horiz = side === 't' || side === 'b';
    // Order by the far end (or its explicit order), so lines don't cross here.
    const far = (it) => {
      const o = entities[it.end === 'a' ? it.r.rel.b : it.r.rel.a];
      const fixed = it.r[it.end === 'a' ? 'fromAt' : 'toAt'];
      if (fixed !== undefined) return fixed * 1e6;
      return horiz ? centre(o)[0] : centre(o)[1];
    };
    list.sort((p, q) => far(p) - far(q));
    const len = horiz ? e.w : e.h;
    const start = horiz ? 0 : HEAD + (e.sub ? SUB : 0); // lines leave from the rows, not the header
    list.forEach((it, j) => {
      const fixed = it.r[it.end === 'a' ? 'fromAt' : 'toAt'];
      const t = fixed !== undefined ? fixed : (j + 1) / (list.length + 1);
      const along = start + (len - start) * t;
      const [sx, sy] = sideOf(e, side);
      it.r[it.end] = horiz ? [Math.round(e.x + along), sy] : [sx, Math.round(e.y + along)];
    });
  }
  // Where the middle step of a two-bend line goes: lines leaving the same side
  // in the same direction are stacked, the farthest one nearest the box, so
  // they never cross each other.
  const groups = new Map();
  for (const r of routes) {
    if (r.via || r.mid !== undefined) continue;
    const vA = r.from === 't' || r.from === 'b', vB = r.to === 't' || r.to === 'b';
    if (vA !== vB) continue;
    const d = vA ? Math.sign(r.b[0] - r.a[0]) : Math.sign(r.b[1] - r.a[1]);
    if (d === 0) continue;
    const key = `${r.rel.a}:${r.from}:${d}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const list of groups.values()) {
    const vert = list[0].from === 't' || list[0].from === 'b';
    const k = vert ? 1 : 0;
    const src = list[0].a[k];
    const room = Math.min(...list.map((r) => Math.abs(r.b[k] - src)));
    const dir = Math.sign(list[0].b[k] - src);
    const step = Math.min(L.step || 18, room / (list.length + 1));
    list.sort((p, q) => Math.abs(q.b[1 - k] - q.a[1 - k]) - Math.abs(p.b[1 - k] - p.a[1 - k]));
    list.forEach((r, j) => { r.mid = Math.round(src + dir * step * (j + 1 + (L.midStart || 0))); });
  }
  // Right-angled path between the two ends, through `via` points if given.
  for (const r of routes) {
    // Ends a pixel or two apart: make the line straight.
    const hA0 = r.from === 'l' || r.from === 'r', hB0 = r.to === 'l' || r.to === 'r';
    if (!r.via && hA0 && hB0 && Math.abs(r.a[1] - r.b[1]) < 4) r.b = [r.b[0], r.a[1]];
    if (!r.via && !hA0 && !hB0 && Math.abs(r.a[0] - r.b[0]) < 4) r.b = [r.a[0], r.b[1]];
    const [ax, ay] = r.a, [bx, by] = r.b;
    let pts;
    if (r.via) pts = [r.a, ...r.via.map(([x, y]) => [x === '=' ? ax : x === '~' ? bx : x, y === '=' ? ay : y === '~' ? by : y]), r.b];
    else {
      const hA = r.from === 'l' || r.from === 'r', hB = r.to === 'l' || r.to === 'r';
      if (hA && hB) { const mx = r.mid ?? Math.round((ax + bx) / 2); pts = [r.a, [mx, ay], [mx, by], r.b]; }
      else if (!hA && !hB) { const my = r.mid ?? Math.round((ay + by) / 2); pts = [r.a, [ax, my], [bx, my], r.b]; }
      else if (hA) pts = [r.a, [bx, ay], r.b];
      else pts = [r.a, [ax, by], r.b];
    }
    // Drop zero-length steps, then points in the middle of a straight run.
    const kept = pts.filter((p, j) => j === 0 || p[0] !== pts[j - 1][0] || p[1] !== pts[j - 1][1]);
    r.pts = kept.filter((p, j) => {
      if (j === 0 || j === kept.length - 1) return true;
      const [q, n] = [kept[j - 1], kept[j + 1]];
      return !((q[0] === p[0] && p[0] === n[0]) || (q[1] === p[1] && p[1] === n[1]));
    });
  }

  // ── SVG ───────────────────────────────────────────────────────────────────
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const W = L.size[0], H = L.size[1];
  const svg = [];
  svg.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family='${F}'>`);
  svg.push(`<rect width="${W}" height="${H}" fill="#FFFFFF"/>`);
  if (L.title) svg.push(`<text x="${W / 2}" y="44" text-anchor="middle" font-size="26" font-weight="bold" fill="${C.ink}" direction="rtl">${esc(L.title)}</text>`);
  // Groups behind everything: a rounded box around the members, or a T shape
  // (a narrow box on top of a wide one) when given in two parts.
  const box = (names, pad, top) => {
    const ms = names.map((n) => entities[n]);
    return [Math.min(...ms.map((e) => e.x)) - pad, Math.min(...ms.map((e) => e.y)) - pad - top,
      Math.max(...ms.map((e) => e.x + e.w)) + pad, Math.max(...ms.map((e) => e.y + e.h)) + pad];
  };
  for (const g of L.groups) {
    const pad = g.pad ?? 24;
    let tx, ty;
    if (g.parts) {
      const [A, B] = [box(g.parts[0], pad, 30), box(g.parts[1], pad, 0)];
      A[2] += g.extendRight || 0; // room for the title beside the lines
      const r = 16;
      const d = `M${A[0] + r},${A[1]} H${A[2] - r} Q${A[2]},${A[1]} ${A[2]},${A[1] + r} V${B[1]} H${B[2] - r} Q${B[2]},${B[1]} ${B[2]},${B[1] + r}` +
        ` V${B[3] - r} Q${B[2]},${B[3]} ${B[2] - r},${B[3]} H${B[0] + r} Q${B[0]},${B[3]} ${B[0]},${B[3] - r} V${B[1] + r} Q${B[0]},${B[1]} ${B[0] + r},${B[1]}` +
        ` H${A[0]} V${A[1] + r} Q${A[0]},${A[1]} ${A[0] + r},${A[1]} Z`;
      svg.push(`<path d="${d}" fill="${g.fill}" stroke="${g.stroke}" stroke-opacity="0.45" stroke-width="1.5"/>`);
      [tx, ty] = [A[2] - 14, A[1] + 22];
    } else {
      const [x0, y0, x1, y1] = box(g.members, pad, 30);
      svg.push(`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="16" fill="${g.fill}" stroke="${g.stroke}" stroke-opacity="0.45" stroke-width="1.5"/>`);
      [tx, ty] = [x1 - 14, y0 + 22];
    }
    svg.push(`<text x="${tx}" y="${ty}" text-anchor="start" font-size="16" font-weight="bold" fill="${g.stroke}" direction="rtl">${esc(g.title)}</text>`);
  }
  // Lines, then their marks and names.
  const labels = [];
  for (const r of routes) {
    const d = r.pts.map((p, j) => `${j ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
    svg.push(`<path d="${d}" fill="none" stroke="${C.line}" stroke-width="1.6"${r.rel.dashed ? ' stroke-dasharray="7 5"' : ''}/>`);
    // 1 / ∞ just outside each box, beside the line.
    for (const [end, side, mark] of [['a', r.from, many(r.rel.l)], ['b', r.to, many(r.rel.r)]]) {
      const [x, y] = r[end];
      const off = { t: [9, -12], b: [9, 22], l: [-16, -7], r: [8, -7] }[side];
      const flip = r[end === 'a' ? 'markA' : 'markB'];
      const [dx, dy] = flip ? flip : off;
      labels.push(`<text x="${x + dx}" y="${y + dy}" font-size="${mark === '∞' ? 21 : 17}" font-weight="bold" fill="${C.key}"${side === 'l' && !flip ? ' text-anchor="end"' : ''}>${mark}</text>`);
    }
    // Name on the longest segment.
    if (r.rel.label && !r.hideLabel) {
      let best = -1, at = [0, 0], horiz = true;
      for (let j = 1; j < r.pts.length; j++) {
        const [x0, y0] = r.pts[j - 1], [x1, y1] = r.pts[j];
        const len = Math.abs(x1 - x0) + Math.abs(y1 - y0);
        const seg = r.labelSeg === 'last' ? r.pts.length - 2 : r.labelSeg;
        if (seg !== undefined ? j - 1 === seg : len > best) {
          best = len; at = [(x0 + x1) / 2, (y0 + y1) / 2]; horiz = y0 === y1;
        }
      }
      if (r.labelAt) at = r.labelAt;
      const t = esc(r.rel.label);
      const tw = t.length * 6.3 + 10;
      if (horiz && best < 150) {
        // Short line between two boxes: the name under it (the 1 / ∞ are above).
        labels.push(`<text x="${at[0]}" y="${at[1] + 17}" text-anchor="middle" font-size="12" font-style="italic" fill="#334155">${t}</text>`);
      } else if (horiz) {
        labels.push(`<rect x="${at[0] - tw / 2}" y="${at[1] - 9}" width="${tw}" height="17" rx="4" fill="#FFFFFF"/>`);
        labels.push(`<text x="${at[0]}" y="${at[1] + 4}" text-anchor="middle" font-size="12" font-style="italic" fill="#334155">${t}</text>`);
      } else {
        // Beside a vertical line, on the side given (right by default).
        const left = r.labelSide === 'l';
        const x = left ? at[0] - 7 : at[0] + 7;
        labels.push(`<rect x="${left ? x - tw + 4 : x - 4}" y="${at[1] - 9}" width="${tw}" height="17" rx="4" fill="#FFFFFF" fill-opacity="0.85"/>`);
        labels.push(`<text x="${x}" y="${at[1] + 4}" text-anchor="${left ? 'end' : 'start'}" font-size="12" font-style="italic" fill="#334155">${t}</text>`);
      }
    }
  }
  // Boxes on top of the lines.
  for (const e of Object.values(entities)) {
    svg.push(`<g transform="translate(${e.x},${e.y})">`);
    svg.push(`<rect x="2" y="3" width="${e.w}" height="${e.h}" rx="7" fill="#0F172A" opacity="0.07"/>`);
    svg.push(`<rect width="${e.w}" height="${e.h}" rx="7" fill="#FFFFFF" stroke="${C.blue}" stroke-width="1.4"/>`);
    svg.push(`<path d="M0,7 a7,7 0 0 1 7,-7 h${e.w - 14} a7,7 0 0 1 7,7 v${HEAD - 7} h-${e.w} z" fill="${C.blue}"/>`);
    svg.push(`<text x="${e.w / 2}" y="21" text-anchor="middle" font-size="15" font-weight="bold" fill="#FFFFFF">${esc(e.name)}</text>`);
    let y = HEAD;
    if (e.sub) {
      svg.push(`<rect y="${y}" width="${e.w}" height="${SUB}" fill="${C.pale}"/>`);
      svg.push(`<text x="${e.w / 2}" y="${y + 13}" text-anchor="middle" font-size="11" font-style="italic" fill="${C.muted}">${esc(e.sub)}</text>`);
      y += SUB;
    }
    e.attrs.forEach((a, j) => {
      if (j % 2) svg.push(`<rect x="1" y="${y}" width="${e.w - 2}" height="${ROW}" fill="${C.odd}"/>`);
      if (a.key) svg.push(`<text x="${PADX - 2}" y="${y + 15}" font-size="10.5" font-weight="bold" fill="${C.key}">${a.key.replace(',', ' ')}</text>`);
      svg.push(`<text x="${KEYW}" y="${y + 15}" font-size="13" fill="${C.ink}">${esc(a.name)}</text>`);
      svg.push(`<text x="${e.w - PADX}" y="${y + 15}" text-anchor="end" font-size="12" fill="${C.muted}">${esc(a.type)}</text>`);
      y += ROW;
    });
    svg.push('</g>');
  }
  svg.push(...labels);
  // Legend.
  if (L.legend) {
    const [lx, ly] = L.legend;
    const rows = [
      ['1', 'الطرف الواحد من العلاقة', C.key, 17],
      ['∞', 'الطرف المتعدد من العلاقة', C.key, 21],
      ['PK', 'مفتاح أساسي', C.key, 12],
      ['FK', 'مفتاح أجنبي (يشير إلى كيان آخر)', C.key, 12],
      ['- -', 'علاقة بدون مفتاح أجنبي مخزّن (تُحدَّد عند الإرسال)', C.line, 15],
      ['a/{id}/b', 'مجموعة فرعية داخل مستند الكيان الأب', C.muted, 11],
    ];
    const lw = 400, lh = 46 + rows.length * 28;
    svg.push(`<rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" rx="12" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2"/>`);
    svg.push(`<text x="${lx + lw - 16}" y="${ly + 28}" text-anchor="start" font-size="16" font-weight="bold" fill="${C.ink}" direction="rtl">دليل الرموز</text>`);
    rows.forEach(([sym, text, col, size], j) => {
      const y = ly + 58 + j * 28;
      svg.push(`<text x="${lx + lw - 80}" y="${y}" text-anchor="start" font-size="14" fill="${C.ink}" direction="rtl">${esc(text)}</text>`);
      svg.push(`<text x="${lx + lw - 42}" y="${y + 1}" text-anchor="middle" font-size="${size}" font-weight="bold" fill="${col}"${sym === 'a/{id}/b' ? ' font-style="italic" font-weight="normal"' : ''}>${esc(sym)}</text>`);
    });
  }
  svg.push('</svg>');
  const svgText = svg.join('\n');
  fs.writeFileSync(out + '.svg', svgText);

  await page.setViewportSize({ width: W, height: H });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style></head><body>${svgText}</body></html>`);
  await page.screenshot({ path: out + '.png', clip: { x: 0, y: 0, width: W, height: H } });
  await page.pdf({ path: out + '.pdf', width: W + 'px', height: H + 'px', printBackground: true, pageRanges: '1' });
  console.log('drew', Object.keys(entities).length, 'entities,', rels.length, 'relationships,', W + 'x' + H);
  await browser.close();
})();

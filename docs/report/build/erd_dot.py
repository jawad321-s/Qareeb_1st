#!/usr/bin/env python3
"""Draws the complete ERD (diagrams/22-erd-full.mmd) with Graphviz.

The Mermaid file stays the one source: this script reads its entities and
relationships and writes a Graphviz version. Each line is marked 1 on the
"one" side and ∞ on the "many" side (NOTATION = 'one-many', the default in
erd_layout.py), or with crow's-foot ends (NOTATION = 'crowsfoot').

Usage:  python3 erd_dot.py ../diagrams/22-erd-full.mmd ../diagrams/22-erd-full
        -> 22-erd-full.dot, .svg, .png (and .pdf)
Needs Graphviz (`dot`, `neato`).
"""
import html
import re
import subprocess
import sys

SRC, OUT = sys.argv[1], sys.argv[2]
text = open(SRC, encoding='utf-8').read()

# ── Parse the Mermaid erDiagram ──────────────────────────────────────────────
REL = re.compile(r'^\s*(\w+)\s+([|}][|o])(--|\.\.)([o|][|{])\s+(\w+)\s*:\s*"?([^"]*?)"?\s*$')
entities, order, rels = {}, [], []
current = None
for line in text.splitlines():
    s = line.strip()
    if not s or s.startswith('%%'):
        continue
    if current:
        if s == '}':
            current = None
            continue
        m = re.match(r'(\w+)\s+(\w+)\s*((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)?\s*(?:"([^"]*)")?', s)
        if m:
            entities[current].append((m.group(1), m.group(2), (m.group(3) or '').replace(' ', ''), m.group(4) or ''))
        continue
    m = re.match(r'^(\w+)\s*\{$', s)
    if m:
        current = m.group(1)
        entities[current] = []
        order.append(current)
        continue
    m = REL.match(line)
    if m:
        rels.append(m.groups())

# Crow's-foot ends; Graphviz draws the first shape next to the entity.
LEFT = {'||': 'teetee', '|o': 'teeodot', '}o': 'crowodot', '}|': 'crowtee'}
RIGHT = {'||': 'teetee', 'o|': 'teeodot', 'o{': 'crowodot', '|{': 'crowtee'}
# 1 / ∞ ends: "many" when the Mermaid end has { or }, else "one".
def one_many(end):
    return '∞' if ('{' in end or '}' in end) else '1'

# Sub-collections: shown under the name instead of as a column.
def parent_note(attrs):
    for _, name, key, note in attrs:
        if '/' in note:
            return note, name
    return '', None

BLUE, PALE, INK, MUTED, KEY = '#2B4C9B', '#EEF3FC', '#111827', '#6B7280', '#B45309'

def label(name, attrs):
    note, skip = parent_note(attrs)
    rows = [f'<TR><TD COLSPAN="3" BGCOLOR="{BLUE}" ALIGN="CENTER" CELLPADDING="6"><FONT COLOR="white" POINT-SIZE="15"><B>{name}</B></FONT></TD></TR>']
    if note:
        rows.append(f'<TR><TD COLSPAN="3" BGCOLOR="{PALE}" ALIGN="CENTER"><FONT COLOR="{MUTED}" POINT-SIZE="10"><I>{html.escape(note)}</I></FONT></TD></TR>')
    for i, (typ, attr, key, _) in enumerate(attrs):
        bg = '#FFFFFF' if i % 2 == 0 else '#F5F8FD'
        k = f'<FONT COLOR="{KEY}" POINT-SIZE="10"><B>{key.replace(",", " ")}</B></FONT>' if key else ''
        # Ports r<i>w / r<i>m / r<i>e: a line can leave from a given row's cell.
        rows.append(
            f'<TR><TD PORT="r{i}w" ALIGN="LEFT" BGCOLOR="{bg}" WIDTH="34">{k}</TD>'
            f'<TD PORT="r{i}m" ALIGN="LEFT" BGCOLOR="{bg}"><FONT COLOR="{INK}">{attr}</FONT></TD>'
            f'<TD PORT="r{i}e" ALIGN="LEFT" BGCOLOR="{bg}"><FONT COLOR="{MUTED}" POINT-SIZE="11">{typ}</FONT></TD></TR>'
        )
    return f'<<TABLE BORDER="1" COLOR="{BLUE}" CELLBORDER="0" CELLSPACING="0" CELLPADDING="3">{"".join(rows)}</TABLE>>'

# ── Layout hints (erd_layout.py) ─────────────────────────────────────────────
LAYOUT = {}
try:
    exec(open(__file__.replace('erd_dot.py', 'erd_layout.py')).read(), {}, LAYOUT)
except FileNotFoundError:
    pass
NOTATION = LAYOUT.get('NOTATION', 'one-many')
# Entities with many lines: each line leaves from its own row, on the side
# facing the other entity, so the lines (and their 1 / ∞) don't pile up.
HUBS = LAYOUT.get('HUBS', [])


def build(ports):
    out = ['digraph ERD {',
           '  graph [fontname="Arial", bgcolor="white", pad="0.4", splines=true, nodesep=0.5, ranksep=0.9, outputorder=edgesfirst];',
           '  node [shape=plaintext, fontname="Arial", fontsize=12, margin=0];',
           '  edge [fontname="Arial", fontsize=11, color="#4B5563", fontcolor="#374151", penwidth=1.2, arrowsize=0.9, dir=both];']
    for name in order:
        out.append(f'  {name} [label={label(name, entities[name])}];')
    for i, (a, l, line, r, b, lab) in enumerate(rels):
        style = ', style=dashed' if line == '..' else ''
        extra = LAYOUT.get('EDGE_ATTRS', {}).get((a, b, lab), '')
        extra = f', {extra}' if extra else ''
        if i in ports:
            extra += f', tailport="{ports[i]}"'
        if NOTATION == 'crowsfoot':
            ends = f'arrowtail={LEFT[l]}, arrowhead={RIGHT[r]}'
        else:
            ends = (f'arrowtail=none, arrowhead=none, taillabel=<<B>{one_many(l)}</B>>, headlabel=<<B>{one_many(r)}</B>>, '
                    f'labelfontsize=22, labelfontcolor="{KEY}", labeldistance=1.5, labelangle=30')
        out.append(f'  {a} -> {b} [{ends}, label=" {html.escape(lab)} "{style}{extra}];')
    # Keeps an entity next to what it relates to (e.g. complaints by requests).
    for line in LAYOUT.get('EXTRA', []):
        out.append('  ' + line)
    out.append('}')
    return '\n'.join(out)


# Pass 1: lay out once to see where each entity lands.
ports = {}
if HUBS:
    plain = subprocess.run(['dot', '-Tplain'], input=build({}), capture_output=True, text=True, check=True).stdout
    nodes = [p for p in (ln.split() for ln in plain.splitlines()) if p and p[0] == 'node']
    xy = {p[1]: (float(p[2]), float(p[3])) for p in nodes}
    half = {p[1]: float(p[4]) / 2 for p in nodes}
    for hub in HUBS:
        mine = [(i, xy[b]) for i, (a, _, _, _, b, _) in enumerate(rels) if a == hub]
        hx, hw = xy[hub][0], half[hub] + 0.4
        # Left of the box: from its left side, the farthest from the top row;
        # right likewise; straight below: from the bottom of the last row.
        west = sorted([m for m in mine if m[1][0] < hx - hw], key=lambda m: m[1][0])
        east = sorted([m for m in mine if m[1][0] > hx + hw], key=lambda m: -m[1][0])
        below = sorted([m for m in mine if abs(m[1][0] - hx) <= hw], key=lambda m: m[1][0])
        n = len(entities[hub])
        for side, group in (('w', west), ('e', east)):
            for k, (i, _) in enumerate(group):
                row = min(n - 1, round(k * (n - 1) / max(1, len(group) - 1))) if len(group) > 1 else n // 2
                ports[i] = f'r{row}{side}:{side}'
        cells = ['w', 'm', 'e'] if len(below) != 2 else ['w', 'e']
        for k, (i, _) in enumerate(below):
            ports[i] = f'r{n - 1}{cells[k % len(cells)]}:s'

# Pass 2: the drawing.
open(OUT + '.dot', 'w', encoding='utf-8').write(build(ports))
for fmt in ['svg', 'png', 'pdf']:
    extra = ['-Gdpi=200'] if fmt == 'png' else []
    subprocess.run(['dot', f'-T{fmt}', *extra, OUT + '.dot', '-o', f'{OUT}.{fmt}'], check=True)
print('entities', len(order), 'relationships', len(rels), 'ports', len(ports))

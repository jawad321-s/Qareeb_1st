#!/usr/bin/env python3
"""Draws the complete ERD (diagrams/22-erd-full.mmd) with Graphviz.

The Mermaid file stays the one source: this script reads its entities and
relationships and writes a Graphviz version with crow's-foot ends, laid out on
a fixed grid (LAYOUT below) so the picture fits a landscape page.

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
        rows.append(
            f'<TR><TD ALIGN="LEFT" BGCOLOR="{bg}" WIDTH="34">{k}</TD>'
            f'<TD ALIGN="LEFT" BGCOLOR="{bg}"><FONT COLOR="{INK}">{attr}</FONT></TD>'
            f'<TD ALIGN="LEFT" BGCOLOR="{bg}"><FONT COLOR="{MUTED}" POINT-SIZE="11">{typ}</FONT></TD></TR>'
        )
    return f'<<TABLE BORDER="1" COLOR="{BLUE}" CELLBORDER="0" CELLSPACING="0" CELLPADDING="3">{"".join(rows)}</TABLE>>'

# ── Layout: grid cell (column, row) per entity ───────────────────────────────
LAYOUT = {}
try:
    exec(open(__file__.replace('erd_dot.py', 'erd_layout.py')).read(), {}, LAYOUT)
except FileNotFoundError:
    pass
POS = LAYOUT.get('POS', {})
COL_W, ROW_H = LAYOUT.get('COL_W', 3.6), LAYOUT.get('ROW_H', 3.4)
ENGINE = 'neato' if POS else LAYOUT.get('ENGINE', 'dot')

out = ['digraph ERD {',
       '  graph [fontname="Arial", bgcolor="white", pad="0.4", splines=%s, overlap=false, sep="+18", nodesep=0.5, ranksep=0.9, outputorder=edgesfirst];' % LAYOUT.get('SPLINES', 'true'),
       '  node [shape=plaintext, fontname="Arial", fontsize=12, margin=0];',
       f'  edge [fontname="Arial", fontsize=11, color="#4B5563", fontcolor="#374151", penwidth=1.2, arrowsize=0.9, dir=both];']
for name in order:
    pos = ''
    if name in POS:
        c, r = POS[name]
        pos = f', pos="{c * COL_W * 72:.1f},{-r * ROW_H * 72:.1f}!"'
    out.append(f'  {name} [label={label(name, entities[name])}{pos}];')
for a, l, line, r, b, lab in rels:
    style = ', style=dashed' if line == '..' else ''
    extra = LAYOUT.get('EDGE_ATTRS', {}).get((a, b, lab), '')
    extra = f', {extra}' if extra else ''
    out.append(f'  {a} -> {b} [arrowtail={LEFT[l]}, arrowhead={RIGHT[r]}, label=" {html.escape(lab)} "{style}{extra}];')
# Keeps an entity next to what it relates to (e.g. complaints by requests).
for line in LAYOUT.get('EXTRA', []):
    out.append('  ' + line)
out.append('}')
open(OUT + '.dot', 'w', encoding='utf-8').write('\n'.join(out))

for fmt in ['svg', 'png', 'pdf']:
    extra = ['-Gdpi=200'] if fmt == 'png' else []
    subprocess.run([ENGINE, '-n2' if POS else '-q', f'-T{fmt}', *extra, OUT + '.dot', '-o', f'{OUT}.{fmt}'], check=True)
print('entities', len(order), 'relationships', len(rels), 'engine', ENGINE)

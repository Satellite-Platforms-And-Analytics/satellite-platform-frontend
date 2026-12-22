#!/usr/bin/env python
"""
Wire /launches into the frontend: nav entry and the CSS it needs.

Run from the frontend repo root:   python patch_frontend.py

All-or-nothing. Every anchor is checked before anything is written; if
one has moved, nothing changes and it says which.
"""
from __future__ import annotations
import io, pathlib, sys

NAV = pathlib.Path("components/Nav.tsx")
CSS = pathlib.Path("app/globals.css")

edits: list[tuple[pathlib.Path, str, str]] = []

edits.append((NAV,
'''  { key: "research", href: "/research", label: "R&D" },
];''',
'''  { key: "research", href: "/research", label: "R&D" },
  { key: "launches", href: "/launches", label: "Launches" },
];'''))

edits.append((CSS,
"""/* ── R&D (/research), added 2026-09-15 ──""",
"""/* ── Upcoming launches (/launches), added 2026-09-20 ───────────────────
   MVP piece 2's surface. The page's whole job is keeping 20 real dates
   distinguishable from 343 guesses, so the styling has exactly two jobs:
   make "no date at all" read as an absence rather than a category, and
   make an approximate time look like prose rather than a timestamp. */

/* Undated is an ABSENCE, not a third series. It gets the muted ink token
   and a hatch rather than a hue, because giving it a colour would imply
   it belongs on the same axis as the other two. */
.seg.none {
  background: repeating-linear-gradient(
    135deg,
    rgba(148, 163, 184, 0.35) 0 3px,
    transparent 3px 6px
  );
  border: 1px solid var(--line);
  color: var(--muted);
}

.legend.inline i.none {
  background: repeating-linear-gradient(
    135deg,
    rgba(148, 163, 184, 0.55) 0 2px,
    transparent 2px 4px
  );
  border: 1px solid var(--line);
}

/* An approximate time is PROSE. Not tabular-nums, not right-aligned, not
   monospaced - every one of those signals "this is a measurement", and
   the whole point is that "2027" and "the 2030s" are not. */
.table-wrap td.approx,
.table-wrap th.approx {
  font-variant-numeric: normal;
  text-align: left;
  color: var(--fg);
  font-style: italic;
}

main.wide h2 {
  margin: 2.2rem 0 0.2rem;
  font-size: 1.05rem;
  font-weight: 600;
}

main.wide h2 + p.muted {
  margin: 0 0 0.9rem;
  font-size: 0.82rem;
}

/* ── R&D (/research), added 2026-09-15 ──"""))

missing, texts = [], {}
for path, old, new in edits:
    if path not in texts:
        if not path.is_file():
            missing.append(f"FILE NOT FOUND: {path}")
            texts[path] = ""
            continue
        texts[path] = io.open(path, encoding="utf-8").read()
    if texts[path].count(old) != 1:
        missing.append(f"{path}: anchor appears {texts[path].count(old)}x "
                       f"-> {old.splitlines()[0][:60]!r}")

if missing:
    print("NOTHING WAS WRITTEN. Anchors that did not match exactly once:\n")
    for m in missing:
        print("  " + m)
    sys.exit(1)

for path, old, new in edits:
    texts[path] = texts[path].replace(old, new, 1)
for path, body in texts.items():
    io.open(path, "w", encoding="utf-8", newline="\n").write(body)
    print(f"  updated {path}")
print(f"\n{len(edits)} edits across {len(texts)} files.")

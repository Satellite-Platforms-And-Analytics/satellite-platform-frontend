/**
 * lib/selection.ts — the selection that travels between surfaces.
 *
 * WHY THIS EXISTS
 * ===============
 * Until 2026-12-21 every surface in this app was self-contained. Picking
 * an organisation on /organizations told /research nothing; the globe's
 * country filter died at the route boundary. Each page answered its own
 * question well and the app answered no question that crossed two of
 * them — which is the difference between five pages and a dashboard.
 *
 * THE SELECTION LIVES IN THE URL, AND NOWHERE ELSE.
 * Not in React context, not in localStorage, not in a store. Three
 * consequences, all of them the reason:
 *
 *   1. A view someone reaches is a view they can send to someone else.
 *      A dashboard whose state is in memory produces screenshots; one
 *      whose state is in the address bar produces links.
 *   2. The back button works, because the browser already knows how to
 *      undo a URL.
 *   3. Server components can read it. Next's `searchParams` is handed to
 *      a page before anything renders, so a surface can be filtered
 *      server-side instead of fetching everything and hiding most of it.
 *
 * KEYS ARE SHORT AND STABLE because they appear in links people keep.
 * Adding one is cheap; renaming one breaks every saved link, so the
 * names here are deliberately boring.
 */

/** A selection is at most one value per dimension. */
export type Selection = {
  /** `organizations.code` — GCAT's code, the key the catalogue joins on. */
  org?: string;
  /** `countries.code` — ISO-ish, as `satellites.country_code` carries it. */
  country?: string;
  /** `research_activity_by_area.tx_area` — a NASA taxonomy top-level area. */
  area?: string;
};

export const SELECTION_KEYS = ["org", "country", "area"] as const;

/** Next hands page components this shape; a repeated param arrives as an array. */
export type RawSearchParams = Record<string, string | string[] | undefined>;

/**
 * Read a selection out of whatever Next passed in.
 *
 * TAKES THE FIRST VALUE OF A REPEATED KEY rather than the last, and
 * never both. `?org=A&org=B` is not a two-organisation selection — this
 * model has no such thing — so it has to resolve to one, and the first
 * is the one a reader typing a URL by hand would expect.
 *
 * Empty strings are dropped. `?org=` is how a cleared control serialises
 * and it means no selection, not a selection of nothing.
 */
export function readSelection(params: RawSearchParams | undefined): Selection {
  const out: Selection = {};
  if (!params) return out;
  for (const key of SELECTION_KEYS) {
    const raw = params[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === "string" && value.trim() !== "") {
      out[key] = value.trim();
    }
  }
  return out;
}

/** Read a selection from a `URLSearchParams`, for client components. */
export function readSelectionFromQuery(
  query: URLSearchParams | null | undefined,
): Selection {
  if (!query) return {};
  const raw: RawSearchParams = {};
  for (const key of SELECTION_KEYS) {
    const v = query.get(key);
    if (v !== null) raw[key] = v;
  }
  return readSelection(raw);
}

/**
 * Attach a selection to a path, producing the href a tile should link to.
 *
 * Keys are emitted in SELECTION_KEYS order, not insertion order, so the
 * same selection always produces the same string. Two links that mean
 * the same thing should look the same — otherwise a cache keyed on the
 * URL stores it twice and "is this the page I was just on" stops being
 * answerable by eye.
 */
export function withSelection(path: string, selection: Selection): string {
  const query = new URLSearchParams();
  for (const key of SELECTION_KEYS) {
    const value = selection[key];
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

/** A new selection with one dimension set, or cleared when value is null. */
export function withValue(
  selection: Selection,
  key: (typeof SELECTION_KEYS)[number],
  value: string | null,
): Selection {
  const next: Selection = { ...selection };
  if (value === null || value === "") delete next[key];
  else next[key] = value;
  return next;
}

/** True when nothing is selected — used to decide whether to show a clear control. */
export function isEmpty(selection: Selection): boolean {
  return SELECTION_KEYS.every((k) => !selection[k]);
}

/** Human-readable, for the "showing X" line. Order matches SELECTION_KEYS. */
export function describe(selection: Selection): string[] {
  const parts: string[] = [];
  if (selection.org) parts.push(`organisation ${selection.org}`);
  if (selection.country) parts.push(`country ${selection.country}`);
  if (selection.area) parts.push(`area ${selection.area}`);
  return parts;
}

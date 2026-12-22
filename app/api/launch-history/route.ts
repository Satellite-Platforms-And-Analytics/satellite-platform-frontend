/**
 * GET /api/launch-history — what reached orbit, by year, and what is listed ahead.
 *
 * TWO SERIES THAT COUNT DIFFERENT THINGS, AND NEVER ONE LINE
 * ==========================================================
 * The request was "satellite launches over time and what is coming up".
 * This database cannot answer the first half as asked, and the gap is
 * worth stating rather than papering over:
 *
 *   HISTORY counts PAYLOADS, from `satellites.launch_date`. There is no
 *   launches table — nothing records a launch EVENT with its manifest —
 *   so the only historical series available is objects, grouped by the
 *   date they went up. One Falcon 9 carrying 60 Starlinks is 60 rows.
 *
 *   UPCOMING counts LAUNCH EVENTS, from `upcoming_launches_current`.
 *   That source is a manifest of flights, not of payloads.
 *
 * So a 2024 bar of 2,800 and a 2027 bar of 40 are not comparable, and
 * joining them into one line would make the future look like a collapse
 * when it is a change of unit. They are returned as separate series with
 * their unit named, and the component is required to render them apart.
 * This is the same discipline Launches.tsx already applies to schedule
 * versus list.
 *
 * WHY THE AGGREGATION IS HERE AND NOT IN SQL
 * ==========================================
 * PostgREST cannot express GROUP BY, and there is no view for this yet.
 * 013 and 014 set the precedent — when a page needs a grouped count, the
 * right answer is a view — and that is the better long-term fix here
 * too: `payloads_by_launch_year` would turn 18,000 transferred dates
 * into seventy rows. It is not done yet because it needs a migration and
 * a grant, and the grant is the half that was just missed once (023).
 *
 * Until then this pages through one column, server-side, cached for an
 * hour. The row cap is real and handled: PostgREST returns at most 1,000
 * rows per request, so a single unpaged read would have silently
 * reported the first thousand payloads ever catalogued as the whole of
 * history.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/** PostgREST's per-request ceiling. Not a choice; a fact to page around. */
const PAGE = 1000;

/**
 * How many pages to read before giving up and SAYING SO.
 *
 * 25,000 payloads is comfortably past the ~18,000 in the catalogue, so
 * hitting this means something changed by an order of magnitude. The
 * response then carries `truncated: true` and the component prints it,
 * because a chart quietly missing its last years is worse than a chart
 * that admits it stopped.
 */
const MAX_PAGES = 25;

/** Years before this are present but thin; the axis starts here. */
const FIRST_YEAR = 1957;

export type YearPoint = { year: number; count: number };

export type LaunchHistoryPayload = {
  history: {
    unit: "payloads";
    scope: string;
    points: YearPoint[];
    total: number;
    truncated: boolean;
  };
  upcoming: {
    unit: "launch events";
    scope: string;
    points: YearPoint[];
    total: number;
    /** Listed but with no usable date — counted, never plotted. */
    undated: number;
  };
  error?: string;
};

function client(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function GET() {
  const db = client();
  if (!db) {
    return Response.json(
      { error: "SUPABASE_URL and SUPABASE_ANON_KEY are not set." },
      { status: 500 },
    );
  }

  // ── History: payloads by launch year ────────────────────────────────
  const byYear = new Map<number, number>();
  let total = 0;
  let truncated = false;
  let page = 0;

  for (; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from("satellites")
      .select("launch_date")
      .eq("object_type", "PAYLOAD")
      .not("launch_date", "is", null)
      .order("launch_date", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);

    if (error) {
      return Response.json({ error: error.message }, { status: 502 });
    }
    const rows = data ?? [];
    for (const r of rows) {
      const d = r.launch_date as string | null;
      if (!d) continue;
      const year = Number(d.slice(0, 4));
      if (!Number.isFinite(year) || year < FIRST_YEAR) continue;
      byYear.set(year, (byYear.get(year) ?? 0) + 1);
      total++;
    }
    if (rows.length < PAGE) break;
  }
  if (page >= MAX_PAGES) truncated = true;

  // ── Upcoming: launch events by year of `net` ────────────────────────
  const aheadByYear = new Map<number, number>();
  let aheadTotal = 0;
  let undated = 0;

  const { data: ahead, error: aheadErr } = await db
    .from("upcoming_launches_current")
    .select("net")
    .limit(PAGE);

  if (!aheadErr) {
    for (const r of ahead ?? []) {
      const net = r.net as string | null;
      aheadTotal++;
      if (!net) {
        undated++;
        continue;
      }
      const year = Number(net.slice(0, 4));
      if (!Number.isFinite(year)) {
        undated++;
        continue;
      }
      aheadByYear.set(year, (aheadByYear.get(year) ?? 0) + 1);
    }
  }

  const sort = (m: Map<number, number>): YearPoint[] =>
    [...m.entries()]
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => a.year - b.year);

  const payload: LaunchHistoryPayload = {
    history: {
      unit: "payloads",
      scope:
        "rows in `satellites` with object_type = PAYLOAD and a launch " +
        "date — objects reaching orbit, NOT launch events",
      points: sort(byYear),
      total,
      truncated,
    },
    upcoming: {
      unit: "launch events",
      scope: aheadErr
        ? `upcoming unavailable: ${aheadErr.message}`
        : "rows in `upcoming_launches_current` — flights listed, most " +
          "at low date precision; see /launches for the split",
      points: sort(aheadByYear),
      total: aheadTotal,
      undated,
    },
  };

  return Response.json(payload, {
    headers: {
      "Cache-Control":
        "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}

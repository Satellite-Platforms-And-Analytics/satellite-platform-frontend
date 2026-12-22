/**
 * The mass x span quadrant: every catalogued object this platform holds
 * a measured size and weight for, tagged with who built it.
 *
 * WHY THESE TWO AXES AND NOT THE FIVE THAT WERE ASKED FOR
 * ======================================================
 * The request on 2026-12-21 was size, weight, power, capability and
 * cost. Measured against the catalogue that day: `rcs_size` had 17.6%
 * coverage overall and 0.0% for the 2020s, `mass_kg` was a column
 * nothing wrote, there was no power column anywhere, `purpose` was free
 * text and `cost_claims` held enterprise money only. Four of five axes
 * had no source.
 *
 * GCAT's main catalog supplied size, weight and the builder — 100.0% of
 * payloads, the 2020s included. UCS is the only source of power found
 * and is frozen at 2023-05-01, so `power_watts` comes back null until it
 * is loaded and the chart says so rather than drawing an empty axis.
 * **Per-object cost still has no source at all.**
 *
 * SPAN, NOT rcs_size
 * ==================
 * `rcs_size` is three buckets — SMALL, MEDIUM, LARGE — derived from
 * radar cross-section, which is a detection property rather than a
 * dimension. GCAT's `Span` is the largest dimension across all
 * appendages, in metres, and is the thing a reader means by "how big is
 * it".
 *
 * PAGING, AND WHY IT IS NOT A LOOP THAT MIGHT NOT TERMINATE
 * ========================================================
 * PostgREST returns at most 1,000 rows per request, so ~16,000 points
 * means ~17 pages. MAX_PAGES is the ceiling and the response carries
 * `truncated` when it is reached, because a chart silently missing its
 * last four thousand points is worse than one that says so.
 *
 * ATTRIBUTION IS A CONDITION OF USE
 * =================================
 * GCAT is CC-BY. Crediting Jonathan McDowell is a licence term, not a
 * courtesy, so the credit travels in the payload and the component is
 * not free to omit it.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const PAGE = 1000;

/** 16,043 plottable rows on 2026-12-22 needs 17. */
const MAX_PAGES = 40;

export const ATTRIBUTION =
  "Physical data: GCAT, Jonathan McDowell (CC-BY). Power: UCS " +
  "Satellite Database.";

export type QuadrantPoint = {
  norad: number;
  name: string;
  massKg: number;
  spanM: number;
  /** GCAT flagged this figure '?' — an estimate good to about 20%. */
  massEst: boolean;
  spanEst: boolean;
  builder: string | null;
  year: number | null;
  kind: string | null;
  powerW: number | null;
};

export type QuadrantPayload = {
  points: QuadrantPoint[];
  /** The dividing lines. Medians, not means: both axes span four orders
   *  of magnitude and a mean would sit above almost every point. */
  median: { massKg: number; spanM: number };
  counts: {
    total: number;
    massEstimated: number;
    spanEstimated: number;
    withPower: number;
    /** Keyed heavy/light x large/small, relative to the medians. */
    quadrants: Record<string, number>;
  };
  /** How far the two axes are really one axis, and how much of the
   *  horizontal spread is a repeated constant. Both measured per
   *  request, because both depend on which objects are in scope. */
  shape: {
    /** Pearson r of log(mass) against log(span). */
    correlation: number;
    /** The single most repeated span, and how many objects share it. */
    modalSpan: { value: number; count: number } | null;
  };
  vintage: { oldest: string | null; newest: string | null };
  scope: string;
  truncated: boolean;
  attribution: string;
  error?: string;
};

/**
 * The row as `satellite_quadrant` returns it.
 *
 * Declared rather than inferred. supabase-js infers a row type from the
 * select string only when the query is one unbroken chain; this one adds
 * `.eq()` conditionally, and the inferred type collapses to a union with
 * GenericStringError, so every field access fails to compile. Writing
 * the shape out is the honest fix — it says what the view returns, and a
 * column renamed in the view becomes a compile error here rather than a
 * silent `undefined` at runtime.
 */
type QuadrantRow = {
  norad_id: number;
  name: string | null;
  object_type: string | null;
  launch_year: number | null;
  launch_mass_kg: number | string | null;
  mass_is_estimate: boolean | null;
  span_m: number | string | null;
  span_is_estimate: boolean | null;
  contractor: string | null;
  power_watts: number | string | null;
  oldest_as_of: string | null;
  newest_as_of: string | null;
};

function client(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/**
 * A launch year from a query parameter, or null for "no filter".
 *
 * THIS FUNCTION EXISTS BECAUSE Number("") IS 0.
 *
 * The first version read `Number(params.get("from") ?? "")` and tested
 * the result with Number.isFinite. An absent parameter became the empty
 * string, the empty string became 0, and 0 is perfectly finite — so a
 * missing filter was applied as `launch_year >= 0`, and since the
 * component never sends `to` at all, every request also carried
 * `launch_year <= 0`. The chart asked the database for objects launched
 * in year zero and correctly received none.
 *
 * It rendered as an empty plot reading "0 points · medians 0.00 kg ×
 * 0.00 m" — and the footer printed "Scope: payload, from 0, to 0",
 * which is the whole diagnosis, because the scope line was built from
 * the same two variables the query was. A parameter echoed back is
 * worth the line it costs.
 *
 * Returning null rather than NaN makes the absent case a value the type
 * system checks, instead of one more thing that happens to be falsy.
 */
function year(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export async function GET(request: Request) {
  const db = client();
  if (!db) {
    return Response.json(
      { error: "SUPABASE_URL and SUPABASE_ANON_KEY are not set." },
      { status: 500 },
    );
  }

  const params = new URL(request.url).searchParams;
  // Default to payloads. A spent upper stage has a mass and a span and
  // belongs on no chart about the space industry — but 96 of them are in
  // the view on purpose, because "how heavy are spent stages" is a real
  // question of the same data. `kind=all` asks it.
  const kind = params.get("kind") ?? "PAYLOAD";
  const from = year(params.get("from"));
  const to = year(params.get("to"));

  const points: QuadrantPoint[] = [];
  let truncated = false;
  let page = 0;
  let oldest: string | null = null;
  let newest: string | null = null;

  for (; page < MAX_PAGES; page++) {
    let q = db
      .from("satellite_quadrant")
      .select(
        "norad_id,name,object_type,launch_year,launch_mass_kg," +
          "mass_is_estimate,span_m,span_is_estimate,contractor," +
          "power_watts,oldest_as_of,newest_as_of",
      )
      .order("norad_id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);

    if (kind !== "all") q = q.eq("object_type", kind);
    if (from !== null) q = q.gte("launch_year", from);
    if (to !== null) q = q.lte("launch_year", to);

    const { data, error } = await q;
    if (error) {
      return Response.json({ error: error.message }, { status: 502 });
    }
    const rows = (data ?? []) as unknown as QuadrantRow[];
    for (const r of rows) {
      const mass = Number(r.launch_mass_kg);
      const span = Number(r.span_m);
      // The view already excludes nulls; this guards against a NaN
      // reaching a log scale, where it would silently drop the point.
      if (!Number.isFinite(mass) || !Number.isFinite(span)) continue;
      if (mass <= 0 || span <= 0) continue;
      points.push({
        norad: Number(r.norad_id),
        name: String(r.name ?? ""),
        massKg: mass,
        spanM: span,
        massEst: r.mass_is_estimate === true,
        spanEst: r.span_is_estimate === true,
        builder: r.contractor ?? null,
        year: r.launch_year == null ? null : Number(r.launch_year),
        kind: r.object_type ?? null,
        powerW: r.power_watts == null ? null : Number(r.power_watts),
      });
      const o = r.oldest_as_of;
      const n = r.newest_as_of;
      if (o && (oldest === null || o < oldest)) oldest = o;
      if (n && (newest === null || n > newest)) newest = n;
    }
    if (rows.length < PAGE) break;
  }
  if (page >= MAX_PAGES) truncated = true;

  const mMass = median(points.map((p) => p.massKg));
  const mSpan = median(points.map((p) => p.spanM));

  const quadrants: Record<string, number> = {
    "heavy-large": 0,
    "heavy-small": 0,
    "light-large": 0,
    "light-small": 0,
  };
  for (const p of points) {
    const heavy = p.massKg >= mMass ? "heavy" : "light";
    const large = p.spanM >= mSpan ? "large" : "small";
    quadrants[`${heavy}-${large}`]++;
  }

  // HOW INDEPENDENT ARE THESE TWO AXES, REALLY?
  //
  // Measured 2026-12-22 over the loaded payloads: r = 0.805, mass
  // scaling as span^1.04. Heavy things are big, nearly linearly, which
  // is why light-large held 27 points of 15,944 while the two diagonal
  // quadrants held 14,869 between them. A quadrant chart implies two
  // independent dimensions and these are close to one, so the figure is
  // computed per request and printed rather than left for a reader to
  // infer from a shape.
  let correlation = 0;
  if (points.length > 2) {
    const lx = points.map((p) => Math.log10(p.spanM));
    const ly = points.map((p) => Math.log10(p.massKg));
    const n = lx.length;
    const mx = lx.reduce((a, b) => a + b, 0) / n;
    const my = ly.reduce((a, b) => a + b, 0) / n;
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let i = 0; i < n; i++) {
      sxy += (lx[i] - mx) * (ly[i] - my);
      sxx += (lx[i] - mx) ** 2;
      syy += (ly[i] - my) ** 2;
    }
    const d = Math.sqrt(sxx * syy);
    correlation = d > 0 ? sxy / d : 0;
  }

  // GCAT assigns one estimated span per spacecraft DESIGN, so a large
  // constellation is a single vertical line rather than a cloud: 8,013
  // payloads share a span of exactly 29.0 m. Without this count the
  // horizontal spread inside the dense region reads as variation that
  // is not there.
  let modalSpan: { value: number; count: number } | null = null;
  const spanTally = new Map<number, number>();
  for (const p of points) {
    spanTally.set(p.spanM, (spanTally.get(p.spanM) ?? 0) + 1);
  }
  for (const [value, count] of spanTally) {
    if (!modalSpan || count > modalSpan.count) modalSpan = { value, count };
  }

  const scopeBits = [kind === "all" ? "all object types" : kind.toLowerCase()];
  if (from !== null) scopeBits.push(`from ${from}`);
  if (to !== null) scopeBits.push(`to ${to}`);

  const payload: QuadrantPayload = {
    points,
    median: { massKg: mMass, spanM: mSpan },
    counts: {
      total: points.length,
      massEstimated: points.filter((p) => p.massEst).length,
      spanEstimated: points.filter((p) => p.spanEst).length,
      withPower: points.filter((p) => p.powerW !== null).length,
      quadrants,
    },
    shape: { correlation, modalSpan },
    vintage: { oldest, newest },
    scope: scopeBits.join(", "),
    truncated,
    attribution: ATTRIBUTION,
  };
  return Response.json(payload);
}

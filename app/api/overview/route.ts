/**
 * GET /api/overview — the one request the landing dashboard makes.
 *
 * Three domains in one payload: industry and money, technology and
 * readiness, assets and operations. Data health is deliberately absent;
 * it is a real domain and it is for whoever runs the pipeline, not for
 * the page that answers "what does the space industry look like".
 *
 * EVERY SECTION FAILS ALONE
 * =========================
 * A dashboard that goes blank because one view is missing is worse than
 * five separate pages, because it loses the four that worked. So each
 * section is fetched independently and carries its own `error`, and the
 * page renders what it has. This is the same trade /api/organizations
 * already makes for production evidence, applied to the whole payload
 * rather than one optional extra.
 *
 * EVERY COUNT CARRIES ITS SCOPE
 * =============================
 * Not one number here is "the number of X in the world". They are counts
 * of what this database holds, which is a different and smaller thing,
 * and each one says so in a `scope` string that the page prints. The
 * organisations route already learned this the hard way: a field called
 * `total` on a truncated list claims a coverage it does not have.
 *
 * SELECTION IS NOT APPLIED HERE, YET
 * ==================================
 * The overview shows the whole picture and hands the selection onward to
 * the surface the reader clicks into. Filtering the headline figures by
 * the current selection is the obvious next step and deliberately not in
 * this first cut: every figure would need to state whether it respects
 * the filter, and half of them cannot (a country filter means nothing to
 * a cost_claims row keyed on a CIK). Showing a filtered number without
 * saying it is filtered is the failure this file is trying to avoid.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** How many rows each "top N" list carries. Enough to rank, short enough to read. */
const TOP_N = 8;

/** A headline figure, with the scope that keeps it honest. */
export type Figure = {
  label: string;
  value: number | null;
  /** What the number counts. Printed next to it, never omitted. */
  scope: string;
  /** Where clicking it goes, before the selection is appended. */
  href?: string;
};

export type RankRow = {
  /** The value a click puts into the selection, e.g. an org code. */
  key: string;
  label: string;
  value: number;
  /** Secondary line, e.g. a country or a date range. */
  note?: string | null;
};

export type Section = {
  id: string;
  title: string;
  /** One sentence on what this domain answers. */
  blurb: string;
  figures: Figure[];
  rank?: { title: string; unit: string; rows: RankRow[] } | null;
  /** Non-null when the section could not be built. The page says so. */
  error?: string | null;
};

function client(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/**
 * Exact row count without transferring the rows.
 *
 * Returns null rather than 0 on failure, because 0 and "could not ask"
 * are different answers and a dashboard that renders them identically is
 * the AD-116 failure this project keeps meeting: an absent result shown
 * as a measured one.
 */
async function countOf(
  db: SupabaseClient,
  relation: string,
): Promise<number | null> {
  const { count, error } = await db
    .from(relation)
    .select("*", { count: "exact", head: true });
  return error ? null : (count ?? null);
}

/** A missing relation reads as an unapplied migration, not a failed query. */
function explain(message: string, migration: string): string {
  return /relation .* does not exist/i.test(message)
    ? `${message} — ${migration} may not be applied to this database.`
    : message;
}

async function industry(db: SupabaseClient): Promise<Section> {
  const section: Section = {
    id: "industry",
    title: "Industry and money",
    blurb:
      "Who the players are, what they have flown, and what their " +
      "accounts say they earn and spend.",
    figures: [],
    rank: null,
    error: null,
  };

  const { data: orgs, error: orgErr } = await db
    .from("organization_activity")
    .select("code, display_name, name_short, state_code, payloads, objects")
    .order("payloads", { ascending: false })
    .limit(TOP_N);

  if (orgErr) {
    section.error = explain(orgErr.message, "013_organization_activity.sql");
  } else {
    section.rank = {
      title: "Most payloads flown",
      unit: "payloads",
      rows: (orgs ?? []).map((o) => ({
        key: o.code as string,
        label: (o.name_short as string | null) || (o.display_name as string),
        value: Number(o.payloads ?? 0),
        note: (o.state_code as string | null) ?? null,
      })),
    };
  }

  section.figures.push({
    label: "Organisations",
    value: await countOf(db, "organizations"),
    scope: "rows in `organizations`, from GCAT",
    href: "/organizations",
  });

  // The money layer. 021 created cost_claims; the first EDGAR write
  // landed 2026-12-21. Read slim and aggregate here: PostgREST cannot
  // GROUP BY, and the table is in the hundreds of rows, not millions.
  const { data: claims, error: claimErr } = await db
    .from("cost_claims")
    .select("subject_id, metric, source, as_of_date, value");

  if (claimErr) {
    section.figures.push({
      label: "Money claims",
      value: null,
      scope: explain(claimErr.message, "021_cost_claims.sql"),
    });
  } else {
    const rows = claims ?? [];
    const subjects = new Set(rows.map((r) => r.subject_id as string));
    const sources = new Set(rows.map((r) => r.source as string));
    const dates = rows
      .map((r) => r.as_of_date as string | null)
      .filter((d): d is string => !!d)
      .sort();
    section.figures.push(
      {
        label: "Money claims",
        value: rows.length,
        scope:
          `rows in \`cost_claims\` from ${sources.size} source(s)` +
          (dates.length
            ? `, as_of ${dates[0]} to ${dates[dates.length - 1]}`
            : ""),
      },
      {
        label: "Subjects with money",
        value: subjects.size,
        scope: "distinct subject_id — filers and awardees, not companies",
      },
    );
  }

  return section;
}

async function technology(db: SupabaseClient): Promise<Section> {
  const section: Section = {
    id: "technology",
    title: "Technology and readiness",
    blurb:
      "What capabilities exist, how mature they are, and what is being " +
      "advanced rather than flown.",
    figures: [],
    rank: null,
    error: null,
  };

  section.figures.push(
    {
      label: "Technologies",
      value: await countOf(db, "technologies"),
      scope: "curated rows in `technologies`, each with an assessment basis",
      href: "/readiness",
    },
    {
      label: "Research projects",
      value: await countOf(db, "research_projects"),
      scope: "rows in `research_projects`, from NASA TechPort",
      href: "/research",
    },
  );

  const { data: areas, error } = await db
    .from("research_activity_by_area")
    .select("tx_area, projects, performers, trl_mean")
    .order("projects", { ascending: false })
    .limit(TOP_N);

  if (error) {
    section.error = explain(error.message, "015_research_activity.sql");
  } else {
    section.rank = {
      title: "Most active taxonomy areas",
      unit: "projects",
      rows: (areas ?? []).map((a) => ({
        key: a.tx_area as string,
        label: a.tx_area as string,
        value: Number(a.projects ?? 0),
        // Deliberately not rounded into a level: an average TRL across
        // separately-funded projects summarises activity, it does not
        // assess a technology (AD-061).
        note:
          a.trl_mean === null ? null : `mean TRL ${Number(a.trl_mean)} (shape, not a level)`,
      })),
    };
  }

  return section;
}

async function assets(db: SupabaseClient): Promise<Section> {
  const section: Section = {
    id: "assets",
    title: "Assets and operations",
    blurb: "What is in orbit, whose it is, and what is going up next.",
    figures: [],
    rank: null,
    error: null,
  };

  section.figures.push({
    label: "Catalogued objects",
    value: await countOf(db, "satellites"),
    scope: "rows in `satellites` — payloads, stages and debris together",
    href: "/",
  });

  const { data: byCountry, error } = await db
    .from("satellites_by_country")
    .select("country, country_code, active_payloads, leo_count, meo_count, geo_count")
    .order("active_payloads", { ascending: false })
    .limit(TOP_N);

  if (error) {
    section.error = explain(error.message, "001_core_schema.sql");
  } else {
    const rows = byCountry ?? [];
    section.rank = {
      title: "Active payloads by country",
      unit: "payloads",
      rows: rows.map((r) => ({
        key: r.country_code as string,
        label: r.country as string,
        value: Number(r.active_payloads ?? 0),
        note:
          `LEO ${Number(r.leo_count ?? 0)} · ` +
          `MEO ${Number(r.meo_count ?? 0)} · ` +
          `GEO ${Number(r.geo_count ?? 0)}`,
      })),
    };
    section.figures.push({
      label: "Active payloads",
      value: rows.reduce((a, r) => a + Number(r.active_payloads ?? 0), 0),
      // The view ranks by active_payloads and this sums only the rows
      // returned, which is the top N. Saying so rather than calling it
      // a total.
      scope: `summed over the top ${rows.length} countries shown, not the catalogue`,
    });
  }

  section.figures.push({
    label: "Upcoming launches",
    value: await countOf(db, "upcoming_launches_current"),
    scope: "rows in `upcoming_launches_current` — the most recent scrape",
    href: "/launches",
  });

  return section;
}

export async function GET() {
  const db = client();
  if (!db) {
    return Response.json(
      {
        error:
          "SUPABASE_URL and SUPABASE_ANON_KEY are not set. Copy " +
          ".env.example to .env.local for local work, or add them as " +
          "environment variables in the Vercel project.",
      },
      { status: 500 },
    );
  }

  // Three independent reads. Promise.all rather than sequential because
  // they share nothing, and allSettled is not needed: each builder
  // catches its own failure into section.error and always resolves.
  const [a, b, c] = await Promise.all([
    industry(db),
    technology(db),
    assets(db),
  ]);

  return Response.json(
    { generated_at: new Date().toISOString(), sections: [a, b, c] },
    {
      headers: {
        "Cache-Control":
          "public, max-age=0, s-maxage=600, stale-while-revalidate=3600",
      },
    },
  );
}

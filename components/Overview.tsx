"use client";

/**
 * Overview — the landing dashboard, and the first surface in this app
 * that is about more than one domain.
 *
 * WHAT IT IS FOR
 * ==============
 * Five pages existed and no page answered a question that crossed two of
 * them. This one carries a headline figure per domain, a short ranking
 * under each, and a selection that TRAVELS: click an organisation here
 * and /organizations opens already filtered to it, because the selection
 * is in the URL rather than in this component's state.
 *
 * WHAT IT REFUSES TO DO
 * =====================
 * It prints no number without its scope. Every figure the API returns
 * carries a `scope` string saying what it counts — "rows in
 * `organizations`, from GCAT", not "organisations in the world" — and
 * this component renders it rather than deciding it is too long. A
 * dashboard's whole risk is that a big number in a big font reads as a
 * fact about the world when it is a fact about a table.
 *
 * A SECTION THAT FAILED SAYS SO, IN PLACE. The API builds each domain
 * independently and returns its error rather than throwing, so one
 * missing view costs one panel instead of the page. An empty panel with
 * no explanation would be worse than the five separate pages this
 * replaces.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  describe,
  isEmpty,
  readSelectionFromQuery,
  withSelection,
  withValue,
  type Selection,
} from "@/lib/selection";

type Figure = {
  label: string;
  value: number | null;
  scope: string;
  href?: string;
};

type RankRow = { key: string; label: string; value: number; note?: string | null };

type Section = {
  id: string;
  title: string;
  blurb: string;
  figures: Figure[];
  rank?: { title: string; unit: string; rows: RankRow[] } | null;
  error?: string | null;
};

type Payload = { generated_at: string; sections: Section[]; error?: string };

/**
 * Which selection key a section's ranking sets, and where it drills to.
 *
 * Held here rather than in the API because it is a fact about this app's
 * routes, not about the data. The API should not know that organisations
 * have a page.
 */
const DRILL: Record<
  string,
  { key: "org" | "country" | "area"; href: string } | undefined
> = {
  industry: { key: "org", href: "/organizations" },
  technology: { key: "area", href: "/research" },
  assets: { key: "country", href: "/" },
};

function num(n: number | null): string {
  return n === null ? "—" : n.toLocaleString("en-GB");
}

export default function Overview() {
  const query = useSearchParams();
  const selection: Selection = readSelectionFromQuery(query);

  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/overview")
      .then((r) => r.json())
      .then((j: Payload) => {
        if (!live) return;
        if (j.error) setError(j.error);
        else setData(j);
      })
      .catch((e: unknown) =>
        live ? setError(e instanceof Error ? e.message : String(e)) : undefined,
      );
    return () => {
      live = false;
    };
  }, []);

  if (error) {
    return (
      <p className="error">
        The overview could not be built: {error}
      </p>
    );
  }
  if (!data) return <p className="muted">Reading the database…</p>;

  const chosen = describe(selection);

  return (
    <>
      {!isEmpty(selection) && (
        <p className="caveat">
          <strong>Carrying a selection:</strong> {chosen.join(", ")}. Every
          link below keeps it, so the surface you open starts filtered.{" "}
          <Link href="/overview">Clear</Link>
        </p>
      )}

      <div className="domains">
        {data.sections.map((s) => {
          const drill = DRILL[s.id];
          return (
            <section key={s.id} className="domain">
              <h2>{s.title}</h2>
              <p className="lead muted">{s.blurb}</p>

              {s.error && (
                <p className="error">
                  This panel is incomplete: {s.error}
                </p>
              )}

              <div className="stats">
                {s.figures.map((f) => (
                  <div className="stat" key={f.label}>
                    <b>
                      {f.href ? (
                        <Link href={withSelection(f.href, selection)}>
                          {num(f.value)}
                        </Link>
                      ) : (
                        num(f.value)
                      )}
                    </b>
                    <span>{f.label}</span>
                    {/* The scope is not decoration. See the header. */}
                    <span className="scope muted">{f.scope}</span>
                  </div>
                ))}
              </div>

              {s.rank && s.rank.rows.length > 0 && (
                <>
                  <h3 className="rank-title">
                    {s.rank.title}{" "}
                    <span className="muted">
                      — top {s.rank.rows.length}, click to drill in
                    </span>
                  </h3>
                  <ol className="rank">
                    {s.rank!.rows.map((r) => {
                      const next = drill
                        ? withValue(selection, drill.key, r.key)
                        : selection;
                      const href = drill
                        ? withSelection(drill.href, next)
                        : undefined;
                      const body = (
                        <>
                          <span className="rank-label">{r.label}</span>
                          <span className="rank-value">
                            {r.value.toLocaleString("en-GB")}
                            <span className="muted"> {s.rank!.unit}</span>
                          </span>
                          {r.note && (
                            <span className="rank-note muted">{r.note}</span>
                          )}
                        </>
                      );
                      return (
                        <li key={r.key}>
                          {href ? <Link href={href}>{body}</Link> : body}
                        </li>
                      );
                    })}
                  </ol>
                </>
              )}
            </section>
          );
        })}
      </div>

      <p className="caveat">
        <strong>Read the scope lines.</strong> Nothing here counts the world
        — every figure counts rows in this database, which is a smaller and
        different thing. Figures generated{" "}
        {new Date(data.generated_at).toISOString().replace("T", " ").slice(0, 16)} UTC.
      </p>
    </>
  );
}

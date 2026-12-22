"use client";

/**
 * Payloads reaching orbit per year, and the manifest ahead.
 *
 * THE TWO SERIES ARE DRAWN APART ON PURPOSE
 * =========================================
 * History counts PAYLOADS; upcoming counts LAUNCH EVENTS. One Falcon 9
 * carrying sixty Starlinks is sixty rows on the left and would be one
 * row on the right. Drawn as a single line, the future would look like
 * a collapse when it is a change of unit — so there is a visible seam,
 * two legends, and the unit is printed on each.
 *
 * This is the same refusal Launches.tsx already makes between a
 * schedule and a list, and for the same reason: the chart's whole job
 * is the shape over time, and a shape that mixes units is a lie with a
 * trend line through it.
 *
 * WHY BARS AND NOT A LINE
 * =======================
 * A line implies a value between the points. There is no such thing as
 * half of 1998, and the interesting feature of this series — the
 * constellation era starting around 2019 — is a step, which bars show
 * honestly and a smoothed line flatters.
 *
 * INLINE SVG, NO CHART LIBRARY. The app already draws its globe on
 * canvas with d3-geo and its sparklines by hand; adding a charting
 * dependency for seventy bars would be the largest thing in the bundle.
 */
import { useEffect, useState } from "react";
import type { LaunchHistoryPayload, YearPoint } from "@/app/api/launch-history/route";

const W = 1000;
const H = 220;
const PAD = { top: 12, right: 10, bottom: 26, left: 44 };

function niceCeil(n: number): number {
  if (n <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(n));
  return Math.ceil(n / mag) * mag;
}

function Bars({
  points,
  max,
  years,
  className,
}: {
  points: YearPoint[];
  max: number;
  years: { first: number; last: number };
  className: string;
}) {
  const span = Math.max(1, years.last - years.first + 1);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const bw = plotW / span;
  return (
    <>
      {points.map((p) => {
        const h = max === 0 ? 0 : (p.count / max) * plotH;
        return (
          <rect
            key={p.year}
            className={className}
            x={PAD.left + (p.year - years.first) * bw}
            y={PAD.top + (plotH - h)}
            width={Math.max(1, bw - 1)}
            height={Math.max(h > 0 ? 1 : 0, h)}
          >
            <title>
              {p.year}: {p.count.toLocaleString("en-GB")}
            </title>
          </rect>
        );
      })}
    </>
  );
}

export default function LaunchHistory() {
  const [data, setData] = useState<LaunchHistoryPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/launch-history")
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
        return body as LaunchHistoryPayload;
      })
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  if (error) return <p className="error">The timeline could not be built: {error}</p>;
  if (!data) return <p className="muted">Reading the catalogue…</p>;

  const hist = data.history.points;
  const ahead = data.upcoming.points;
  if (!hist.length && !ahead.length) {
    return <p className="muted">No dated payloads or launches to plot.</p>;
  }

  const thisYear = new Date().getUTCFullYear();
  const first = hist.length ? hist[0].year : thisYear;
  const last = Math.max(
    hist.length ? hist[hist.length - 1].year : thisYear,
    ahead.length ? ahead[ahead.length - 1].year : thisYear,
  );
  const years = { first, last };

  // SEPARATE SCALES, LABELLED. A shared axis would compare payloads to
  // launch events, which is the error this component exists to avoid.
  const histMax = niceCeil(Math.max(...hist.map((p) => p.count), 1));
  const aheadMax = niceCeil(Math.max(...ahead.map((p) => p.count), 1));

  const plotW = W - PAD.left - PAD.right;
  const seamX = PAD.left + ((thisYear - first) / Math.max(1, last - first + 1)) * plotW;

  return (
    <div className="timeline">
      <svg viewBox={`0 0 ${W} ${H}`} className="timeline-svg" role="img"
           aria-label="Payloads reaching orbit per year, with upcoming launch events">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line className="t-grid" x1={PAD.left} x2={W - PAD.right}
                  y1={PAD.top + (H - PAD.top - PAD.bottom) * (1 - f)}
                  y2={PAD.top + (H - PAD.top - PAD.bottom) * (1 - f)} />
            <text className="t-axis" x={PAD.left - 6}
                  y={PAD.top + (H - PAD.top - PAD.bottom) * (1 - f) + 3}
                  textAnchor="end">
              {Math.round(histMax * f).toLocaleString("en-GB")}
            </text>
          </g>
        ))}

        <Bars points={hist} max={histMax} years={years} className="t-hist" />
        <Bars points={ahead} max={aheadMax} years={years} className="t-ahead" />

        {/* The seam. Everything right of it is a different unit. */}
        <line className="t-seam" x1={seamX} x2={seamX} y1={PAD.top} y2={H - PAD.bottom} />
        <text className="t-axis" x={seamX + 4} y={PAD.top + 10}>now</text>

        <text className="t-axis" x={PAD.left} y={H - 8}>{first}</text>
        <text className="t-axis" x={W - PAD.right} y={H - 8} textAnchor="end">{last}</text>
      </svg>

      <p className="legend">
        <span className="key t-hist-key" /> {data.history.total.toLocaleString("en-GB")}{" "}
        {data.history.unit} with a launch date
        {"  ·  "}
        <span className="key t-ahead-key" /> {data.upcoming.total.toLocaleString("en-GB")}{" "}
        {data.upcoming.unit} listed ahead
        {data.upcoming.undated > 0 && (
          <>
            {" "}
            ({data.upcoming.undated.toLocaleString("en-GB")} with no usable date,
            counted but not plotted)
          </>
        )}
      </p>

      <p className="caveat">
        <strong>The two halves count different things.</strong>{" "}
        {data.history.scope}. {data.upcoming.scope}. One rocket carrying sixty
        satellites is sixty on the left and one on the right, so the bars are
        drawn on separate scales and the drop at the seam is a change of unit,
        not a forecast.
        {data.history.truncated && (
          <>
            {" "}
            <strong>This history is incomplete:</strong> the paged read hit its
            page limit, so the later years are undercounted.
          </>
        )}
      </p>
    </div>
  );
}

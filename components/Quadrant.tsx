"use client";

/**
 * Mass against span, one point per orbital object, tagged with who
 * built it.
 *
 * WHY THIS IS FOUR AXES AND NOT THE FIVE THAT WERE ASKED FOR
 * =========================================================
 * The request was size, weight, power, capability and cost. The route's
 * docstring records what each axis had for a source when the catalogue
 * was measured; the short version is that GCAT supplies size, weight
 * and the builder for 100.0% of payloads including the 2020s, UCS is
 * the only source of power and stops at 2023-05-01, and **per-object
 * cost has no source at all**. The chart says so in its own footer
 * rather than leaving a reader to infer that a missing axis was an
 * oversight.
 *
 * CANVAS, NOT SVG
 * ===============
 * LaunchHistory.tsx draws seventy bars as inline SVG and argues against
 * adding a chart library for them. That argument holds here and the
 * conclusion flips: this is ~16,000 points, and 16,000 DOM nodes is a
 * sluggish page and a hostile accessibility tree. Canvas draws them in
 * one pass. Still no chart library.
 *
 * LOG SCALES, BECAUSE THE DATA SPANS FOUR ORDERS OF MAGNITUDE
 * ==========================================================
 * Measured: mass 0.25 kg to 23,050 kg, span 0.05 m to 1,000 m. On
 * linear axes every cubesat lands in one pixel at the origin and the
 * chart becomes a picture of the ISS. Log axes are not a flourish here,
 * they are the only way the bulk of the data is visible at all.
 *
 * MEDIANS, NOT MEANS, FOR THE DIVIDING LINES
 * ==========================================
 * Same reason. A mean mass over a distribution this skewed sits above
 * almost every object in it, so three of the four quadrants would be
 * empty and the fourth would hold everything. The medians split the
 * population roughly in four, which is what makes the quadrants a
 * reading of the data rather than a decoration over it.
 *
 * ESTIMATES ARE DRAWN DIFFERENTLY, DELIBERATELY
 * =============================================
 * GCAT flags a figure it estimated with '?', documented as good to
 * about 20 percent — 12.0% of the payload masses loaded. Drawing those
 * identically to measured values would assert a precision nobody
 * claimed, so they are hollow rings and the legend says what that
 * means.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { QuadrantPayload, QuadrantPoint } from "@/app/api/quadrant/route";

const W = 1000;
const H = 560;
const PAD = { top: 16, right: 16, bottom: 44, left: 62 };

type Hover = { p: QuadrantPoint; x: number; y: number } | null;

function log10(n: number): number {
  return Math.log(n) / Math.LN10;
}

/** Decade ticks spanning the data, e.g. 0.1, 1, 10, 100, 1000. */
function decades(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(log10(lo)); e <= Math.ceil(log10(hi)); e++) {
    out.push(10 ** e);
  }
  return out;
}

function fmt(n: number): string {
  if (n >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  if (n >= 10) return n.toFixed(0);
  if (n >= 1) return n.toFixed(1);
  return n.toFixed(2);
}

export default function Quadrant() {
  const [data, setData] = useState<QuadrantPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState("PAYLOAD");
  const [era, setEra] = useState("");
  const [hover, setHover] = useState<Hover>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);

  /** The point cloud, drawn once per dataset and kept as a bitmap.
   *
   *  Without this, every mousemove repainted ~16,000 arcs to move one
   *  highlight ring, which is a visibly laggy cursor on a mid-range
   *  laptop. The cloud does not change while hovering, so it is drawn
   *  to an offscreen canvas and blitted; only the ring is per-frame. */
  const cloud = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const q = new URLSearchParams({ kind });
    if (era) q.set("from", era);
    setData(null);
    setError(null);
    fetch(`/api/quadrant?${q}`)
      .then((r) => r.json())
      .then((d: QuadrantPayload) => {
        if (d.error) setError(d.error);
        else setData(d);
      })
      .catch((e) => setError(String(e)));
  }, [kind, era]);

  /** Pixel positions, computed once per dataset and reused by both the
   *  renderer and the hover lookup, so the two cannot disagree about
   *  where a point is. */
  const placed = useMemo(() => {
    if (!data || data.points.length === 0) return null;
    // Extent by loop, not Math.min(...arr). Spreading an array into a
    // call passes one argument per element, and the engine's argument
    // limit is in the tens of thousands - 16,043 points survives today
    // and a RangeError is waiting at whatever number this catalogue
    // reaches next. The loop has no such ceiling and reads the same.
    let xLo = Infinity;
    let xHi = -Infinity;
    let yLo = Infinity;
    let yHi = -Infinity;
    for (const p of data.points) {
      if (p.spanM < xLo) xLo = p.spanM;
      if (p.spanM > xHi) xHi = p.spanM;
      if (p.massKg < yLo) yLo = p.massKg;
      if (p.massKg > yHi) yHi = p.massKg;
    }
    const x0 = log10(xLo);
    const x1 = log10(xHi);
    const y0 = log10(yLo);
    const y1 = log10(yHi);
    const toX = (v: number) =>
      PAD.left + ((log10(v) - x0) / (x1 - x0 || 1)) * (W - PAD.left - PAD.right);
    const toY = (v: number) =>
      H - PAD.bottom - ((log10(v) - y0) / (y1 - y0 || 1)) * (H - PAD.top - PAD.bottom);
    return {
      toX,
      toY,
      xLo,
      xHi,
      yLo,
      yHi,
      xy: data.points.map((p) => ({ p, x: toX(p.spanM), y: toY(p.massKg) })),
    };
  }, [data]);

  // A new dataset means the cached cloud describes the wrong points.
  useEffect(() => {
    cloud.current = null;
  }, [placed]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !data || !placed) return;
    const css = getComputedStyle(document.documentElement);
    const fg = css.getPropertyValue("--fg").trim() || "#e2e8f0";
    const muted = css.getPropertyValue("--muted").trim() || "#94a3b8";
    const line = css.getPropertyValue("--line").trim() || "rgba(148,163,184,.2)";

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = W * dpr;
    el.height = H * dpr;
    const g = el.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    // ── decade grid ───────────────────────────────────────────────────
    g.strokeStyle = line;
    g.fillStyle = muted;
    g.lineWidth = 1;
    g.font = "11px system-ui, sans-serif";
    for (const t of decades(placed.xLo, placed.xHi)) {
      const x = placed.toX(t);
      if (x < PAD.left - 1 || x > W - PAD.right + 1) continue;
      g.beginPath();
      g.moveTo(x, PAD.top);
      g.lineTo(x, H - PAD.bottom);
      g.stroke();
      g.textAlign = "center";
      g.fillText(`${fmt(t)} m`, x, H - PAD.bottom + 16);
    }
    for (const t of decades(placed.yLo, placed.yHi)) {
      const y = placed.toY(t);
      if (y < PAD.top - 1 || y > H - PAD.bottom + 1) continue;
      g.beginPath();
      g.moveTo(PAD.left, y);
      g.lineTo(W - PAD.right, y);
      g.stroke();
      g.textAlign = "right";
      g.fillText(`${fmt(t)} kg`, PAD.left - 8, y + 4);
    }

    // ── the quadrant dividers ─────────────────────────────────────────
    const mx = placed.toX(data.median.spanM);
    const my = placed.toY(data.median.massKg);
    g.save();
    g.strokeStyle = "rgba(56, 189, 248, 0.55)";
    g.setLineDash([5, 4]);
    g.beginPath();
    g.moveTo(mx, PAD.top);
    g.lineTo(mx, H - PAD.bottom);
    g.moveTo(PAD.left, my);
    g.lineTo(W - PAD.right, my);
    g.stroke();
    g.restore();

    // ── points: measured filled, estimated hollow ─────────────────────
    if (!cloud.current || cloud.current.width !== el.width) {
      const off = document.createElement("canvas");
      off.width = el.width;
      off.height = el.height;
      const og = off.getContext("2d");
      if (og) {
        og.setTransform(dpr, 0, 0, dpr, 0, 0);
        for (const { p, x, y } of placed.xy) {
          if (p.massEst || p.spanEst) {
            og.strokeStyle = "rgba(251, 191, 36, 0.55)";
            og.lineWidth = 1;
            og.beginPath();
            og.arc(x, y, 2.2, 0, Math.PI * 2);
            og.stroke();
          } else {
            og.fillStyle = "rgba(56, 189, 248, 0.55)";
            og.beginPath();
            og.arc(x, y, 1.7, 0, Math.PI * 2);
            og.fill();
          }
        }
      }
      cloud.current = off;
    }
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(cloud.current, 0, 0);
    g.restore();

    // ── quadrant labels, with their counts ────────────────────────────
    g.fillStyle = fg;
    g.font = "600 12px system-ui, sans-serif";
    const q = data.counts.quadrants;
    const label = (
      text: string,
      n: number,
      x: number,
      y: number,
      align: CanvasTextAlign,
    ) => {
      g.textAlign = align;
      g.globalAlpha = 0.75;
      g.fillText(`${text}  ${n.toLocaleString()}`, x, y);
      g.globalAlpha = 1;
    };
    label("heavy · large", q["heavy-large"] ?? 0, W - PAD.right - 6, PAD.top + 14, "right");
    label("heavy · small", q["heavy-small"] ?? 0, PAD.left + 6, PAD.top + 14, "left");
    label("light · large", q["light-large"] ?? 0, W - PAD.right - 6, H - PAD.bottom - 6, "right");
    label("light · small", q["light-small"] ?? 0, PAD.left + 6, H - PAD.bottom - 6, "left");

    // ── hovered point, drawn last so it sits above the cloud ──────────
    if (hover) {
      g.strokeStyle = fg;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(hover.x, hover.y, 5, 0, Math.PI * 2);
      g.stroke();
    }
  }, [data, placed, hover]);

  function onMove(ev: React.MouseEvent<HTMLCanvasElement>) {
    if (!placed) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * W;
    const py = ((ev.clientY - rect.top) / rect.height) * H;
    let best: Hover = null;
    let bestD = 81; // 9px, squared
    for (const c of placed.xy) {
      const d = (c.x - px) ** 2 + (c.y - py) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    setHover(best);
  }

  if (error) {
    return (
      <p className="caveat">
        <strong>This chart is incomplete:</strong> {error}
      </p>
    );
  }
  if (!data) return <p className="caveat">Loading {kind.toLowerCase()}…</p>;

  const c = data.counts;
  return (
    <div className="quadrant">
      <div className="q-controls">
        <label>
          Objects{" "}
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="PAYLOAD">Payloads only</option>
            <option value="all">All object types</option>
          </select>
        </label>
        <label>
          Launched{" "}
          <select value={era} onChange={(e) => setEra(e.target.value)}>
            <option value="">Any year</option>
            <option value="2020">2020 onwards</option>
            <option value="2010">2010 onwards</option>
            <option value="2000">2000 onwards</option>
          </select>
        </label>
        <span className="q-count">
          {c.total.toLocaleString()} points · medians{" "}
          {fmt(data.median.massKg)} kg × {fmt(data.median.spanM)} m
        </span>
      </div>

      <div className="q-plot">
        <canvas
          ref={canvas}
          style={{ width: "100%", height: "auto", aspectRatio: `${W} / ${H}` }}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
          role="img"
          aria-label={
            `Scatter plot of launch mass against span for ` +
            `${c.total.toLocaleString()} objects. Median mass ` +
            `${fmt(data.median.massKg)} kilograms, median span ` +
            `${fmt(data.median.spanM)} metres.`
          }
        />
        {hover && (
          <div
            className="q-tip"
            style={{
              left: `${(hover.x / W) * 100}%`,
              top: `${(hover.y / H) * 100}%`,
            }}
          >
            <strong>{hover.p.name}</strong>
            <span>{hover.p.builder ?? "builder unrecorded"}</span>
            <span>
              {fmt(hover.p.massKg)} kg{hover.p.massEst ? " (estimate ±20%)" : ""}
            </span>
            <span>
              {fmt(hover.p.spanM)} m span
              {hover.p.spanEst ? " (estimate ±20%)" : ""}
            </span>
            <span>
              {hover.p.year ?? "year unrecorded"} · NORAD {hover.p.norad}
              {hover.p.kind && hover.p.kind !== "PAYLOAD"
                ? ` · ${hover.p.kind.toLowerCase()}`
                : ""}
            </span>
          </div>
        )}
      </div>

      <div className="legend">
        <span className="key q-measured" /> measured
        <span className="key q-estimated" /> estimated, ±20% (
        {c.massEstimated.toLocaleString()} by mass,{" "}
        {c.spanEstimated.toLocaleString()} by span)
      </div>

      <p className="caveat">
        <strong>How much these two axes really say.</strong> Log mass
        against log span correlates at{" "}
        <strong>r = {data.shape.correlation.toFixed(2)}</strong> — heavy
        things are big, close to linearly — so the four quadrants are not
        four independent groups: {(
          (data.counts.quadrants["light-large"] ?? 0) +
          (data.counts.quadrants["heavy-small"] ?? 0)
        ).toLocaleString()}{" "}
        of {c.total.toLocaleString()} objects sit off the diagonal. The
        informative signal here is distance from the trend, not which box
        a point lands in.
        {data.shape.modalSpan && data.shape.modalSpan.count > 1 && (
          <>
            {" "}
            And GCAT assigns one estimated span per spacecraft{" "}
            <em>design</em>, so{" "}
            <strong>
              {data.shape.modalSpan.count.toLocaleString()} objects share a
              span of exactly {data.shape.modalSpan.value} m
            </strong>
            : a large constellation is one vertical line, not a cloud.{" "}
            {c.spanEstimated.toLocaleString()} of {c.total.toLocaleString()}{" "}
            spans are estimates, against{" "}
            {c.massEstimated.toLocaleString()} of the masses — the
            horizontal axis is far softer than the vertical one.
          </>
        )}
      </p>

      <p className="caveat">
        <strong>What this chart does not show.</strong> Power was asked for
        and is absent: {c.withPower.toLocaleString()} of{" "}
        {c.total.toLocaleString()} objects carry a figure, because the only
        source found for it is the UCS Satellite Database, which is paused
        and stops at 2023-05-01. <strong>Cost per object has no source at
        all</strong> — <code>cost_claims</code> holds company-level money,
        not per-spacecraft prices — so it is not a missing axis awaiting
        data, it is a question this platform currently cannot answer.
        Capability is <code>purpose</code>, which is free text and not yet
        reduced to anything plottable.
        {data.truncated && (
          <>
            {" "}
            <strong>Paging hit its ceiling</strong>, so points are missing
            from this view.
          </>
        )}
      </p>

      <p className="caveat">
        Scope: {data.scope}. Specifications as of{" "}
        {data.vintage.newest ?? "unknown"}
        {data.vintage.oldest && data.vintage.oldest !== data.vintage.newest
          ? `, oldest contributing vintage ${data.vintage.oldest}`
          : ""}
        . Span is the largest dimension across all appendages, not radar
        cross-section. {data.attribution}
      </p>
    </div>
  );
}

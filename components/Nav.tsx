import Link from "next/link";

/**
 * Added 2026-09-13. The app had no navigation because until the readiness
 * views existed there was nowhere to go — one page, one component, one
 * route. That is the imbalance the 09-12 direction change was called to
 * fix, and this file is the smallest possible admission of it.
 */
const LINKS = [
  // Overview first, added 2026-12-21. It is the only surface that spans
  // domains, so it is the one a reader should land on before choosing
  // which of the others answers their question.
  { key: "overview", href: "/overview", label: "Overview" },
  { key: "globe", href: "/", label: "Globe" },
  { key: "readiness", href: "/readiness", label: "Readiness" },
  { key: "organizations", href: "/organizations", label: "Organisations" },
  { key: "research", href: "/research", label: "R&D" },
  { key: "launches", href: "/launches", label: "Launches" },
  // Added 2026-12-22, once GCAT supplied a mass and a span for
  // 100% of payloads. Before that this page would have plotted
  // rcs_size, which is 0.0% covered for the 2020s.
  { key: "quadrant", href: "/quadrant", label: "Mass & size" },
];

export default function Nav({ current }: { current: string }) {
  return (
    <nav className="nav">
      {LINKS.map((l) => (
        <Link
          key={l.key}
          href={l.href}
          className={l.key === current ? "active" : undefined}
          aria-current={l.key === current ? "page" : undefined}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

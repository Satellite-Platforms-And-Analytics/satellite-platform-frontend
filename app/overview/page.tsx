import { Suspense } from "react";
import Overview from "@/components/Overview";
import Nav from "@/components/Nav";

export const metadata = {
  title: "Overview — Satellite Platform",
  description:
    "Industry, technology and assets in one view, with a selection that " +
    "travels to every other surface.",
};

export default function OverviewPage() {
  return (
    <main className="wide">
      <Nav current="overview" />
      <header>
        <h1>Overview</h1>
        <p>
          Three domains at a glance — who the players are and what their
          accounts say, what capabilities exist and how mature, and what is
          actually in orbit. Click any ranking to carry that selection into
          the surface behind it.
        </p>
      </header>

      {/*
        useSearchParams needs a Suspense boundary or Next opts the whole
        route into client-side rendering at build time and says so loudly.
        The fallback is deliberately plain: this resolves in one tick.
      */}
      <Suspense fallback={<p className="muted">Reading the selection…</p>}>
        <Overview />
      </Suspense>

      <footer>
        <p>
          one request to /api/overview · each domain fetched independently,
          so a missing view costs one panel and not the page
        </p>
      </footer>
    </main>
  );
}

import Nav from "@/components/Nav";
import Quadrant from "@/components/Quadrant";

export const metadata = {
  title: "Mass and size — Satellite Platform",
  description:
    "Launch mass against span for every catalogued object with both " +
    "measured, tagged with the organisation that built it.",
};

export default function QuadrantPage() {
  return (
    <main className="wide">
      <Nav current="quadrant" />
      <header>
        <h1>Mass and size</h1>
        <p>
          Every object this catalogue holds both a mass and a span for,
          split at the median of each. Hover a point for the spacecraft
          and who built it.
        </p>
      </header>

      <Quadrant />

      <footer>
        <p>
          Physical data: <a href="https://planet4589.org/space/gcat/">GCAT
          — Jonathan McDowell</a> · CC-BY, so the credit is a licence term
          and not a courtesy · monthly, one request per day · span is the
          largest dimension across all appendages, which is a measurement,
          unlike <code>rcs_size</code>, which is a radar detection bucket
          and 0.0% covered for the 2020s
        </p>
      </footer>
    </main>
  );
}

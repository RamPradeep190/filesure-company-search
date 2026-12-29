import { About } from "./About.tsx";
import { useRef, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ArrowRight, Files, Building2 } from "lucide-react";
import type { CompanyRecord as Company } from "./types/index.ts";

const links = ["Search", "Name History", "About Us", "Compare"];
const ids = ["search", "history", "about", "compare"];
function jump(i: number) {
  const targetId = ids[i];
  if (!targetId) return;
  const el = document.getElementById(targetId);
  if (!el) return;
  el.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
  el.focus({ preventScroll: true });
}
export function Navigation() {
  const [current, set] = useState(0);
  useEffect(() => {
    function scroll() {
      const y = innerHeight * 0.52;
      set(
        ids.reduce(
          (active, id, i) =>
            (document.getElementById(id)?.getBoundingClientRect().top ??
              Infinity) < y
              ? i
              : active,
          0,
        ),
      );
    }
    scroll();
    window.addEventListener("scroll", scroll, { passive: true });
    return () => window.removeEventListener("scroll", scroll);
  }, []);
  return (
    <nav aria-label="Explore FileSure">
      {links.map((label, i) => (
        <button
          key={label}
          aria-current={current === i ? "location" : undefined}
          onClick={() => jump(i)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
export function ScrollHint() {
  return (
    <button className="hint" onClick={() => jump(1)}>
      <ArrowDown /> Explore FileSure
    </button>
  );
}
function Stage({ city = false }: { city?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [ready, set] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let live = true;
    let dispose: (() => void) | undefined;
    const observer = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        observer.disconnect();
        import("./drop.ts")
          .then(({ mount }) => {
            if (live) {
              dispose = mount(el, city);
              set(true);
            }
          })
          .catch(() => set(false));
      },
      { rootMargin: "250px" },
    );
    observer.observe(el);
    return () => {
      live = false;
      observer.disconnect();
      dispose?.();
    };
  }, [city]);
  const Icon = city ? Building2 : Files;
  return (
    <div ref={root} className="stage">
      {!ready && <Icon size={110} aria-hidden />}
    </div>
  );
}
export function Explore({
  old,
  pair,
  search,
  compare,
}: {
  old: Company;
  pair: readonly Company[];
  search: (q: string) => void;
  compare: () => void;
}) {
  return (
    <div className="tour">
      <section id="history" tabIndex={-1}>
        <div className="spread">
          <div className="story">
            <small>01 &nbsp; / &nbsp; Name history</small>
            <h2>
              Old name.
              <br />
              <em>Same company.</em>
            </h2>
            <p>
              Have an older invoice? Search the name on it to find the company’s
              current registered name.
            </p>
            <div className="lineage">
              <span>{old.oldName}</span>
              <ArrowDown />
              <strong>{old.name}</strong>
            </div>
            <button
              onClick={() => {
                if (old.oldName !== null) search(old.oldName);
              }}
            >
              Try this search <ArrowRight />
            </button>
          </div>
          <Stage />
        </div>
      </section>
      <About />
      <section id="compare" tabIndex={-1}>
        <div className="spread">
          <div className="story">
            <small>03 &nbsp; / &nbsp; Company comparison</small>
            <h2>
              Same name.
              <br />
              <em>Different records.</em>
            </h2>
            <p>
              These two companies share a legal name. Compare their CINs,
              registration dates and paid-up capital side by side.
            </p>
            <div className="twins">
              <strong>{pair[0]?.name}</strong>
              <div>
                {pair.map((c) => (
                  <span key={c.companyNumber}>{c.state}</span>
                ))}
              </div>
            </div>
            <button onClick={compare}>
              Compare these companies <ArrowRight />
            </button>
          </div>
          <Stage city />
        </div>
      </section>
      <footer>
        <span>FileSure · Fictional company dataset</span>
        <button onClick={() => jump(0)}>
          Back to search <ArrowUp />
        </button>
      </footer>
    </div>
  );
}

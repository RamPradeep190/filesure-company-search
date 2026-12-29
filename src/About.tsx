import { useEffect, useRef, useState } from "react";
import { Search, ListFilter, Columns2, Plus, Minus } from "lucide-react";
import "./about.css";

const features = [
  {
    title: "Efficient search",
    Icon: Search,
    description: "Find a company by its current name, former name or CIN.",
    detail:
      "Only know part of the name? Start typing what you remember. FileSure also checks for close spelling matches.",
  },
  {
    title: "Smart filters",
    Icon: ListFilter,
    description: "Narrow your results by state and company status.",
    detail:
      "Choose a state and select Active to browse registered companies with that status, even without a search term.",
  },
  {
    title: "Side-by-side comparison",
    Icon: Columns2,
    description: "See what sets two similar companies apart.",
    detail:
      "Select two records to highlight differences in CIN, state, status, incorporation date and paid-up capital.",
  },
];
function FeatureCard({ feature }: { feature: (typeof features)[number] }) {
  const [open, flip] = useState(false);
  const { Icon, title, description, detail } = feature;
  return (
    <div className="cardSpace">
      <button
        type="button"
        aria-label={title}
        aria-description={open ? detail : description}
        aria-expanded={open}
        className="roleCard"
        onClick={() => flip(!open)}
        onPointerMove={(e) => {
          if (e.pointerType === "touch") return;
          const el = e.currentTarget,
            b = el.getBoundingClientRect();
          el.style.setProperty(
            "--rx",
            (0.5 - (e.clientY - b.top) / b.height) * 15 + "deg",
          );
          el.style.setProperty(
            "--ry",
            ((e.clientX - b.left) / b.width - 0.5) * 19 + "deg",
          );
        }}
        onPointerLeave={(e) => {
          e.currentTarget.style.removeProperty("--rx");
          e.currentTarget.style.removeProperty("--ry");
        }}
      >
        <span className="turn">
          <span className="face" aria-hidden={open}>
            <span className="token">
              <Icon />
            </span>
            <strong>{title}</strong>
            <span>{description}</span>
            <Plus className="switch" />
          </span>
          <span className="face reverse" aria-hidden={!open}>
            <strong>{title}</strong>
            <span>{detail}</span>
            <Minus className="switch" />
          </span>
        </span>
      </button>
    </div>
  );
}
export function About() {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          node.classList.add("landed");
          observer.disconnect();
        }
      },
      { threshold: 0.12 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <section id="about" tabIndex={-1} aria-labelledby="about-heading">
      <div className="aboutInner">
        <small>02 &nbsp; / &nbsp; About Us</small>
        <h2 id="about-heading">
          What <em>FileSure does.</em>
        </h2>
        <p>
          Search Indian company records, narrow the list and check which company
          matches your paperwork.
        </p>
        <div className="deck" ref={el}>
          {features.map((feature) => (
            <FeatureCard feature={feature} key={feature.title} />
          ))}
        </div>
        <p className="demoNote">
          This demo uses 600 fictional company records.
        </p>
      </div>
    </section>
  );
}

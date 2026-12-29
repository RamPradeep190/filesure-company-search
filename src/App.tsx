import { Navigation, ScrollHint, Explore } from "./Explore.tsx";
import { useState, useEffect, useRef, useMemo } from "react";
import {
  CircleHelp,
  Search,
  MapPin,
  ChevronDown,
  X,
  Copy,
  Check,
  Building2,
  ArrowUpRight,
  ArrowLeft,
  Activity,
  SearchX,
  ArrowRight,
} from "lucide-react";
import {
  searchCompanies,
  EMPTY_FILTERS,
  COMPANY_STATES,
  COMPANY_STATUSES,
  DEFAULT_SEARCH_CONFIG,
  type CompanyRecord as Company,
  type SearchFilters,
} from "./lib/search/index.ts";
import Scout from "./Scout.tsx";

function Cin({ id }: { readonly id: string }) {
  const [msg, set] = useState("");
  return (
    <button
      type="button"
      className="cin"
      aria-label={"Copy CIN " + id}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id);
          set("Copied");
        } catch {
          set("Select CIN to copy");
        }
        setTimeout(() => set(""), 2000);
      }}
    >
      <code>{id}</code>
      {msg === "Copied" ? <Check /> : <Copy />}
      <small role="status">{msg}</small>
    </button>
  );
}
function Badge({ c }: { readonly c: Company }) {
  return (
    <span className="badge" data-status={c.status}>
      {c.status}
    </span>
  );
}
function facts(c: Company) {
  return {
    State: c.state,
    Incorporated: new Date(c.incorporated).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
    "Paid-up capital": "₹" + c.paidUpCapitalInr.toLocaleString("en-IN"),
  };
}
function highlight(name: string, q: string) {
  const trimmed = q.trim();
  const i = name.toLowerCase().indexOf(trimmed.toLowerCase());
  return i < 0 || !trimmed ? (
    name
  ) : (
    <>
      {name.slice(0, i)}
      <mark>{name.slice(i, i + trimmed.length)}</mark>
      {name.slice(i + trimmed.length)}
    </>
  );
}
function Profile({
  c,
  other,
}: {
  readonly c: Company;
  readonly other: Company | undefined;
}) {
  const info = (a: Company) => ({
    "Company status": a.status,
    ...facts(a),
    "Entity type": a.entityType,
    "Previous name": a.oldName ?? "None listed",
  });
  return (
    <section>
      <Building2 size={30} />
      <h2>{c.name}</h2>
      <Badge c={c} />
      <h3>Registration information</h3>
      <div>CIN</div>
      <div className={other ? "diff" : ""}>
        <Cin id={c.companyNumber} />
      </div>
      <dl>
        {Object.entries(info(c)).map(([k, v]) => (
          <div
            key={k}
            className={
              other && info(other)[k as keyof ReturnType<typeof info>] !== v
                ? "diff"
                : ""
            }
          >
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
export function App() {
  const [data, load] = useState<readonly Company[]>([]),
    [error, fail] = useState(false);
  useEffect(() => {
    import("./data/index.ts")
      .then((m) => {
        if (!m.companies.length) throw Error("Empty dataset");
        load(m.companies);
      })
      .catch(() => fail(true));
  }, []);
  const [q, query] = useState(""),
    [f, filter] = useState<SearchFilters>(EMPTY_FILTERS),
    [limit, more] = useState(12),
    [selected, pick] = useState<Company[]>([]),
    [panel, show] = useState<"help" | readonly Company[] | null>(null);
  const input = useRef<HTMLInputElement>(null),
    modal = useRef<HTMLDialogElement>(null);
  const r = useMemo(() => searchCompanies(data, q, f), [data, q, f]),
    g = r.guidance,
    n = r.results.length,
    home = r.state === "idle",
    filtered = !!(f.state || f.status);
  function change(value: string, filters: SearchFilters = f) {
    query(value);
    filter(filters);
    more(12);
    window.scrollTo(0, 0);
  }
  function example(value: string, filters: SearchFilters = EMPTY_FILTERS) {
    modal.current?.close();
    change(value, filters);
    input.current?.focus();
  }
  useEffect(() => {
    if (panel) modal.current?.showModal();
  }, [panel]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (modal.current?.open) return;
      const target = e.target as HTMLElement | null;
      const isField =
        target?.tagName === "INPUT" ||
        target?.tagName === "SELECT" ||
        target?.tagName === "TEXTAREA";
      if (
        (e.key === "/" && !isField) ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")
      ) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
      if (e.key === "Escape" && document.activeElement === input.current)
        change("");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [f]);
  const first = data[0],
    second = data[1],
    sixth = data[5],
    old = data.find((c) => c.oldName !== null);
  const examples: readonly (readonly [string, string])[] =
    first && second && old && old.oldName !== null
      ? [
          ["Current name", first.name],
          ["Previous name", old.oldName],
          ["Company number (CIN)", second.companyNumber],
          ["Partial name", second.name.split(" ")[0] ?? second.name],
          ["Misspelling", first.name.slice(0, 4) + first.name.slice(5)],
          ["Filters", second.state + " · " + second.status],
        ]
      : [];
  const featured = [second, sixth, first].filter(
    (item): item is Company => item !== undefined,
  );
  const pair = useMemo(
    () =>
      data
        .filter((c) => c.name === data[0]?.name)
        .filter(
          (c, i, list) => list.findIndex((k) => k.state === c.state) === i,
        )
        .slice(0, 2),
    [data],
  );
  const top = r.results[0]?.match;
  const isSelected = (c: Company) =>
    selected.some((item) => item.companyNumber === c.companyNumber);
  return (
    <>
      <header>
        <button
          type="button"
          className="logo"
          onClick={() => {
            pick([]);
            example("");
          }}
        >
          <svg width="35" height="38" viewBox="0 0 36 38" fill="none">
            <path d="M2 9Q2 3 8 3H34L28 11H11V32L2 37Z" fill="#2563eb" />
            <path d="M14 15H28L22 23H14Z" fill="#60a5fa" />
          </svg>
          FileSure
        </button>
        {home && old && pair.length === 2 && <Navigation />}
        <button type="button" className="help" onClick={() => show("help")}>
          <CircleHelp />
          Search help
        </button>
      </header>
      <main id="search" tabIndex={-1} className={home ? "home" : "compact"}>
        <Scout
          mood={
            home
              ? "idle"
              : r.meta.hasApproximateCinMatches
                ? "verify"
                : !n
                  ? "empty"
                  : top?.field === "old_name"
                    ? "old"
                    : "found"
          }
        />
        <div className="intro">
          <h1>
            Find the right <span>company</span>
          </h1>
          <p>Search by company name, previous name or CIN</p>
        </div>
        <div className="bar" role="search">
          <Search size={24} />
          <input
            aria-label="Search companies"
            ref={input}
            value={q}
            placeholder="Enter company name or CIN"
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter")
                document.querySelector<HTMLButtonElement>(".name")?.focus();
            }}
          />
          {q ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => example("", f)}
            >
              <X />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </div>
        <div className="filters">
          {(["state", "status"] as const).map((k) => (
            <label key={k} className={f[k] ? "chosen" : ""}>
              {k === "state" ? <MapPin /> : <Activity />}
              <span>
                {f[k] ?? "All " + (k === "state" ? "states" : "statuses")}
              </span>
              <ChevronDown />
              <select
                aria-label={k}
                value={f[k] ?? ""}
                onChange={(e) =>
                  change(q, { ...f, [k]: e.target.value || null })
                }
              >
                <option value="">
                  All {k === "state" ? "states" : "statuses"}
                </option>
                {(k === "state" ? COMPANY_STATES : COMPANY_STATUSES).map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </label>
          ))}
          {filtered && (
            <button type="button" onClick={() => change(q, EMPTY_FILTERS)}>
              Clear filters
            </button>
          )}
        </div>
        {error ? (
          <article role="alert">
            Company data unavailable.{" "}
            <button type="button" onClick={() => location.reload()}>
              Retry
            </button>
          </article>
        ) : !data.length ? (
          <p>Opening company records…</p>
        ) : home ? (
          <div className="examples">
            Try searching
            {featured.map((c) => {
              const term = c.name.split(" ").slice(0, 2).join(" ");
              return (
                <button
                  type="button"
                  key={term}
                  onClick={() => example(term)}
                >
                  {term}
                  <ArrowUpRight />
                </button>
              );
            })}
          </div>
        ) : (
          <>
            <div role="status" className="count">
              {n} {n === 1 ? "company" : "companies"}
              {filtered ? " with these filters" : " found"}
            </div>
            {g && (
              <article className="empty">
                <SearchX />
                <h2>{g.title}</h2>
                <p>{g.message}</p>
                {g.suggestions.map((s) => (
                  <p key={s}>{s}</p>
                ))}
                {g.canTrimQuery ? (
                  <button
                    type="button"
                    onClick={() =>
                      example(
                        q.slice(0, DEFAULT_SEARCH_CONFIG.maxQueryLength),
                        f,
                      )
                    }
                  >
                    Trim search
                  </button>
                ) : (
                  <>
                    {g.canClearFilters && (
                      <button
                        type="button"
                        onClick={() => example(q, EMPTY_FILTERS)}
                      >
                        Clear filters
                      </button>
                    )}
                    <button type="button" onClick={() => example("")}>
                      Start over
                    </button>
                  </>
                )}
              </article>
            )}
            {r.results.slice(0, limit).map(({ company: c, match: m }) => (
              <article key={c.companyNumber}>
                <div className="row">
                  <button
                    type="button"
                    className="name"
                    onClick={() => show([c])}
                  >
                    {highlight(c.name, q)}
                    <ArrowRight />
                  </button>
                  <Badge c={c} />
                </div>
                {c.oldName !== null && <p>Formerly {highlight(c.oldName, q)}</p>}
                <Cin id={c.companyNumber} />
                <dl>
                  {Object.entries(facts(c)).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                {m.verificationWarning && (
                  <p className="warning">{m.verificationWarning}</p>
                )}
                <div className="row bottom">
                  <span>{m.label}</span>
                  <label>
                    <input
                      type="checkbox"
                      checked={isSelected(c)}
                      disabled={selected.length === 2 && !isSelected(c)}
                      onChange={(e) =>
                        pick(
                          e.target.checked
                            ? [...selected, c]
                            : selected.filter(
                                (a) => a.companyNumber !== c.companyNumber,
                              ),
                        )
                      }
                    />{" "}
                    Compare
                  </label>
                </div>
              </article>
            ))}
            {n > limit && (
              <button
                type="button"
                className="help mx-auto"
                onClick={() => more(limit + 12)}
              >
                Show more ({n - limit} remaining)
              </button>
            )}
          </>
        )}
        {home && old && pair.length === 2 && <ScrollHint />}
      </main>
      {home && old && pair.length === 2 && (
        <Explore
          old={old}
          pair={pair}
          search={example}
          compare={() => show(pair)}
        />
      )}
      {selected.length > 0 && (
        <aside>
          <button
            type="button"
            disabled={selected.length !== 2}
            onClick={() => show(selected)}
          >
            Compare ({selected.length}/2)
          </button>
          <button
            type="button"
            aria-label="Clear comparison"
            onClick={() => pick([])}
          >
            <X />
          </button>
        </aside>
      )}
      <dialog
        ref={modal}
        aria-label={
          panel === "help"
            ? "Search help"
            : panel?.length === 2
              ? "Compare companies"
              : "Company details"
        }
        className={
          panel === "help"
            ? "guide"
            : panel?.length === 2
              ? "compare"
              : "detail"
        }
        onClose={() => show(null)}
        onClick={(e) => {
          if (e.target === modal.current) modal.current.close();
        }}
      >
        <div>
          <div className="row">
            <button type="button" onClick={() => modal.current?.close()}>
              <ArrowLeft />
              {home ? "Back to search" : "Back to results"}
            </button>
            <button
              type="button"
              aria-label="Close"
              onClick={() => modal.current?.close()}
            >
              <X />
            </button>
          </div>
          {panel === "help" ? (
            <>
              <h2>Search help</h2>
              <p>
                Choose an example to try it on the fictional company dataset.
                Filters also work without a query.
              </p>
              {examples.map(([title, value], i) => (
                <button
                  type="button"
                  key={title}
                  onClick={() =>
                    i === 5 && second
                      ? example("", {
                          state: second.state,
                          status: second.status,
                        })
                      : example(value)
                  }
                >
                  {title}
                  <strong>{value}</strong>
                </button>
              ))}
            </>
          ) : (
            <>
              {panel?.length === 2 && <p>Blue highlights show differences.</p>}
              <div className="profiles">
                {panel?.map((c, i) => (
                  <Profile key={c.companyNumber} c={c} other={panel[1 - i]} />
                ))}
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

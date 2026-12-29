# FileSure — Indian Company Search

A fast, accurate, disambiguation-focused search web application over a 600-company fictional Indian corporate dataset (`companies.csv`), built for **chartered accountants (CAs), lawyers, and business owners** who rarely have a company's exact registered name.

---

## Key Features

- **Multi-field search:** Find companies by **current legal name**, **previous name (`old_name`)**, or **21-character company number (CIN)**.
- **Controlled typo & OCR tolerance:**
  - Name queries handle missing, extra, substituted, and transposed characters using length-scaled Damerau-Levenshtein thresholds calibrated to avoid cross-matching close brand words.
  - Full-length CIN queries support spacing/hyphen/case differences, positional OCR lookalike folding (`O → 0`, `I`/`L → 1` in numeric positions), and edit distance `≤ 2` — always flagged clearly as approximate with a verification warning.
- **Partial, abbreviated & reordered queries:** Equates `Pvt Ltd` / `Pvt. Ltd.` ↔ `Private Limited`, `Ltd.` ↔ `Limited`, handles optional `India` / `(India)` modifiers, matches partial prefixes and CIN fragments (including middle state+year fragments such as `MH1991PTC`), and ignores token order.
- **Previous-name collision safety:** `30` of `90` populated `old_name` values collide with another company's exact current name (`5` in the same state). Current-name matches always outrank historical matches, and renamed hits clearly display `Formerly …` and `Matched previous name`.
- **State & Status filtering:** Filter across all `10` states and `4` statuses (`Active`, `Amalgamated`, `Strike Off`, `Under Liquidation`) with or without search text, with live counts and one-click filter reset.
- **Side-by-side comparison & disambiguation:** Select any two companies to compare CIN, status, state, incorporation date, paid-up capital, entity type, and previous name with differences highlighted. Every card also supports one-click CIN copy and a company details drawer.
- **Graceful recovery & input resilience:** Distinct states for empty/whitespace input, invalid/symbol-only input, overly generic suffixes (`Private Limited`, `India`), conflicting filters (distinguishing hidden matches from true misses), zero results with suggestions, and oversized inputs (`> 120` chars with a trim action).
- **Interactive UI:** Features the animated 3D WebGL Scout mascot (with static SVG fallback and `prefers-reduced-motion` support), scroll tour (`Name History`, `About Us` flipping cards, `Compare`), Search Help guide modal, keyboard shortcuts (`/` or `Ctrl+K` to focus, `Esc` to clear), and responsive layouts from `320px` to desktop.

---

## Technology Stack

| Layer | Choice |
| --- | --- |
| **Language** | TypeScript `5.8` (strict mode, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| **UI & Build** | React `19`, Vite `6`, Tailwind CSS `v4` |
| **Icons & Typography** | `lucide-react`, self-hosted `@fontsource-variable/inter` |
| **3D Graphics** | `three` (lazy-loaded WebGL chunks with static SVG fallback) |
| **Build-Time CSV Pipeline** | Node `>= 22.18` (24 LTS recommended) + `csv-parse/sync` |
| **Search Engine** | Custom pure, DOM-free TypeScript module (`src/lib/search/`) |
| **Testing** | Vitest `5` (unit, pipeline, 59-case benchmark, latency) + Playwright (browser E2E) |

---

## Architecture

```mermaid
flowchart LR
    CSV["companies.csv (600 rows)"] --> Pipeline["Build-time Validator & Normalizer\n(scripts/data-pipeline.ts + csv-parse)"]
    Pipeline --> Artifact["src/data/companies.generated.json\n(raw legal text + precomputed searchKeys)"]
    Artifact -->|"lazy import"| UI["React UI (App, Explore, About, Scout)"]
    UI --> Engine["Pure Search & Ranking Engine\n(src/lib/search/)"]
    Engine --> Result["SearchResponse Contract\n(7 tiers, provenance, counts, guidance)"]
    Result --> UI
    Bench["docs/phase-1/benchmark-queries.json\n(59 verified cases)"] -.->|"Vitest"| Engine
```

- Raw legal display values from `companies.csv` are never altered; precomputed normalized keys live separately inside `searchKeys`.
- `src/lib/search/` has zero React or DOM dependencies (enforced by `tsconfig.node.json`), so replacing the static 600-record dataset with a backend API/search index later requires changing only the adapter behind `searchCompanies`.
- Build scripts (`predev`, `prebuild`, `pretypecheck`, `pretest`) automatically run `npm run data:generate` before development, checks, tests, and production builds.

### Project Structure

```text
.
├── companies.csv                        # Original 600-row fictional Indian company dataset
├── index.html                           # Entry HTML (Scout SVG favicon)
├── vercel.json                          # Vercel static Vite deployment config
├── .nvmrc                               # Node 24 LTS pin
├── public/
│   └── scout.svg                        # Static mascot fallback & favicon
├── ai-chats/                            # Original exported AI conversations
│   └── filesure-antigravity-conversation.md
├── docs/phase-1/
│   ├── dataset-audit.md                 # Empirical structure, collisions & edit-distance audit
│   ├── schema-and-domain-rules.md       # Canonical schema, normalization & 7-tier ranking rules
│   └── benchmark-queries.json           # 59 verified benchmark test cases
├── scripts/
│   ├── audit_dataset.py                 # Independent stdlib Python dataset & benchmark auditor
│   ├── data-pipeline.ts                 # RFC 4180 csv-parse validator & normalizer
│   ├── generate-data.ts                 # Build-time JSON generator
│   └── verify-e2e.mjs                   # Playwright E2E, responsive & error-free check
└── src/
    ├── main.tsx                         # Entry point wrapped in ErrorBoundary
    ├── App.tsx                          # Search workspace, filters, results, compare/help dialogs
    ├── Explore.tsx                      # Scroll tour (Name History, Compare, navigation)
    ├── About.tsx                        # Interactive flipping feature cards
    ├── Scout.tsx                        # WebGL Scout wrapper with reduced-motion SVG fallback
    ├── scene.ts / drop.ts               # Lazy-loaded Three.js 3D scenes
    ├── index.css / about.css / tour.css # Styling & Inter Variable font tokens
    ├── components/ErrorBoundary.tsx     # Render crash safety net
    ├── data/                            # Generated dataset & typed export
    ├── types/                           # Canonical CompanyRecord & SearchEngine contracts
    ├── lib/search/                      # constants, normalize, distance, engine
    └── __tests__/                       # contract, normalization, pipeline, benchmark & edge tests
```

---

## Search Algorithm & Ranking

### Normalization (reused for both CSV ingestion and user queries)
1. Plain-text only: trims and collapses whitespace; strips punctuation/emojis into spaces during tokenization (no dynamic `RegExp` or HTML parsing).
2. CIN normalization: strips spaces, hyphens, slashes, and underscores; uppercases.
3. Legal-suffix equivalence: `pvt ltd`, `pvt. ltd.`, `pvt limited`, `private ltd` → `private limited`; standalone `ltd` → `limited`.
4. `India` / `(India)` modifiers are excluded from core tokens for high recall while preserved as precision tie-break signals.

### Controlled Typo Tolerance
- **CINs (`cin_fuzzy`, `19–23` chars non-exact):** Applies positional OCR folding (`O → 0`, `I`/`L → 1` strictly in numeric slots on 21-char inputs) and true Lowrance–Wagner Damerau-Levenshtein distance `≤ 2`. Across all `179,700` distinct CIN pairs in `companies.csv` (verified with zero Hamming pre-filter), the minimum Hamming distance is `6` and minimum OSA/true Damerau-Levenshtein distance is `5`. All approximate CIN hits display a verification warning.
- **Name tokens:** Multi-word queries use `AND` semantics (preventing unrelated OR-floods). Length-scaled thresholds: distance `0` for `1–3` chars (exact/prefix only), `1` for `4–5` chars, and `2` for `≥ 6` chars — blocking close-vocabulary cross-matches such as `Aarohan` ↔ `Manthan` (distance `3`).

### 7-Tier Ranking Hierarchy
1. `cin_exact` — Exact normalized CIN
2. `cin_partial` — Partial CIN prefix, trailing sequence, or middle fragment (`4–18` chars, including state+year like `MH1991PTC`)
3. `cin_fuzzy` — Controlled OCR/typo CIN (`19–23` chars non-exact, `dist ≤ 2`, flagged approximate)
4. `current_name` — Exact core-token match on current legal `name`
5. `old_name` — Exact core-token match on `oldName`
6. `current_approx` — Prefix or typo-tolerant match on current `name`
7. `old_approx` — Prefix or typo-tolerant match on `oldName`

Deterministic tie-breakers within each tier: `precisionScore` (desc) → status priority (`Active` → `Under Liquidation` → `Amalgamated` → `Strike Off`) → legal `name` (asc) → `state` (asc) → `companyNumber` (asc).

---

## Installation & Development

**Prerequisites:** Node `^22.18.0 || ^24.0.0 || >=26.0.0` (Node `24 LTS` recommended; see `.nvmrc`).

```bash
npm install
npm run dev
```

`npm run dev` automatically runs `npm run data:generate` to validate `companies.csv` and regenerate `src/data/companies.generated.json` before starting Vite at `http://localhost:5173/`.

---

## Testing & Verification

```bash
npm run typecheck      # Runs data:generate + strict TypeScript checks (app & node/tests)
npm test               # Runs data:generate + Vitest (contract, normalization, pipeline, 59 benchmarks, regressions)
npm run build          # Runs data:generate + typecheck + Vite production build (dist/)
npm run audit:phase1   # Independent Python audit of companies.csv & benchmark integrity
npm run verify:e2e     # Playwright browser checks (requires dev or preview server running)
```

---

## Deployment (Vercel)

Configured in [vercel.json](./vercel.json):
- **Framework Preset:** Vite
- **Root Directory:** `./`
- **Node.js Version:** `24.x` (matching `.nvmrc` and `package.json` `engines`)
- **Install Command:** `npm install`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`

Deploy directly from GitHub via Vercel (free Hobby plan) with no environment variables required.

---

## AI Conversation Exports

Original, unmodified AI conversation history used to build and audit this project is archived in [`ai-chats/`](./ai-chats/README.md):

- [FileSure — Original Antigravity Conversation Export](./ai-chats/filesure-antigravity-conversation.md) — verbatim export of conversation `936eaa12-8576-4bf9-90a3-2e8ae6b91b44` (`18` user prompts, `42` assistant responses/progress updates, `2026-12-28 10:29:04 IST` → `2026-12-29 23:12:15 IST`)

No conversation history has been generated, summarized, or rewritten.

---

## Known Limitations

- Dataset consists of `600` fictional companies (`companies.csv`); production MCA datasets include `LLPIN`, `&`, non-ASCII characters, and sequential CINs differing by 1 digit (where keeping `cin_fuzzy` verification warnings and tight distance limits is essential).
- Short 3-character typos (e.g., `"Fds"` for `"Foods"`) and single-token typos beyond edit distance `2` intentionally return zero results to protect precision.
- Automated Playwright checks were verified in Chromium/Chrome; Firefox and WebKit were not installed locally.
- The lazy-loaded Three.js `RoundedBoxGeometry` chunk exceeds Vite's default `500 kB` uncompressed warning (`136.89 kB` gzipped) and is loaded asynchronously only when WebGL2 is available and reduced motion is off.

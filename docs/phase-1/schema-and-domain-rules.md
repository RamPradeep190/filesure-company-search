# Phase 1 — Canonical Schema, Normalization & Domain Rules

This specification is the single source of truth for **Phase 2 (Data Models & Search Contract)**, **Phase 3 (Data Pipeline)**, **Phase 4 (Search Engine)**, and **Phase 5 (UI Disambiguation)**.

## 1. Canonical Company Record

Display fields preserve the **exact legal text** from `companies.csv`. Normalized search keys are precomputed solely for matching and are never displayed verbatim as legal text.

| Group | Field | Type | Description |
| --- | --- | --- | --- |
| Display (Raw) | `companyNumber` | `string` | Exact 21-char CIN (`company_number`). Unique primary key. |
| Display (Raw) | `name` | `string` | Exact legal current name (`name`). |
| Display (Raw) | `oldName` | `string \| null` | Exact previous legal name (`old_name`), or `null` if blank. |
| Display (Raw) | `state` | `CompanyState` | Union of the 10 verified Indian states/UTs. |
| Display (Raw) | `incorporated` | `string` | ISO date `YYYY-MM-DD` (UI formats cleanly, e.g., `22 Jul 2023`). |
| Display (Raw) | `status` | `CompanyStatus` | `'Active' \| 'Amalgamated' \| 'Strike Off' \| 'Under Liquidation'`. |
| Display (Raw) | `paidUpCapitalInr` | `number` | Integer INR value (UI formats with Indian numbering / Lakhs / Crores). |
| Derived | `entityType` | `'PTC' \| 'PLC'` | Parsed from CIN chars `[12..15)`. |
| Search Key | `cinNormalized` | `string` | Uppercase alphanumeric only (strips spaces/hyphens/punctuation). |
| Search Key | `nameNormalized` | `string` | Lowercase, legal suffix canonicalized, punctuation collapsed. |
| Search Key | `nameCore` | `string` | Lowercase core tokens (legal suffix + `india`/`(india)` removed). |
| Search Key | `nameCoreTokens` | `readonly string[]` | Distinctive tokens of `nameCore` (e.g., `["bluepeak", "chemicals"]`). |
| Search Key | `nameHasIndiaModifier` | `boolean` | `true` when `name` contains `India` or `(India)`. |
| Search Key | `nameHasParenIndia` | `boolean` | `true` when `name` contains `(India)`. |
| Search Key | `oldNameNormalized` | `string \| null` | Same normalization rules applied to `oldName`. |
| Search Key | `oldNameCore` | `string \| null` | Core tokens string for `oldName`. |
| Search Key | `oldNameCoreTokens` | `readonly string[]` | Core tokens for `oldName` (empty when `oldName` is `null`). |

### Mandatory Disambiguation Fields in Search Results

Because `companies.csv` has **8 exact `(name, state, status)` duplicate pairs**, every result card/row must display:

1. Legal `name` (headline) + `status` badge
2. `companyNumber` (copyable monospace identifier)
3. `state`
4. `incorporated` date
5. `paidUpCapitalInr` (formatted in INR, e.g., `₹2.40 Cr` / `₹47.8 L`)
6. `oldName` — always rendered when populated, and **prominently badged** (`"Matched previous name: <oldName>"`) whenever the query hit `oldName`.

## 2. Normalization Rules

1. **Input sanitization (both query & indexed fields):**
   - Treat every query strictly as **literal plain text** (never passed unescaped to `RegExp`, `eval`, or HTML injection sinks).
   - Trim leading/trailing whitespace, collapse internal whitespace runs to a single space.
   - Replace non-alphanumeric noise (punctuation, parentheses, dots, hyphens, emojis) with spaces during tokenization.
2. **CIN canonicalization:**
   - Remove spaces, hyphens, slashes, and underscores; uppercase the result.
   - Example: `"  u91543-wb-1991 ptc 100411  "` → `"U91543WB1991PTC100411"`.
3. **Legal-suffix equivalence (query & record):**
   - Map `pvt ltd`, `pvt. ltd.`, `pvt limited`, `private ltd`, `private limited` → canonical suffix `private limited`.
   - Map `ltd`, `ltd.`, `limited` (when not preceded by `private`/`pvt`) → canonical suffix `limited`.
   - Strip legal suffixes from `core` keys so `"Bluepeak Chemicals Pvt. Ltd."`, `"Bluepeak Chemicals"`, and `"Bluepeak Chemicals Private Limited"` share core `"bluepeak chemicals"`.
4. **`India` / `(India)` modifier handling:**
   - Treat `(India)` and `India` as optional modifiers: excluded from `core` so `"Lotusfield Chemicals India Limited"` finds `"Lotusfield Chemicals (India) Limited"`, **but** retained as a precision sub-score bonus when explicitly typed by the user.

## 3. Input Guards & Search States

| Condition | Threshold / Rule | `SearchState` | UX Behavior |
| --- | --- | --- | --- |
| Empty / whitespace query, no filters | `trimmed.length === 0` and no active filter | `idle` | Friendly prompt showing supported query examples (name, former name, CIN). |
| Empty / whitespace query, filters active | `trimmed.length === 0` and State or Status set | `filtered_browse` | List all companies matching active filters with result count. |
| Extremely long query | `raw.length > 120` | `input_too_long` | Inline notice explaining the 120-character limit with trim/clear action. |
| Symbols / non-alphanumerics only | `0` alphanumeric chars remain | `invalid_input` | Guidance asking for letters or digits from a company name or CIN. |
| Legal-suffix / modifier only (`"Private Limited"`, `"India"`) | `coreTokens.length === 0`, no CIN intent | `guidance_or_broad` | Explain legal suffixes are too generic to identify a company; prompt for distinctive name or CIN. |
| Matches exist without filters, none with filters | `results.length === 0 && unfilteredCount > 0` | `filtered_out` | Explicitly state how many matches exist outside active State/Status filters + one-click "Clear filters". |
| Matches nothing anywhere | `results.length === 0 && unfilteredCount === 0` | `zero_results` | No-match message + targeted suggestions (check spelling, remove suffixes, try fewer words, verify CIN format if CIN-like). |
| One or more results returned | `results.length > 0` | `results` | Ranked list with match provenance badges (and verification notice for `cin_fuzzy` hits). |

*Why `120` chars:* The longest `name` in `companies.csv` is 45 chars; `120` chars accommodates real-world names with extra pasted whitespace while bounding worst-case edit-distance computation.

## 4. Matching Strategy & Controlled Typo Tolerance

### A. CIN Matching (Exact, Partial & Controlled Typo Tolerance)
Triggered when the stripped query is purely numeric (`≥ 4` digits) or a single CIN-like alphanumeric token (`≥ 4` chars, containing digits and letters without English word separators).

1. **Exact (`cin_exact`):** `cinNormalized === queryCin`.
2. **Partial (`cin_partial`, `4–18` chars):** `cinNormalized.startsWith(queryCin)` (preferred sub-score) or `cinNormalized.includes(queryCin)` (e.g., trailing 6-digit sequence `100000` or prefix `U63241UP`). Scoped strictly below `19` chars so near-full-length truncated CINs (`19–20` chars) always pass through `cin_fuzzy` and surface a verification warning instead of appearing as exact partial hits.
3. **Controlled typo tolerance (`cin_fuzzy`, `19–23` chars non-exact):**
   - **Length gate:** Normalized query length must be **`19–23` characters** (near a 21-char CIN). Short malformed fragments (e.g., `U99999XX2025PTC`, 15 chars) never trigger fuzzy CIN guessing.
   - **Positional OCR lookalike folding (on 21-char CIN-shaped inputs only):** In numeric positions `[1..6)`, `[8..12)`, `[15..21)`, fold common OCR/human confusions **`O` → `0`**, **`I` / `L` → `1`**. Keep track of how many OCR substitutions were applied (`ocrCorrections`).
   - **Edit-distance gate:** Compute **Damerau-Levenshtein distance** between the OCR-folded query and `cinNormalized`. Accept only **`distance ≤ 2`** (dist `1` ranks ahead of dist `2`). Any CIN ≥ 3 edits away (e.g., `U61825MH1991PTC109999`, which is **4** edits from `U61825MH1991PTC101233`) is **rejected** (`zero_results`).
   - **False-positive margin (empirical, unrestricted):** Verified across **all `179,700` distinct CIN pairs** in `companies.csv` with **no Hamming pre-filter** (both OSA and true Lowrance–Wagner Damerau-Levenshtein): the minimum Hamming distance is **`6`** and the minimum Damerau-Levenshtein distance is **`5`** (`1` pair: `U20168UP2022PTC176172` ↔ `U70567UP2022PTC176720`; `15` pairs at `DL = 6`; `119` pairs at `DL = 7`; `0` pairs at `DL ≤ 4`). Thus `distance ≤ 2` yields zero cross-CIN collisions on this dataset while recovering substitutions, omissions, insertions, adjacent transpositions, 2-edit mistakes, and `O`/`I`/`L` OCR misreads.
   - **Mandatory transparency:** Every `cin_fuzzy` result **must** carry `isApproximate: true`, `editDistance`, `ocrCorrections`, and a verification warning (`"Approximate CIN match — verify the exact registration number before relying on it."`). Never present a typoed CIN as an exact match.
   - *Production caveat:* Real MCA registries contain sequential CINs differing by only `1` trailing digit, so in production `cin_fuzzy` must display only the minimum-distance matches (e.g., top 3–5) with a strong verification warning.

### B. Name & Previous-Name Matching
- Multi-word queries require **all core tokens to match (`AND` semantics)** so non-existent combinations like `"Nilgirica Software"` return `0` results instead of flooding with unrelated `Nilgirica` and `Software` records.
- Token order is ignored (`"Chemicals Bluepeak"` matches `Bluepeak Chemicals Private Limited`).
- Single-character queries (e.g., `"Z"`) use prefix matching on `nameCoreTokens` only—never fuzzy matching.

### C. Length-Scaled Damerau-Levenshtein Thresholds for Name Tokens
Handles substitutions, insertions, deletions, and adjacent transpositions (`Zpehyrus` → `Zephyrus`, `Logsitics` → `Logistics`).

| Query Token Length | Max Allowed Distance | Dataset Rationale |
| --- | ---: | --- |
| 1–3 chars | `0` (exact / prefix only) | Prevents short-token noise explosions. |
| 4–5 chars | `1` | Allows `Fods` → `Foods` (dist `1`), `Argo` → `Agro` (dist `1`); blocks `Agro` ↔ `Infra` (dist `4`). |
| ≥ 6 chars | `2` | Allows `Sayadrya` → `Sahyadriya` (dist `2`); **blocks** `Aarohan` ↔ `Manthan` (dist `3`), `Aarohn` ↔ `Manthan` (dist `4`), `Indrayani` ↔ `Udayan` (dist `4`), `Kaveriya` ↔ `Parvatiya` (dist `4`). |

Never apply fuzzy matching to legal stopwords (`private`, `limited`, `pvt`, `ltd`, `india`).

## 5. Simplified 7-Tier Ranking Hierarchy (Revised from 11 Tiers)

### Why 11 Tiers Were Simplified to 7
The earlier 11-tier proposal split pairs that serve the **same user intent** and only need a **precision sub-score** inside a single tier:
- Merged `cin_prefix` + `cin_partial` → **`cin_partial`** (prefix outranks substring via sub-score).
- Merged `current_exact` + `current_core` → **`current_name`** (exact full name > exact `(India)`/`India` modifier > suffix-equivalent > core-only/reordered via sub-score).
- Merged `old_exact` + `old_core` → **`old_name`** (same precision sub-score).
- Merged `current_prefix` + `current_fuzzy` → **`current_approx`** (prefix > fuzzy dist `1` > fuzzy dist `2` via sub-score).
- Merged `old_prefix` + `old_fuzzy` → **`old_approx`** (prefix > fuzzy dist `1` > fuzzy dist `2` via sub-score).
- Added **`cin_fuzzy`** to satisfy controlled typo tolerance on company numbers.

Zero ranking fidelity is lost—every exact/modifier/prefix preference is preserved deterministically by the within-tier `precisionScore`—while every remaining tier represents a **genuinely distinct confidence level and UI provenance badge**.

### Final 7 Tiers

| Rank | `MatchTier` | Definition & Sub-Score Ordering | Real `companies.csv` Example | UI Provenance Label |
| ---: | --- | --- | --- | --- |
| 1 | `cin_exact` | Exact normalized 21-char `companyNumber` match | `u91543-wb-1991 ptc 100411` → `U91543WB1991PTC100411` | `Exact CIN match` |
| 2 | `cin_partial` | CIN prefix (`sub-score ↑`) or substring (`sub-score ↓`) | `U63241UP` or `100000` → `U63241UP2023PTC100000` | `Partial CIN match` |
| 3 | `cin_fuzzy` | Near-full CIN (`19–23` chars), OCR-aware Damerau-Levenshtein `≤ 2` (`dist 1 > dist 2`, fewer OCR corrections first) | `U61825MH1991PTC101234` → `U61825MH1991PTC101233` (`isApproximate: true`) | `Approximate CIN match — verify` |
| 4 | `current_name` | All query core tokens match `name` exactly (full name > `(India)`/`India` modifier > suffix-equivalent > core/reordered) | `Udayan Healthcare Limited` → `U42279DL2015PLC104384` ahead of `U77644KL2022PTC152334` and ahead of renamed `U86586MH2014PLC102740` | `Current name match` |
| 5 | `old_name` | All query core tokens match `oldName` exactly (exact/suffix-equivalent > core/reordered) | `Everline Foods Pvt Ltd` → `U91543WB1991PTC100411` (`old_name` only); `U86586MH2014PLC102740` below current `Udayan Healthcare` | `Matched previous name` |
| 6 | `current_approx` | All query tokens match `name` via prefix (`sub-score ↑`) or typo-tolerance (`dist 1 > dist 2`) | `Orchidale Elec`, `Blupeak Chemicals`, `Sayadrya Logistics` → `U20696TG2013PTC100959` | `Partial / similar name match` |
| 7 | `old_approx` | All query tokens match `oldName` via prefix or typo-tolerance (`dist 1 > dist 2`) | `Evrline Fods` → `U91543WB1991PTC100411` | `Similar previous name` |

### Deterministic Tie-Breakers (Applied in Order Within Each Tier)
1. Higher within-tier `precisionScore` (exact full string / `(India)` modifier / suffix match / prefix over fuzzy / lower total edit distance).
2. Status priority: `Active` → `Under Liquidation` → `Amalgamated` → `Strike Off`.
3. Alphabetical by `name` (ascending, case-insensitive).
4. Alphabetical by `state` (ascending).
5. `companyNumber` (ascending — guaranteed unique total order).

## 6. Filter Semantics

- **State filter:** exact match against `company.state` (single-select, `null` = All States).
- **Status filter:** exact match against `company.status` (single-select, `null` = All Statuses).
- **Combination:** `query_match AND state_match AND status_match`.
- **Unfiltered count:** Always returned in `SearchResponse.unfilteredCount` so the UI distinguishes `filtered_out` from `zero_results`.

## 7. Benchmark Verification

All rules above map directly to [`benchmark-queries.json`](./benchmark-queries.json) (`59` verified cases covering exact/formatted/partial/typo/OCR/invalid CINs, previous-name collisions, near-identical company clusters, false-positive guards, filters, filter conflicts, and hostile/long inputs). Phase 1 validates dataset and benchmark integrity via `python scripts/audit_dataset.py`; Phase 2 validates schema/contract alignment via Vitest; Phase 4 executes all 59 cases against the live TypeScript search engine.

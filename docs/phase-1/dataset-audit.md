# Phase 1 — Dataset Audit (`companies.csv`)

Verified reproducibly by running:

```powershell
python scripts/audit_dataset.py
```

## 1. File-Level Integrity

| Attribute | Value |
| --- | --- |
| File size | `61,117` bytes |
| Encoding | Valid UTF-8, no BOM, pure ASCII (`0` non-ASCII characters) |
| Line endings | LF only (`601` lines including header, trailing newline) |
| Columns | `7` across all `600` data rows (`0` inconsistent row lengths) |
| Double-quoted fields | `0` |
| Whitespace anomalies | `0` leading/trailing/double spaces across all columns |
| Missing values | Only `old_name` (`510` empty / `90` populated = `15.0%`) |

## 2. Schema & Field Profiles

| Column | Non-Empty | Unique | Format & Range |
| --- | ---: | ---: | --- |
| `company_number` | 600 | 600 | 21-char CIN-like: `^U\d{5}[A-Z]{2}\d{4}(PTC\|PLC)\d{6}$` |
| `name` | 600 | 424 | Length 20–45 chars (avg 33.8); `Private Limited` or `Limited` |
| `old_name` | 90 | 86 | Length 20–37 chars (avg 28.8); `Private Limited`, `Pvt Ltd`, or `Limited` |
| `state` | 600 | 10 | Full Indian state/UT names |
| `incorporated` | 600 | 584 | Valid ISO `YYYY-MM-DD`, range `1985-01-05` to `2024-12-17` |
| `status` | 600 | 4 | Enumerated registry lifecycle status |
| `paid_up_capital_inr` | 600 | 346 | Positive integers, multiples of `100,000`, min `200,000`, median `23,300,000`, max `49,900,000` |

## 3. Structural Consistency Checks

All cross-field integrity checks passed with **0 invariant errors**:

- **Listing prefix:** `600/600` start with `U` (Unlisted).
- **Entity type code vs. legal suffix:** `506` `PTC` match `Private Limited` (`name`) and `Private Limited` / `Pvt Ltd` (`old_name`); `94` `PLC` match `Limited` (`name` and `old_name`). Zero mismatches.
- **State code vs. `state`:** Exact 1:1 mapping for all 10 codes (`DL`, `GJ`, `KA`, `KL`, `MH`, `RJ`, `TG`, `TN`, `UP`, `WB`). Note: `TG` appears on pre-2014 synthetic rows as well.
- **CIN year vs. `incorporated` year:** `0` mismatches.
- **Trailing 6-digit sequence:** Monotonic synthetic sequence starting at `100000`, incrementing by `+137` per row up to `182063` (all 600 distinct).
- **5-digit NIC-like segment:** `10105`–`99973` (all 600 distinct).

## 4. State & Status Distributions

**States (10):** Uttar Pradesh (`70`), Delhi (`70`), Gujarat (`67`), Rajasthan (`65`), Karnataka (`62`), Maharashtra (`60`), West Bengal (`57`), Tamil Nadu (`52`), Kerala (`52`), Telangana (`45`).

**Statuses (4):** Active (`339` / `56.5%`), Amalgamated (`91` / `15.2%`), Strike Off (`85` / `14.2%`), Under Liquidation (`85` / `14.2%`).

Every `(state, status)` filter pair (`40/40`) returns at least one record when no query text is applied.

## 5. Name Patterns & Vocabulary

Every single current `name` (`600/600`) and `old_name` (`90/90`) follows a 2-token core structure:

`[1 of 25 brand words] + [1 of 12 sector words] + [optional India / (India)] + [legal suffix]`

- **25 brand words** (each appears 15–31 times in `name`): `Aarohan`, `Bluepeak`, `Chandika`, `Devgiri`, `Everline`, `Falconry`, `Girnar`, `Harbourly`, `Indrayani`, `Jaldhara`, `Kaveriya`, `Lotusfield`, `Manthan`, `Nilgirica`, `Orchidale`, `Parvatiya`, `Quillon`, `Rangoliya`, `Sahyadriya`, `Tarangini`, `Udayan`, `Vasundhra`, `Westbrooke`, `Yashodeep`, `Zephyrus`.
- **12 sector words** (each appears 37–65 times in `name`): `Agro`, `Chemicals`, `Electricals`, `Foods`, `Healthcare`, `Infra`, `Logistics`, `Packaging`, `Software`, `Steels`, `Textiles`, `Trading`.
- **Legal suffix inconsistency:**
  - `name`: `Private Limited` (`506`), `Limited` (`94`) — never abbreviated.
  - `old_name`: `Private Limited` (`42`), **`Pvt Ltd` (`35`)**, `Limited` (`13`).
- **`India` infix inconsistency:**
  - `name`: none (`389`), unparenthesized `India` (`191`), parenthesized `(India)` (`20`).
  - `old_name`: none (`90/90`), zero parentheses or punctuation.
- **Multi-value `old_name` delimiters:** None found (`;`, `|`, `/`, `,` do not appear).

## 6. Key Inconsistencies & Search-Related Challenges

### A. Extreme Name Collisions (Disambiguation is Critical)

| Grouping | Unique Keys | Duplicate Groups | Rows in Duplicate Groups | Max Group Size |
| --- | ---: | ---: | ---: | ---: |
| Exact `name` | 424 | 132 | 308 (`51.3%`) | 5 |
| Core name (ignoring `India`/`(India)` & suffix) | 260 | 177 | 517 (`86.2%`) | 7 |
| Exact `(name, state)` | — | 28 | 57 (`9.5%`) | 3 |
| Core `(core_name, state)` | — | 56 | 117 (`19.5%`) | 4 |
| Exact `(name, state, status)` | — | **8** | **16 (`2.7%`)** | **2** |

**Implication:** Name + State + Status is *still insufficient* to uniquely identify a company in 8 pairs (e.g., two `Active` `Devgiri Chemicals Private Limited` records in Tamil Nadu: `U52469TN2007PTC116303` vs. `U82121TN2018PTC174117`). Cards must surface **`company_number`**, **`incorporated`**, **`paid_up_capital_inr`**, and **`old_name`** (when populated) directly in results.

### B. Old-Name ↔ Current-Name Cross-Collisions

- **`30` of `90`** populated `old_name` values match another company's **exact current `name`**.
- **`5` of those** collide within the **exact same state** (e.g., Delhi has both current `U16054DL2019PTC160828` `Westbrooke Chemicals Private Limited` [Active] and renamed `U76073DL2005PTC175898` `Orchidale Healthcare India Private Limited` [Strike Off, `old_name`: `Westbrooke Chemicals Private Limited`]).
- **`77` of `90` (`85.6%`)** share a core name with an existing current company; only **`13`** are unique historical-only core names.
- **`4` exact `old_name` values** (and `8` core `old_name` values) are shared by multiple renamed companies (e.g., two companies previously named `Lotusfield Healthcare Pvt Ltd`).
- **`0` self-renames** (no row shares its own core name with its `old_name`).

**Implication:** Exact/prefix current-name matches must outrank previous-name matches, and every previous-name hit must explicitly render `"Formerly known as: <old_name>"` so users never mistake a renamed company for a different entity.

### C. Close Vocabulary Tokens (Typo-Collision Hazard)

Pairwise Levenshtein distances ≤ 4 between distinct core vocabulary words:

- Brand words: `aarohan` ↔ `manthan` (**distance 3**), `indrayani` ↔ `udayan` (distance 4), `kaveriya` ↔ `parvatiya` (distance 4).
- Sector words: `agro` ↔ `infra` (distance 4).

**Implication:** Setting fuzzy edit tolerance to distance 3 on a 7-character word would cause `Aarohan` queries to falsely pull in `Manthan` companies. Length-scaled Damerau-Levenshtein thresholds (max distance `1` for length 4–5, `2` for length ≥ 6, no fuzzy matching for length ≤ 3) prevent cross-brand pollution.

### D. CIN Structure, Pairwise Distances & Controlled Typo Tolerance

All `600` CINs start with `U`, share 2-letter state codes, 4-digit years, and `PTC`/`PLC`. Verified **unconditionally across all `179,700` distinct CIN pairs** (no Hamming pre-filter applied; checked with both restricted OSA and true Lowrance–Wagner Damerau-Levenshtein):

- **Minimum Hamming distance:** `6` (`9` pairs at distance `6`, `85` at distance `7`).
- **Minimum OSA and true unrestricted Damerau-Levenshtein distance:** **`5`** (`1` pair at distance `5`: `U20168UP2022PTC176172` ↔ `U70567UP2022PTC176720`, Hamming `6`; `15` pairs at distance `6`; `119` pairs at distance `7`; `0` pairs at distance `≤ 4`).

*(Note: The earlier Hamming `≤ 8` pre-filter happened to catch the single `DL = 5` pair, but missed `6` of the `15` `DL = 6` pairs and `34` of the `119` `DL = 7` pairs—confirming why unrestricted verification was necessary.)*

**Implication:** Because no two real CINs in this dataset sit closer than `5` edits, **controlled CIN typo tolerance** is both safe and aligned with the requirement to find companies by company number even with mistakes—*provided* it is strictly gated:

- Only trigger on near-full-length CIN-like inputs (`19–23` normalized chars).
- Apply conservative positional OCR folding in digit slots (`O` → `0`, `I`/`L` → `1`) and cap Damerau-Levenshtein distance at `≤ 2` (so 1-char substitutions, insertions, deletions, transpositions, and OCR lookalikes recover the target, while 4-edit wrong CINs like `U61825MH1991PTC109999` return zero results).
- Always flag approximate CIN hits (`isApproximate: true`, edit distance, and a verification warning) so exact matches remain unambiguously distinguishable from typo recoveries.
- *Production caveat:* Real MCA datasets contain consecutive CINs differing by only `1` digit in the trailing 6-digit sequence, so any production deployment must preserve prominent approximate-match warnings and restrict displayed fuzzy CIN suggestions to the nearest distance tier.

### E. Real-World MCA Boundary Note

This synthetic dataset contains no `LLP`/`LLPIN`, no `&`/`and`, no non-ASCII characters, no multi-value `old_name` delimiters, and no quoted CSV fields. Phase 3's parser and normalization layer still handle standard RFC 4180 quoting and punctuation defensively, without prematurely building speculative NLP pipelines for features absent from the data.

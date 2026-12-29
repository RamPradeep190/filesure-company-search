#!/usr/bin/env python3
"""
Phase 1 Dataset Audit & Benchmark Integrity Validator for companies.csv.
Standard-library only; read-only against companies.csv.
"""

from __future__ import annotations

import collections
import csv
import datetime
import json
import pathlib
import re
import sys
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "companies.csv"
BENCHMARK_PATH = ROOT / "docs" / "phase-1" / "benchmark-queries.json"

CIN_RE = re.compile(r"^([UL])(\d{5})([A-Z]{2})(\d{4})([A-Z]{3})(\d{6})$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
EXPECTED_HEADER = [
    "company_number",
    "name",
    "old_name",
    "state",
    "incorporated",
    "status",
    "paid_up_capital_inr",
]
ALLOWED_STATES = {
    "Delhi",
    "Gujarat",
    "Karnataka",
    "Kerala",
    "Maharashtra",
    "Rajasthan",
    "Tamil Nadu",
    "Telangana",
    "Uttar Pradesh",
    "West Bengal",
}
ALLOWED_STATUSES = {
    "Active",
    "Amalgamated",
    "Strike Off",
    "Under Liquidation",
}
ALLOWED_TIERS = {
    "cin_exact",
    "cin_partial",
    "cin_fuzzy",
    "current_name",
    "old_name",
    "current_approx",
    "old_approx",
}
STATE_CODE_TO_NAME = {
    "DL": "Delhi",
    "GJ": "Gujarat",
    "KA": "Karnataka",
    "KL": "Kerala",
    "MH": "Maharashtra",
    "RJ": "Rajasthan",
    "TG": "Telangana",
    "TN": "Tamil Nadu",
    "UP": "Uttar Pradesh",
    "WB": "West Bengal",
}


def strip_legal(name: str) -> str:
    s = re.sub(r"\(\s*India\s*\)", " ", name, flags=re.I)
    s = re.sub(
        r"\b(Private\s+Limited|Pvt\.?\s*Ltd\.?|Limited|Ltd\.?|India)\b",
        " ",
        s,
        flags=re.I,
    )
    return re.sub(r"\s+", " ", s).strip().lower()


def levenshtein(a: str, b: str) -> int:
    dp = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev = dp[0]
        dp[0] = i
        for j, cb in enumerate(b, 1):
            cur = dp[j]
            dp[j] = prev if ca == cb else 1 + min(prev, dp[j], dp[j - 1])
            prev = cur
    return dp[-1]


def damerau_levenshtein(a: str, b: str) -> int:
    la, lb = len(a), len(b)
    d = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        d[i][0] = i
    for j in range(lb + 1):
        d[0][j] = j
    for i in range(1, la + 1):
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d[i][j] = min(d[i][j], d[i - 2][j - 2] + cost)
    return d[la][lb]


def fold_cin_ocr(cin_like: str) -> str:
    if len(cin_like) != 21:
        return cin_like
    chars = list(cin_like)
    digit_indices = list(range(1, 6)) + list(range(8, 12)) + list(range(15, 21))
    for i in digit_indices:
        if chars[i] == "O":
            chars[i] = "0"
        elif chars[i] in ("I", "L"):
            chars[i] = "1"
    return "".join(chars)


def audit_csv() -> tuple[list[dict[str, str]], list[str]]:
    errors: list[str] = []
    raw = CSV_PATH.read_bytes()
    has_bom = raw.startswith(b"\xef\xbb\xbf")
    text = raw.decode("utf-8")
    crlf = raw.count(b"\r\n")
    lf_only = raw.count(b"\n") - crlf
    non_ascii = sum(1 for ch in text if ord(ch) > 127)
    lines = text.splitlines()
    raw_rows = list(csv.reader(lines))
    header = raw_rows[0]

    if header != EXPECTED_HEADER:
        errors.append(f"Unexpected header: {header}")
    if any(len(r) != len(EXPECTED_HEADER) for r in raw_rows[1:]):
        errors.append("Inconsistent column count found in CSV rows.")

    rows = list(csv.DictReader(lines))
    if len(rows) != 600:
        errors.append(f"Expected 600 data rows, found {len(rows)}.")

    cin_seen: set[str] = set()
    state_counts = collections.Counter()
    status_counts = collections.Counter()
    type_counts = collections.Counter()
    name_suffix_counts = collections.Counter()
    old_suffix_counts = collections.Counter()
    india_forms = collections.Counter()
    by_name: dict[str, list[dict[str, str]]] = collections.defaultdict(list)
    by_core: dict[str, list[dict[str, str]]] = collections.defaultdict(list)
    by_old_exact: dict[str, list[dict[str, str]]] = collections.defaultdict(list)
    by_old_core: dict[str, list[dict[str, str]]] = collections.defaultdict(list)
    by_name_state = collections.Counter()
    by_core_state = collections.Counter()
    by_name_state_status = collections.Counter()

    caps: list[int] = []
    dates: list[str] = []
    first_words = collections.Counter()
    second_words = collections.Counter()

    for idx, r in enumerate(rows, start=2):
        for col in EXPECTED_HEADER:
            val = r[col]
            if val != val.strip() or "  " in val:
                errors.append(f"Row {idx} col {col} has whitespace anomaly: {val!r}")
            if col != "old_name" and val == "":
                errors.append(f"Row {idx} required col {col} is empty.")

        cn = r["company_number"]
        if cn in cin_seen:
            errors.append(f"Row {idx} duplicate CIN: {cn}")
        cin_seen.add(cn)

        m = CIN_RE.match(cn)
        if not m:
            errors.append(f"Row {idx} invalid CIN format: {cn}")
            continue
        ul, _nic, st_code, yr, typ, _seq = m.groups()
        if ul != "U":
            errors.append(f"Row {idx} unexpected listing prefix {ul}: {cn}")
        if STATE_CODE_TO_NAME.get(st_code) != r["state"]:
            errors.append(f"Row {idx} state mismatch: {st_code} vs {r['state']}")
        if yr != r["incorporated"][:4]:
            errors.append(f"Row {idx} year mismatch: {yr} vs {r['incorporated']}")
        type_counts[typ] += 1

        is_priv_name = "Private" in r["name"] or "Pvt" in r["name"]
        if (typ == "PTC" and not is_priv_name) or (typ == "PLC" and is_priv_name):
            errors.append(f"Row {idx} PTC/PLC mismatch with name: {cn} / {r['name']}")

        if r["state"] not in ALLOWED_STATES:
            errors.append(f"Row {idx} unexpected state: {r['state']}")
        if r["status"] not in ALLOWED_STATUSES:
            errors.append(f"Row {idx} unexpected status: {r['status']}")

        if not DATE_RE.match(r["incorporated"]):
            errors.append(f"Row {idx} bad date format: {r['incorporated']}")
        else:
            try:
                datetime.date.fromisoformat(r["incorporated"])
            except ValueError:
                errors.append(f"Row {idx} invalid calendar date: {r['incorporated']}")
        dates.append(r["incorporated"])

        try:
            cap = int(r["paid_up_capital_inr"])
            if cap <= 0:
                errors.append(f"Row {idx} non-positive capital: {cap}")
            caps.append(cap)
        except ValueError:
            errors.append(f"Row {idx} invalid capital: {r['paid_up_capital_inr']}")

        state_counts[r["state"]] += 1
        status_counts[r["status"]] += 1

        nm = r["name"]
        if nm.endswith("Private Limited"):
            name_suffix_counts["Private Limited"] += 1
        elif nm.endswith("Limited"):
            name_suffix_counts["Limited"] += 1
        else:
            name_suffix_counts["Other"] += 1

        if "(India)" in nm:
            india_forms["(India)"] += 1
        elif " India " in nm:
            india_forms["India"] += 1
        else:
            india_forms["None"] += 1

        core_nm = strip_legal(nm)
        tokens = core_nm.split()
        if len(tokens) == 2:
            first_words[tokens[0]] += 1
            second_words[tokens[1]] += 1

        by_name[nm].append(r)
        by_core[core_nm].append(r)
        by_name_state[(nm, r["state"])] += 1
        by_core_state[(core_nm, r["state"])] += 1
        by_name_state_status[(nm, r["state"], r["status"])] += 1

        old = r["old_name"]
        if old:
            is_priv_old = "Private" in old or "Pvt" in old
            if (typ == "PTC" and not is_priv_old) or (typ == "PLC" and is_priv_old):
                errors.append(f"Row {idx} PTC/PLC mismatch with old_name: {cn} / {old}")
            if old.endswith("Private Limited"):
                old_suffix_counts["Private Limited"] += 1
            elif old.endswith("Pvt Ltd"):
                old_suffix_counts["Pvt Ltd"] += 1
            elif old.endswith("Limited"):
                old_suffix_counts["Limited"] += 1
            else:
                old_suffix_counts["Other"] += 1
            by_old_exact[old].append(r)
            by_old_core[strip_legal(old)].append(r)

    old_rows = [r for r in rows if r["old_name"]]
    exact_cross = [r for r in old_rows if r["old_name"] in by_name]
    same_state_exact_cross = [
        r for r in exact_cross if any(x["state"] == r["state"] for x in by_name[r["old_name"]])
    ]
    core_cross = [r for r in old_rows if strip_legal(r["old_name"]) in by_core]
    unique_hist_only = [
        r
        for r in old_rows
        if strip_legal(r["old_name"]) not in by_core
        and len(by_old_core[strip_legal(r["old_name"])]) == 1
    ]

    fw_sorted = sorted(first_words)
    close_fw = [
        (levenshtein(fw_sorted[i], fw_sorted[j]), fw_sorted[i], fw_sorted[j])
        for i in range(len(fw_sorted))
        for j in range(i + 1, len(fw_sorted))
        if levenshtein(fw_sorted[i], fw_sorted[j]) <= 4
    ]
    sw_sorted = sorted(second_words)
    close_sw = [
        (levenshtein(sw_sorted[i], sw_sorted[j]), sw_sorted[i], sw_sorted[j])
        for i in range(len(sw_sorted))
        for j in range(i + 1, len(sw_sorted))
        if levenshtein(sw_sorted[i], sw_sorted[j]) <= 4
    ]

    # Pairwise CIN minimum distance check across ALL 179,700 distinct pairs
    # (no Hamming distance pre-filter)
    cin_list = sorted(cin_seen)
    min_cin_ham = 21
    min_cin_dl = 21
    for i in range(len(cin_list)):
        a = cin_list[i]
        for j in range(i + 1, len(cin_list)):
            b = cin_list[j]
            h = sum(1 for x, y in zip(a, b) if x != y)
            if h < min_cin_ham:
                min_cin_ham = h
            dl = damerau_levenshtein(a, b)
            if dl < min_cin_dl:
                min_cin_dl = dl

    # Exact counts for report
    print("=== PHASE 1 DATASET AUDIT SUMMARY ===")
    print(f"File: {CSV_PATH.name} ({len(raw)} bytes, UTF-8, BOM={has_bom}, LF={lf_only}, CRLF={crlf}, non-ASCII={non_ascii})")
    print(f"Rows: {len(rows)} | Columns: {len(header)} | Unique CINs: {len(cin_seen)}")
    print(f"States ({len(state_counts)}): {dict(state_counts.most_common())}")
    print(f"Statuses ({len(status_counts)}): {dict(status_counts.most_common())}")
    print(f"Entity types: {dict(type_counts)}")
    print(f"Name suffixes: {dict(name_suffix_counts)} | India forms: {dict(india_forms)}")
    print(f"Old names populated: {len(old_rows)} ({len(old_rows)/len(rows)*100:.1f}%) | Unique exact: {len(by_old_exact)} | Unique core: {len(by_old_core)}")
    print(f"Old name suffixes: {dict(old_suffix_counts)}")
    print(f"Incorporated range: {min(dates)} to {max(dates)}")
    print(f"Paid-up capital (INR): min={min(caps)}, median={sorted(caps)[len(caps)//2]}, max={max(caps)}")
    print(f"Unique exact current names: {len(by_name)} | Dup groups: {sum(1 for v in by_name.values() if len(v) > 1)} ({sum(len(v) for v in by_name.values() if len(v) > 1)} rows, max={max(len(v) for v in by_name.values())})")
    print(f"Unique core current names: {len(by_core)} | Singletons: {sum(1 for v in by_core.values() if len(v) == 1)} | Dup groups: {sum(1 for v in by_core.values() if len(v) > 1)} ({sum(len(v) for v in by_core.values() if len(v) > 1)} rows, max={max(len(v) for v in by_core.values())})")
    print(f"Dup (name, state): {sum(1 for v in by_name_state.values() if v > 1)} groups ({sum(v for v in by_name_state.values() if v > 1)} rows, max={max(by_name_state.values())})")
    print(f"Dup (core, state): {sum(1 for v in by_core_state.values() if v > 1)} groups ({sum(v for v in by_core_state.values() if v > 1)} rows, max={max(by_core_state.values())})")
    print(f"Dup (name, state, status): {sum(1 for v in by_name_state_status.values() if v > 1)} groups ({sum(v for v in by_name_state_status.values() if v > 1)} rows, max={max(by_name_state_status.values())})")
    print(f"Old-name exact == current name: {len(exact_cross)} (same state: {len(same_state_exact_cross)})")
    print(f"Old-name core == current core: {len(core_cross)} | Unique historical-only old names: {len(unique_hist_only)}")
    print(f"Core vocabulary: {len(first_words)} brand words x {len(second_words)} sector words = {len(first_words)*len(second_words)} possible combos")
    print(f"Close brand pairs (Lev<=4): {sorted(close_fw)}")
    print(f"Close sector pairs (Lev<=4): {sorted(close_sw)}")
    print(f"CIN pairwise min distance (all {len(cin_list)*(len(cin_list)-1)//2} pairs, unrestricted): Hamming={min_cin_ham}, OSA/DL={min_cin_dl}")
    print(f"CSV invariant errors: {len(errors)}")
    return rows, errors


def validate_benchmarks(rows: list[dict[str, str]]) -> list[str]:
    errors: list[str] = []
    if not BENCHMARK_PATH.exists():
        return [f"Missing benchmark file: {BENCHMARK_PATH}"]

    data = json.loads(BENCHMARK_PATH.read_text(encoding="utf-8"))
    cases = data.get("cases", [])
    if len(cases) < 30:
        errors.append(f"Expected >=30 benchmark cases, found {len(cases)}.")

    by_cin = {r["company_number"]: r for r in rows}
    seen_ids: set[str] = set()
    categories = collections.Counter()

    for tc in cases:
        tc_id = tc.get("id", "")
        if not tc_id or tc_id in seen_ids:
            errors.append(f"Missing or duplicate benchmark id: {tc_id!r}")
        seen_ids.add(tc_id)
        categories[tc.get("category", "unknown")] += 1

        filters = tc.get("filters", {})
        st = filters.get("state")
        status = filters.get("status")
        if st is not None and st not in ALLOWED_STATES:
            errors.append(f"{tc_id}: unknown state filter {st!r}")
        if status is not None and status not in ALLOWED_STATUSES:
            errors.append(f"{tc_id}: unknown status filter {status!r}")

        exp = tc.get("expected", {})
        for field in ("top1Cin",):
            cin = exp.get(field)
            if cin is not None and cin not in by_cin:
                errors.append(f"{tc_id}: {field} {cin} not found in companies.csv")
        for field in ("top1AnyOf", "mustIncludeCins", "mustExcludeCins", "topResultsAllInCins"):
            for cin in exp.get(field, []):
                if cin not in by_cin:
                    errors.append(f"{tc_id}: {field} contains unknown CIN {cin}")

        # Verify filter compatibility for expected top1 / mustInclude CINs
        top1 = exp.get("top1Cin")
        if top1 and top1 in by_cin:
            rec = by_cin[top1]
            if st and rec["state"] != st:
                errors.append(f"{tc_id}: top1Cin {top1} state {rec['state']} != filter {st}")
            if status and rec["status"] != status:
                errors.append(f"{tc_id}: top1Cin {top1} status {rec['status']} != filter {status}")

        for cin in exp.get("mustIncludeCins", []):
            if cin in by_cin:
                rec = by_cin[cin]
                if st and rec["state"] != st:
                    errors.append(f"{tc_id}: mustIncludeCin {cin} state {rec['state']} != filter {st}")
                if status and rec["status"] != status:
                    errors.append(f"{tc_id}: mustIncludeCin {cin} status {rec['status']} != filter {status}")

        tier = exp.get("tier")
        if tier is not None and tier not in ALLOWED_TIERS:
            errors.append(f"{tc_id}: unknown tier {tier!r}")

        # Verify controlled CIN typo distance bounds match the real CSV
        if tc.get("category") in {"cin_typo", "cin_typo_ocr"} and exp.get("top1Cin") in by_cin:
            q_norm = re.sub(r"[^A-Z0-9]", "", tc.get("query", "").upper())
            q_folded = fold_cin_ocr(q_norm)
            dl = damerau_levenshtein(q_folded, exp["top1Cin"])
            if dl > 2:
                errors.append(f"{tc_id}: folded CIN distance {dl} > 2 against {exp['top1Cin']}")
            if "editDistance" in exp and dl != exp["editDistance"]:
                errors.append(f"{tc_id}: declared editDistance {exp['editDistance']} != actual {dl}")

        if tc.get("category") == "cin_false_positive_guard":
            q_norm = re.sub(r"[^A-Z0-9]", "", tc.get("query", "").upper())
            q_folded = fold_cin_ocr(q_norm)
            for excl in exp.get("mustExcludeCins", []):
                dl = damerau_levenshtein(q_folded, excl)
                if dl <= 2:
                    errors.append(f"{tc_id}: false-positive guard CIN {excl} is within DL={dl} <= 2")

        # Cross-check exactCount for core-name/filter benchmarks against BOTH name and old_name
        q = tc.get("query", "")
        cat = tc.get("category", "")
        if "exactCount" in exp and q and cat in {
            "current_name_exact",
            "disambiguation",
            "suffix_variation",
            "filters",
            "filter_conflict",
        }:
            qc = strip_legal(q)
            hits = [
                r
                for r in rows
                if (strip_legal(r["name"]) == qc or (r["old_name"] and strip_legal(r["old_name"]) == qc))
                and (not st or r["state"] == st)
                and (not status or r["status"] == status)
            ]
            if len(hits) != exp["exactCount"]:
                errors.append(
                    f"{tc_id}: exactCount={exp['exactCount']} mismatches actual core hits (name+old_name)={len(hits)}"
                )

    print("\n=== BENCHMARK SUITE VALIDATION ===")
    print(f"Total cases: {len(cases)} | Categories: {dict(categories)}")
    print(f"Benchmark validation errors: {len(errors)}")
    return errors


def main() -> int:
    rows, csv_errors = audit_csv()
    bench_errors = validate_benchmarks(rows)
    all_errors = csv_errors + bench_errors
    if all_errors:
        print("\nERRORS:")
        for err in all_errors:
            print(f"  - {err}")
        return 1
    print("\nPASS: Phase 1 dataset audit and benchmark suite checks succeeded.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

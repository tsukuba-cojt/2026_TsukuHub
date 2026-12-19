"""Join independent official evidence to the single-course probes from compare.mjs."""
import csv
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from extract import norm
from sections import BASE, CACHE, read_table

SECTIONS = ("専門科目", "専門基礎科目", "共通科目", "関連科目")
KEYS = ("specialized", "specializedFoundation", "common", "related")
# Candidate retrieval only for 2023, where there are no individual maps.
DOMAINS = dict(zip(
    "humanities comparative-culture japanese-culture social international education psychology disability "
    "nursing medical-science physical-education art mast coins esys math biology bioresources earth physics "
    "chemistry applied-science policy-planning klis".split(),
    "AB AC AE BB BC CB CC CE HC HE W Y GC GB FG FB EB EC EE FC FE FF FH GE".split(), strict=True))

# Independently transcribed from the cited regulation tables and audits/<audit>.md.
# Require the prefix in that year's elective column, not just the map or a TS rule.
ELECTIVES = {
    "comparative-culture": ("AC6", "AC5"),
    "japanese-culture": ("AE13 AE14 AE10A AE10B AE10C AE10D AE10E", "AE53 AE54 AE56"),
    "social": ("BB1 BB2 BB3 BB4", ""),
    "international": ("BC11 BC12 BC16 BC13 BC15 BE22", "BC51 BE21"),
    "education": ("CB2", "CA CB1"),
    "mast": ("GC5 GA4", "GC2 GA1"),
    "coins": ("GB2 GB3 GB4 GA4", ""),
    "esys": ("FG11 FG12 FG13 FG14 FG21 FG22 FG23 FG24 FG31 FG32 FG33 FG34 FG41 FG42 FG43 FG44", ""),
    "math": ("FB12 FB13 FB14", ""),
    "bioresources": ("EC2 EC3 EC4 EG6 EG9", ""),
    "earth": ("EE2 EE3 EE4 EG8 EG9", ""),
    "physics": ("FCC2 FCC3 FCC4", ""),
    "chemistry": ("FE12 FE13 FE14", ""),
    "applied-science": ("FF16 FF25 FF26 FF35 FF36 FF45 FF46 FF55 FF56", "FF15"),
    "policy-planning": ("FH2 FH3 FH4", ""),
    "klis": ("GE4 GE6 GE7 GE8 GA4", "GE2 GE3 GA1"),
    "physical-education": ("W11 W12 W13 W14 W15 W16 W17 W18", "W87 W88 W89"),
}
SOCIAL = {
    "社会学主専攻": ("BB11011", "BB11021"), "法学主専攻": ("BB20001", "BB20021"),
    "政治学主専攻": ("BB31011", "BB31031"), "経済学主専攻": ("BB41051", "BB41061"),
}
SOCIAL_INTRO = set(sum(SOCIAL.values(), ()))
SOCIAL_SEMINARS = {"BB05011","BB05021","BB05031","BB05041","BA91012","BA91022","BA91032","BA91042"}
FRESHMAN = {"学問への誘い", "ファーストイヤーセミナー", "Japan-Expertファーストイヤーセミナー"}
CLASSES = {
    "人文学類":"人文", "比較文化学類":"比文", "日本語・日本文化学類":"日日", "社会学類":"社会",
    "国際総合学類":"国際", "教育学類":"教育", "心理学類":"心理", "障害科学類":"障害",
    "医学類":"医学", "医療科学類":"医療", "看護学類":"看護", "体育専門学群":"体育",
    "芸術専門学群":"芸術", "情報メディア創成学類":"創成", "情報科学類":"情報",
    "工学システム学類":"工シス", "数学類":"数学", "生物学類":"生物", "生物資源学類":"資源",
    "地球学類":"地球", "物理学類":"物理", "化学類":"化学", "応用理工学類":"応理",
    "社会工学類":"社工", "知識情報・図書館学類":"知識",
}


def catalogs():
    common = defaultdict(dict)
    absent = set()
    for year in range(2023, 2027):
        entries = json.loads(Path(f"public/data/courses/tsukuba-{year}.json").read_text("utf8"))["courses"]
        if year == 2023:
            old = entries
        for item in entries:
            if re.search(str(year) + r"年度(は)?開講せず", norm(item["remarks"])):
                absent.add((str(year), item["course_number"]))
            name = item["course_name"]
            if name not in FRESHMAN:
                continue
            for dep, label in CLASSES.items():
                if re.match(label + r"(?:学類|類)?[0-9A-D]*(?:クラス)?対象", norm(item["remarks"])):
                    common[str(year), dep][item["course_number"]] = (name, item["credits"], "", [], "KdB対象指定")
    return old, common, absent


def explicit(reg, code, name):
    audit, major, year = reg["audit"], reg["major"], int(reg["year"])
    if audit == "social":
        if code in SOCIAL_INTRO:
            return (1, "必" if code in SOCIAL[major] else "選", "概論・基礎論")
        if code in SOCIAL_SEMINARS:
            return (1, "選", "最前線・チュートリアル")
        if code in ("BB11998", "BB11997", "BB11932", "BB11942"):
            return (0, "必" if major == "社会学主専攻" else "選", "社会学の卒論・演習・研究法")
        if code in ("BB29998", "BB31998", "BB48008") and major == "社会学主専攻":
            return (0, "選", "他主専攻BB2・BB3・BB4")
    if audit == "medicine":
        if code == "HB36193" and major == "新医学主専攻":
            return (0, "必", "新医学の研究室実習")
        if year == 2026 and code == "HB13232":
            return (1, "必", "学術英語")
        if year <= 2024 and code == "HB33312":
            return (1, "必", "TOEFL演習")
    if audit == "mast" and year >= 2025 and code == "GC12104":
        return (1, "必", "コンピュータリテラシー")
    if audit == "education" and code == "CB11062":
        return (1, "必", "教育インターンシップ実践演習")
    if audit == "psychology" and code == "CC21231":
        return (0, "必", "社会・集団・家族心理学")
    if audit == "physical-education" and year <= 2025 and code in ("W160361","W160371","W160381"):
        return (0, "必", "スポーツキャリア形成I〜III")
    if audit == "coins" and major == "ソフトウェアサイエンス主専攻" and code in ("GB26403","GB26503"):
        return (0, "必", "ソフトウェアサイエンス実験A・B")
    if audit == "earth" and year == 2023 and "学際" not in major and code.startswith(("EE2","EE3","EE4")):
        if "卒業" not in name and "英語" not in name:
            return (0, "選", "EE2・EE3・EE4")
    if audit == "biology" and re.match(r"EB(1[5-9]|[2-9]\d)", code):
        return (0, "選", "EB15〜99（注5の対象群）")
    if audit == "nursing" and name in ("医療経済学", "環境保健"):
        return (1, "選", name)
    if audit == "disability" and code in ("CE21918", "CE21928", "CE21948"):
        return (0, "必", "卒業研究I・II")
    if audit == "chemistry" and code == "FE14808":
        return (0, "必", "卒業研究14単位")
    if audit == "psychology" and code == "CC11293":
        return (1, "選", "心理学研究実習II")
    return None


def evidence(reg, columns, code, name, labels, ambiguous):
    audit, major = reg["audit"], reg["major"]
    fixed = explicit(reg, code, name)
    if fixed:
        return fixed
    if audit == "medicine" and code == "HB36193":
        return None
    if name in FRESHMAN:
        if any(c["section"] == 2 and c["kind"] == "必" and name in "".join(row[2] for row in c["items"])
               for c in columns):
            return (2, "必", name)
        return None
    if audit == "humanities":
        # The department must separately designate the individual courses.
        return None
    found = set()
    for col in columns:
        section, kind = col["section"], col["kind"]
        if kind not in ("必", "選") or section > 1:
            continue
        cells = [v[2] for v in col["items"]]
        if audit == "klis" and section == 0 and "実習" in name:
            if not name.startswith(major.removesuffix("主専攻")):
                continue
        if kind == "必" and len(name) >= 4 and not ambiguous and name in "".join(cells):
            # Detect split names only as a veto against generic prefix matching.
            if name not in cells:
                return None
        if not ambiguous and len(name) >= 3 and name in cells:
            found.add((section, kind, "名称:" + name))
    if len(found) == 1:
        return found.pop()
    if found or ambiguous or re.search("卒業|専門英語|専門語学|必修|特別研究|基礎セミナー|実[習験][AB]$", name):
        return None
    if audit == "education" and name in ("障害科学I", "障害科学II"):
        return None  # I or II, not both unconditionally
    if audit == "social" and code.startswith("BB3") and major == "政治学主専攻":
        if code.startswith(("BB31", "BB32")):
            return (0, "選", code[:4])
        return None
    if audit == "psychology" and code.startswith("CC") and "専門科目" in labels:
        return (0, "選", "注5 CC")
    if audit == "art" and code.startswith("YB") and "専門科目" in labels and not re.search(
            "領域|インターン|研究|特別演習", name):
        return (0, "選", "YB（必修指定を除く）")
    for col in columns:
        section = col["section"]
        if col["kind"] != "選" or section > 1 or audit not in ELECTIVES:
            continue
        text = "".join(v[2] for v in col["items"])
        for prefix in ELECTIVES[audit][section].split():
            if code.startswith(prefix) and prefix in text:
                if audit == "bioresources" and "学際" in major and prefix != "EG6":
                    continue
                if audit == "klis" and "実習" in name:
                    continue
                return (section, "選", "番号群:" + prefix)
    return None


def load(name):
    return json.loads((CACHE / name).read_text(encoding="utf8"))


def write(name, header, rows):
    with (BASE / name).open("w", encoding="utf8", newline="") as file:
        writer = csv.writer(file, delimiter="\t", lineterminator="\n")
        writer.writerow(header.split())
        writer.writerows(rows)


def prepare():
    columns, sections = load("columns.json"), load("sections.json")
    maps = {}
    expert = {}
    for doc in load("maps.json"):
        if doc["label"] == "学群教養教育":
            for r in doc["rows"]:
                if r["code"] == "1122502" and r["nameMatches"]:
                    expert[doc["year"]] = doc["path"], r
        if doc["path"] not in sections:
            continue
        grouped = defaultdict(list)
        for row, labels in zip(doc["rows"], sections[doc["path"]], strict=True):
            grouped[row["code"]].append((row, labels))
        maps[doc["year"], doc["label"]] = doc["path"], grouped
    routes = {(row["admissionYear"], row["department"], row["major"]): row for row in read_table("comparison.tsv")}
    kdb, common, absent = catalogs()
    records = []
    for reg in read_table("regulations.tsv"):
        year, department, major = reg["year"], reg["department"], reg["major"]
        route = routes[year, department, major]
        table = columns[year + ":" + reg["page"]]
        inputs = {}
        map_units = {}
        if route["mapYear"] == "outside":
            if year != "2023":
                raise ValueError(route)
            source = ""
            domain = DOMAINS[reg["audit"]]
            for entry in kdb:
                code, name = entry["course_number"], entry["course_name"]
                if (code.startswith(domain) or (domain == "BB" and code in SOCIAL_SEMINARS)
                        or (domain == "CE" and code in ("CC11231", "CC11241"))
                        or ("学際" in major and code.startswith(("EG6", "EG9")))):
                    inputs[code] = (name, entry["credits"], "", [], "KdB2023")
        else:
            source, grouped = maps[year, department]
            for code, listings in grouped.items():
                map_units[code] = sorted({r["creditsCandidate"] for r, _ in listings if r["creditsCandidate"]})
                pages = ",".join(str(p) for p in sorted({r["page"] for r, _ in listings}))
                labels = sorted({s for _, cells in listings for s in cells if s in SECTIONS})
                best = max((r for r, _ in listings), key=lambda r: r["nameMatches"])
                if best["kdb"]:
                    name, unit = best["kdb"]
                    provenance = "マップ+KdB" if best["nameMatches"] else "番号のみ一致"
                else:
                    name = next(iter(best["rightCells"]), "")
                    if (year, code) == ("2026", "8200403"):
                        name = "つくばロボットコンテスト2026"
                    if (year, code) == ("2022", "HB36183"):
                        name = "M6アドヴァンスト・エレクティヴズ"
                    unit = best["creditsCandidate"] or ""
                    provenance = "マップ候補"
                inputs[code] = (name, unit, pages, labels, provenance)
        for code, item in common[year, department].items():
            inputs.setdefault(code, item)
        if major == "日本芸術主専攻":
            expert_path, item = expert[year]
            inputs["1122502"] = (*item["kdb"], str(item["page"]), ["共通科目"], "教養マップ+KdB")
            map_units["1122502"] = [item["creditsCandidate"]]
        names = Counter(norm(item[0]) for item in inputs.values())
        for code, (name, unit, pages, labels, origin) in sorted(inputs.items()):
            title = norm(name)
            official = evidence(reg, table, code, title, labels, names[title] > 1)
            reason = ""
            if not official:
                if not table:
                    reason = "非定型表"
                elif names[title] > 1:
                    reason = "同名複数番号"
                else:
                    reason = "専攻・指定範囲または必選未確定"
            elif origin in ("番号のみ一致", "マップ候補") and not explicit(reg, code, title):
                reason = "名称照合未完"
            if origin == "マップ候補" and year != "2022":
                reason = "同年KdB未照合"
            if len(labels) > 1:
                reason = "マップ内複数区分"
            section, kind, basis = official or (None, "", "")
            if labels and official and SECTIONS[section] not in labels:
                reason = "マップと細則の区分差"
            candidates = map_units.get(code, [])
            if candidates and origin != "マップ候補" and any(float(v) != float(unit) for v in candidates):
                reason = "マップ単位候補とKdBの差"
            if (year, code) in absent:
                reason = "KdBに当年開講せずと明記"
            if code == "FE14908":
                reason = "卒業研究14単位とKdBの番号・単位の対応未確定"
            expected = ("compulsory" if kind == "必" else KEYS[section]) if official else ""
            path = expert_path if origin == "教養マップ+KdB" else source if pages else ""
            records.append([department, major, year, route["rule"], code, name, unit, origin,
                            path, pages, "|".join(labels), year+".pdf", reg["page"],
                            SECTIONS[section] if official else "", {"必":"必修","選":"選択"}.get(kind,""),
                            basis, year if path else "", year if origin != "マップ候補" else "",
                            "|".join(candidates), expected, reason])
    (CACHE/"official-categories.json").write_text(json.dumps(records, ensure_ascii=False), encoding="utf8")
    return records


def main():
    records = prepare()
    subprocess.run(["node", str(BASE/"categoryProbes.mjs")], check=True)
    actual = load("category-probes.json")
    outcomes = []
    totals = defaultdict(Counter)
    for row, (category, probe) in zip(records, actual, strict=True):
        reason = row.pop()
        if not category:
            reason = "試行入力不足"
        verdict = "判定不能" if reason else ("一致" if row[-1] == category else "不一致")
        totals[tuple(row[:4])][verdict] += 1
        outcomes.append(row + [category, probe, verdict, reason or "-"])
    header = ("department major admissionYear rule code name units courseSource mapPDF mapPages mapSection "
              "regulationPDF regulationPage officialSection obligation evidence mapYear kdbYear mapUnitCandidates "
              "expected actual probe verdict reason")
    if len(totals) != len(read_table("comparison.tsv")):
        raise ValueError("missing route")
    write("course-categories.tsv", header, outcomes)
    write("category-differences.tsv", header, (r for r in outcomes if r[-2] == "不一致"))
    write("category-summary.tsv", "department major admissionYear rule total 一致 不一致 判定不能",
          [(*key, sum(v.values()), v["一致"], v["不一致"], v["判定不能"]) for key, v in totals.items()])
    print(len(totals), len(records), Counter(r[-2] for r in outcomes))


if __name__ == "__main__":
    main()

"""Build the runtime allowlists from Phase 1 and synchronized requirement slots."""
import ast
import csv
import json
import unicodedata
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / "data"


def normalize(value):
    return "".join(unicodedata.normalize("NFKC", value).split())


def names(entries):
    for entry in entries:
        main, _, alternatives = entry.partition("//")
        if "::" not in main:
            yield main
        if alternatives:
            yield from ast.literal_eval(alternatives)


# Reviewed pairs supplement the mechanical join (see COMPULSORY.md).
# Class, graduation term, program or credit evidence required for multiple numbers.
REVIEWED = {
    "教育学主専攻": {"卒業研究": "CB21918 CB21928", "心理学概論": "CC11211"},
    "体育学主専攻": {"スポーツキャリア形成A": "W160361", "スポーツキャリア形成B": "W160381"},
    "医学主専攻": {"TOEFL演習": "HB33312 HB13222"},
    "新医学主専攻": {"TOEFL演習": "HB33312 HB13222", "研究室実習": "HB36193"},
    "社会学主専攻": {"卒業論文": "BB11998"},
    "比較文化主専攻": {"卒業論文": "AC70028 AC70038", "卒業論文演習": "AC70002 AC70012"},
    "日本語・日本文化主専攻": {"卒業論文": "AE10F18 AE10F28", "日本語・日本文化研究法": "AE51A21"},
    "国際関係学主専攻": {"卒業論文": "BC14908 BC14918"},
    "国際開発学主専攻": {"卒業論文": "BC14908 BC14918"},
    "障害科学主専攻": {"心理学統計法I": "CC11231", "心理学統計法II": "CC11241",
                  "卒業研究I": "CE21918", "卒業研究II": "CE21928 CE21948"},
    "医療科学主専攻": {"卒業研究": "HE39023", "医療科学概論": "HE35071"},
    "国際医療科学主専攻": {
        "医科学専門語学 I": "HE40061", "医科学専門語学 II": "HE40071",
        "医科学演習": "HE40102 HE40263", "研究演習": "HE40112 HE40272",
        "卒業研究": "HE40113 HE40273", "健幸医科学グループワーク": "HE41181",
    },
    "生物学主専攻": {"クラスセミナー": "EB10672", "生物学研究法": "EB14907", "卒業研究": "EB14908"},
    "日本芸術主専攻": {"Japan-Expertファーストイヤーセミナー": "1122502"},
}

# KdB remarks with class/transfer descriptions missed by Phase 1's simple pattern.
EXTRA_CLASSES = {
    "教育学類": ["1106102", "1227201"],
    "知識情報・図書館学類": ["1120102"],
    "医療科学類": ["1123102"],
    "医学類": ["1228211"],
    "看護学類": ["1228221"],
}


def read(file):
    return json.loads(file.read_text("utf8"))


def main():
    catalogs = {}
    by_title = defaultdict(set)
    humanities = defaultdict(set)
    closed = set()
    for year in range(2022, 2027):
        data = read(Path(f"public/data/courses/tsukuba-{year}.json"))
        for entry in data["courses"]:
            assert entry["academic_year"] == year
            code = entry["course_number"]
            title = normalize(entry["course_name"])
            catalogs[year, code] = title
            by_title[year, title, code[:2]].add(code)
            if f"{year}年度開講せず" in entry["remarks"]:
                closed.add((year, code))
            # Only the existing designated field candidates in audits/humanities.md.
            if year >= 2023 and code[:4] in ("AB62", "AB63", "AB71", "AB74", "AB75", "AB83",
                            "AB86", "AB91", "AB92", "AB93", "AB95"):
                suffixes = (("K38", "K48") if title.startswith("卒業論文(") else
                            ("K12", "K42") if title.endswith("研究-a") else
                            ("K22", "K32") if title.endswith("研究-b") else None)
                if suffixes and code[4:] in suffixes:
                    assert float(entry["credits"]) == (6 if suffixes[0] == "K38" else 2)
                    if code[4:] == suffixes[1]:
                        assert "卒業予定者" in entry["remarks"]
                    humanities[title].add(code)

    routes = {}
    slots = defaultdict(set)
    for path in sorted((HERE.parent / "compiled").glob("*/*/*.json")):
        snap = read(path)["snapshot"]
        key = (snap["department"]["label"], snap["major"]["label"], snap["admissionYear"])
        rule = snap["requirementId"]
        routes[key] = rule
        slots[rule].update(names(snap["requirement"]["courses"]["compulsory"]))

    candidates = defaultdict(set)
    classes = defaultdict(set)
    evidence = defaultdict(set)
    pages = defaultdict(set)
    with (HERE / "regulations.tsv").open(encoding="utf8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            year = int(row["year"])
            rule = routes[row["department"], row["major"], year]
            pages[rule].add(f'{year}.pdf p.{row["page"]}')
    for dep, codes in EXTRA_CLASSES.items():
        for year in range(2023, 2027):
            for code in codes:
                classes[dep, catalogs[year, code], year].add(code)
    with (HERE/"course-categories.tsv").open(encoding="utf8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            year = int(row["admissionYear"])
            dep, major = row["department"], row["major"]
            rule = routes[dep, major, year]
            code, title = row["code"], normalize(row["name"])
            if row["kdbYear"] != str(year) or catalogs.get((year, code)) != title:
                continue
            if row["courseSource"] == "KdB対象指定":
                classes[dep, title, year].add(code)
            elif row["obligation"] != "必修" or row["verdict"] == "判定不能":
                continue
            # No admission decision based on the Phase 1 actual category.
            if row["courseSource"] != "KdB対象指定":
                if len(by_title[year, title, code[:2]]) != 1:
                    continue
                if row["courseSource"] not in ("マップ+KdB", "KdB2023", "教養マップ+KdB"):
                    continue
            for name in slots[rule]:
                if dep == "国際総合学類" and name.startswith("国際学"):
                    continue  # map BC500xx vs KdB BC501xx
                if normalize(name) != title:
                    continue
                # Do not narrow previously accepted transition courses to one GA class.
                if name in ("プログラミング入門A", "プログラミング入門B") and code.startswith("GA"):
                    continue
                candidates[rule, name].add(code)
                page = row["regulationPDF"] + " p." + row["regulationPage"]
                if row["mapPages"]:
                    page += " / " + row["mapPDF"] + " p." + row["mapPages"]
                evidence[rule, name].add(page)

    result = {}
    log = []
    pending = []
    for rule in sorted(slots):
        cohorts = [k for k, value in routes.items() if value == rule]
        dep, major, _ = cohorts[0]
        assert all(k[:2] == (dep, major) for k in cohorts), rule
        route = [rule, dep, major, ",".join(str(k[2]) for k in cohorts)]
        ids, overrides = {}, defaultdict(dict)
        for name in sorted(slots[rule]):
            key = rule, name
            allowed = candidates[key]
            fixed = REVIEWED.get(major, {}).get(name)
            # 人間学群の別表第1。択一と両方必須の違いは要件の枠で区別する。
            if dep in ("教育学類", "心理学類", "障害科学類"):
                fixed = {"障害科学I": "CA10051", "障害科学II": "CA10061",
                         "教育基礎論": "CB11081", "学校の経営・制度・社会": "CB11091"}.get(name, fixed)
            if dep == "人文学類" and normalize(name) in humanities:
                fixed = " ".join(sorted(humanities[normalize(name)]))
            if dep == "生物資源学類" and normalize(name) in ("卒業研究I", "卒業研究II"):
                fixed = "EC51958 EC51978" if normalize(name) == "卒業研究I" else "EC51968 EC51988"
            if name in ("ファーストイヤーセミナー", "学問への誘い"):
                for year in range(2023, 2027):
                    allowed.update(classes[dep, normalize(name), year])
                if major == "日本芸術主専攻" and name == "学問への誘い":
                    allowed.add("1228721")
                evidence[key].update(pages[rule])
            if rule == "mast-25" and name == "プログラミング":
                fixed = "GC12701 GC12791"
            if dep == "生物資源学類" and name == "生物資源科学演習":
                fixed = "EC11212 EC11222 EC11232 EC11242 EC11252 EC11262"
            if fixed:
                allowed = set(fixed.split())
                evidence[key].update(pages[rule])
                evidence[key].add("COMPULSORY.md")
            elif len(allowed) > 1 and name not in ("ファーストイヤーセミナー", "学問への誘い"):
                # A number change alone is not an equivalence declaration.
                allowed = set()
            if not allowed:
                pending.append([*route, name, ",".join(sorted(candidates[key])),
                                " | ".join(sorted(pages[rule]))])
                continue
            if any(len(code) != 7 for code in allowed):
                raise ValueError(key)
            years = {}
            if dep == "医学類" and 2022 in [row[2] for row in cohorts] and name in ("ファーストイヤーセミナー", "学問への誘い"):
                # 2022.pdf pp.91–92、医学1〜6クラスと2年次編入者向けの学問への誘い。
                codes = ("1121102 1121202 1121302 1121402 1121502 1121602" if name == "ファーストイヤーセミナー"
                         else "1227671 1227681 1227691 1227701 1227711 1227721 1228211")
                years[2022] = codes.split()
                assert all(catalogs[2022, code] == name for code in years[2022])
            if name == "TOEFL演習":
                years[2022] = ["HB33312"]
            for year in range(2023, 2027):
                pool = classes.get((dep, normalize(name), year), allowed)
                if "1228721" in allowed:
                    pool = pool | {"1228721"}
                active = sorted(code for code in pool if catalogs.get((year, code)) == normalize(name)
                                and (year, code) not in closed)
                # Same numbers, different subjects under the 2026 transition.
                # Non-offering alone does not revoke an existing mandatory ID (e.g. GC12104).
                if (active or (dep == "体育専門学群" and name.startswith("スポーツキャリア形成"))
                        or (dep == "生物資源学類" and name.startswith("卒業研究"))):
                    years[year] = active
            if set().union(*years.values()) != allowed:
                raise ValueError((key, allowed, years))
            ids[name] = sorted(allowed)
            for year, active in years.items():
                if active != ids[name]:
                    overrides[year][name] = active
            log.append([*route, name,
                        ";".join(f"{y}={','.join(v)}" for y, v in years.items()),
                        " | ".join(sorted(evidence[key]))])
        if ids:
            result[rule] = {"compulsoryCourseIds": ids}
            if overrides:
                result[rule]["compulsoryCourseIdsByYear"] = dict(overrides)
    (DATA / "compulsoryIds.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    with (HERE / "compulsory.tsv").open("w", encoding="utf8", newline="") as f:
        writer = csv.writer(f, delimiter="\t", lineterminator="\n")
        writer.writerow(["rule","department","major","admissionYears","name","academicYearIds","evidence"])
        writer.writerows(log)
    with (HERE / "compulsory-pending.tsv").open("w", encoding="utf8", newline="") as f:
        writer = csv.writer(f, delimiter="\t", lineterminator="\n")
        writer.writerow(["rule", "department", "major", "admissionYears", "name",
                         "ambiguousCandidates", "regulations"])
        writer.writerows(pending)
    print(len(pending), "unresolved names (including alternatives)")
    print(len(routes), "routes,", len(result), "rules,", len(log), "slots")
    print("Unbound rules:", sorted(slots.keys() - result.keys()))


if __name__ == "__main__":
    main()

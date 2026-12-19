"""Generate the five-category selection index from the frozen Phase 1 evidence."""
import csv
import json
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def main():
    routes = {}
    admissions = defaultdict(set)
    for path in sorted((HERE.parent / "compiled").glob("*/*/*.json")):
        snap = read(path)["snapshot"]
        route = (snap["department"]["label"], snap["major"]["label"], snap["admissionYear"])
        rule = snap["requirementId"]
        routes[route] = rule  # includes the new disability-25 split
        admissions[rule].add(route)

    offerings = defaultdict(set)
    for year in range(2023, 2027):
        catalog = read(Path(f"public/data/courses/tsukuba-{year}.json"))
        for item in catalog["courses"]:
            assert item["academic_year"] == year
            if f"{year}年度開講せず" not in item["remarks"] and str(item["credits"]).replace(".", "", 1).isdigit():
                key = item["course_number"], item["course_name"], float(item["credits"])
                offerings[key].add(year)

    evidence = defaultdict(set)
    with (HERE / "course-categories.tsv").open(encoding="utf8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            if (row["verdict"] not in ("一致", "不一致") or row["obligation"] != "選択"
                    or row["expected"] not in ("specialized", "specializedFoundation")
                    or row["courseSource"] not in ("マップ+KdB", "KdB2023")
                    or not row["regulationPage"] or not row["kdbYear"]):
                continue
            route = row["department"], row["major"], int(row["admissionYear"])
            identity = row["code"], row["name"], float(row["units"])
            if int(row["kdbYear"]) not in offerings[identity]:
                continue
            evidence[routes[route], row["code"]].add((route, row["expected"], identity))

    # The runtime has a rule ID, not a separate admission year. Never union
    # courses from different cohorts sharing the same ID.
    grouped = defaultdict(lambda: defaultdict(list))
    names = []
    name_ids = {}
    for (rule, code), rows in sorted(evidence.items()):
        if {route for route, _, _ in rows} != admissions[rule]:
            continue
        values = {(category, identity) for _, category, identity in rows}
        if len(values) != 1:
            continue
        category, identity = values.pop()
        title = identity[1]
        if title not in name_ids:
            name_ids[title] = len(names)
            names.append(title)
        years = ",".join(map(str, sorted(offerings[identity])))
        grouped[rule][category, years].append([code, name_ids[title]])
    rules = {rule: [[category, years, entries] for (category, years), entries in groups.items()]
             for rule, groups in grouped.items()}
    dest = HERE.parents[1] / "data" / "selectionIds.json"
    with dest.open("w", encoding="utf8", newline="") as f:
        f.write('{"names":' + json.dumps(names, ensure_ascii=False) + ',\n"rules":{\n')
        f.write(",\n".join(json.dumps(k) + ":" + json.dumps(v, ensure_ascii=False)
                          for k, v in rules.items()))
        f.write("}}\n")
    print(len(rules), "rules,", sum(len(v) for groups in grouped.values() for v in groups.values()),
          "rule/code pairs,", sum(len(admissions[k]) for k in rules), "routes")


if __name__ == "__main__":
    main()

"""Python 3.10+, PyMuPDF. Run from repository root. Output is audit input only."""
import argparse
import csv
import hashlib
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

import fitz


def norm(value):
    return "".join(unicodedata.normalize("NFKC", value).split())


def extract_page(page, catalog):
    # Work in displayed PDF points, including landscape pages with /Rotate.
    lines = defaultdict(list)
    words = [(*tuple(fitz.Rect(w[:4]) * page.rotation_matrix), *w[4:])
             for w in page.get_text("words")]
    for word in words:
        lines[round((word[1] + word[3]) / 2)].append(word)
    for x, y, right, bottom, text, *_ in words:
        code = norm(text)
        if not re.fullmatch(r"[A-Z0-9]{7}", code) or not re.search("[0-9]", code):
            continue
        mid = round((y + bottom) / 2)
        tolerance = max(2, round((bottom - y) * .28))
        row = sorted(w for i in range(mid - tolerance, mid + tolerance + 1) for w in lines[i])
        cells = [w[4] for w in row if w[0] >= right - .5]
        number = next((i for i, v in enumerate(cells) if re.fullmatch(r"\d+\.\d+", v)), None)
        if number is None:
            number = next((i for i, v in enumerate(cells) if re.fullmatch(r"\d{1,2}", v)), None)
        name = "".join(cells[:number]).rstrip("○〇◎●△※") if number is not None else None
        if not name and code not in catalog:
            continue
        kdb = catalog.get(code)
        # Bilingual tables often wrap Japanese across two lines. Check contiguous
        # tokens in reading order, without treating the English column as a rename.
        if kdb:
            radius = max(2, round((bottom - y) * .85))
            nearby = [w for i in range(mid - radius, mid + radius + 1) for w in lines[i]
                      if right - .5 <= w[0] < x + 390]
            for width in (70, 100, 125, 150, 200, 250, 300, 390):
                tokens = [w[4] for w in nearby if w[0] < x + width]
                if any(norm("".join(tokens[:i])) == norm(kdb[0]) for i in range(1, len(tokens) + 1)):
                    name = kdb[0]
                    break
        yield dict(page=page.number + 1, xy=[round(x, 1), round(y, 1)], code=code,
                   nameCandidate=name, creditsCandidate=cells[number] if number is not None else None,
                   leftCells=[w[4] for w in row if w[2] <= x + .5], rightCells=cells[:6],
                   notes=[v for v in cells if re.search("主専攻|コース|必修|選択|除く|のみ", v)],
                   kdb=kdb, nameMatches=bool(kdb and name and norm(name) == norm(kdb[0])),
                   status="needs_review")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--sample", action="store_true")
    args = parser.parse_args()
    with (args.root / "manifest.csv").open(encoding="utf-8-sig") as source:
        sources = list(csv.DictReader(source))
    files = {p.relative_to(args.root).as_posix() for p in args.root.rglob("*") if p.suffix.lower() == ".pdf"}
    if files != {r["path"] for r in sources} or len(files) != len(sources):
        raise ValueError("PDF inventory differs from manifest")
    output = Path(".tmp/map-sample.json" if args.sample else ".tmp/maps.json")
    output.parent.mkdir(exist_ok=True)
    documents = []
    catalogs = {}
    for source in sources:
        year = int(source["year"])
        if args.sample and source["label"] not in ("社会学類", "医学類", "情報メディア創成学類"):
            continue
        if year not in catalogs:
            path = Path(f"public/data/courses/tsukuba-{year}.json")
            data = json.loads(path.read_text("utf8"))["courses"] if path.exists() else []
            catalogs[year] = {r["course_number"]: [r["course_name"], r["credits"]] for r in data
                              if r["academic_year"] == year}
        path = args.root / source["path"]
        with fitz.open(path) as pdf:
            if (hashlib.sha256(path.read_bytes()).hexdigest() != source["sha256"]
                    or len(pdf) != int(source["pages"]) or path.stat().st_size != int(source["bytes"])):
                raise ValueError(source["path"])
            rows = [item for page in pdf for item in extract_page(page, catalogs[year])]
            # Headings/notes are page evidence, not inferred course attributes.
            context = []
            for page in pdf:
                lines = page.get_text().splitlines()
                context.append(dict(page=page.number + 1, rotation=page.rotation,
                                    headings=[line for line in lines if re.search(
                                        "学群|学類|専攻|コース|科目区分|必修|選択|※|除く|限る|入学", line)]))
            documents.append(dict(**source, admissionYear=None, rows=rows, context=context))
            print(source["path"], len(rows), sum(r["nameMatches"] for r in rows))
    output.write_text(json.dumps(documents, ensure_ascii=False), encoding="utf8")


if __name__ == "__main__":
    main()

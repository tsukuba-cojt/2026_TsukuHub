"""Read only table geometry and regulation columns missing from extract.py's cache."""
import argparse
import csv
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

import fitz
from fontTools.ttLib import TTCollection

from extract import norm

BASE = Path(__file__).resolve().parent
CACHE = Path(".tmp")


def read_table(name):
    with (BASE / name).open(encoding="utf8") as stream:
        return list(csv.DictReader(stream, delimiter="\t"))


def mincho_maps(path):
    # The defective 2025 text layer stores the font's glyph IDs as Unicode.
    maps = {}
    for face in TTCollection(str(path)).fonts:
        name = face["name"].getDebugName(6)
        lookup = {face.getGlyphID(g): chr(cp) for cp, g in face.getBestCmap().items()}
        if "".join(lookup.get(ord(ch), "") for ch in "༞ᴗㄽᩥᚲಟ㑅ᢥ") != "卒業論文必修選択":
            raise ValueError("Unexpected font version")
        maps[name] = lookup
    return maps


def regulation_columns(page, fonts):
    # Only accept the repeated compulsory / elective / [free] layout.
    if page.mediabox.width < page.mediabox.height:
        page.set_rotation(90)
    spans = []
    for block in page.get_text("dict", flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                value = span["text"]
                if fonts and span["font"] in fonts:
                    mapping = fonts[span["font"]]
                    value = "".join(mapping.get(ord(ch), "?") if ch != " " else ch for ch in value)
                box = fitz.Rect(span["bbox"]) * page.rotation_matrix
                if norm(value):
                    spans.append((box.x0, box.y0, box.x1, box.y1, norm(value)))
    headers = sorted((x, y, s) for x, y, _, _, s in spans
                     if 58 < y < 165 and s in ("必", "選", "自", "単"))
    for _, top, letter in headers:
        if letter != "単":
            continue
        band = [(x, s) for x, y, s in headers if abs(y-top) < 9]
        pattern = re.search(r"(?:必単選単(?:自単)?){4}", "".join(s for _, s in band))
        if pattern:
            columns = band[pattern.start():pattern.end()]
            start = max((y2 for x, y, _, y2, s in spans
                         if top < y < top + 37 and s in ("数", "位数") and
                         any(abs(x-left) < 2 and tag == "単" for left, tag in columns)), default=0)
            if not start:
                continue
            end = min((y for _, y, _, _, s in spans if y > start and
                       (s.startswith("単位合計") or s.startswith("(注)"))), default=page.rect.height-35)
            result = []
            left = 0
            section = -1
            for pos in range(0, len(columns), 2):
                heading, kind = columns[pos]
                if kind == "必":
                    section += 1
                right = columns[pos+1][0]
                items = [(round(x, 1), round(y, 1), s) for x, y, x2, _, s in spans
                         if left < x < right and x2 <= right + 5 and start-1 <= y < end-1]
                result.append(dict(section=section, kind=kind, x=round(heading, 1),
                                   items=sorted(items, key=lambda item: item[1])))
                left = right + 6
            return result
    return []


def map_sections(page, rows):
    matrix = page.rotation_matrix
    edge = min(row["xy"][0] for row in rows)
    words = [(*tuple(fitz.Rect(w[:4]) * matrix), norm(w[4])) for w in page.get_text("words")]
    labels = [(x, y, right, bottom, word) for x, y, right, bottom, word in words
              if x < edge and word and re.search("[一-龥ぁ-んァ-ヶ]", word)]
    lines = [s["rect"] * matrix for s in page.get_drawings()]
    horizontal = [r for r in lines if r.height <= 3 and r.width > 10 and r.x0 < edge]
    vertical = [r for r in lines if r.width <= 3 and r.height > 10 and r.x0 < edge]
    cells = set()
    for x, y, right, bottom, word in labels:
        mid = (x + right) / 2
        cy = (y + bottom) / 2
        borders = [r.x0 for r in vertical if r.y0 <= cy <= r.y1]
        left = max((b for b in borders if b < mid), default=None)
        stop = min((b for b in borders if b > mid), default=None)
        if left is None or stop is None:
            continue
        bounds = [r.y0 for r in horizontal if r.x0 <= mid <= r.x1]
        # At a page break both vertical edges can stop without a horizontal stroke.
        for a in vertical:
            if a.x0 != left or not a.y0 <= cy <= a.y1:
                continue
            for b in vertical:
                if b.x0 == stop and b.y0 <= cy <= b.y1:
                    if abs(a.y1 - b.y1) < 2:
                        bounds.append(min(a.y1, b.y1))
                    if abs(a.y0 - b.y0) < 2:
                        bounds.append(max(a.y0, b.y0))
        upper = max((b for b in bounds if b < cy), default=None)
        lower = min((b for b in bounds if b > cy), default=None)
        if upper is None or lower is None:
            continue
        title = "".join(t for a, b, z, h, t in sorted(labels, key=lambda v: (v[1], v[0]))
                        if left < (a+z)/2 < stop and upper < (b+h)/2 < lower)
        if len(title) <= 55 and title:
            cells.add((left, upper, lower, title))
    return [[label for _, start, end, label in sorted(cells) if start < row["xy"][1] < end]
            for row in rows]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--font", type=Path, required=True)
    parser.add_argument("--columns-only", action="store_true")
    args = parser.parse_args()
    fonts = mincho_maps(args.font)
    pages = {}
    groups = defaultdict(set)
    for reg in read_table("regulations.tsv"):
        groups[reg["year"]].add(int(reg["page"]))
    for year, numbers in groups.items():
        with fitz.open(BASE.parent / (year + ".pdf")) as pdf:
            for page in sorted(numbers):
                source = pdf[page-1]
                encoded = year == "2025" and "༢" in source.get_text()
                pages[f"{year}:{page}"] = regulation_columns(source, fonts if encoded else {})
    (CACHE / "columns.json").write_text(json.dumps(pages, ensure_ascii=False), encoding="utf8")
    print("Regulation pages with standard layout", sum(bool(v) for v in pages.values()), "/", len(pages))
    if args.columns_only:
        return
    inventory = {row["file"]: row for row in read_table("sources.tsv")}
    targets = {r["department"] for r in read_table("comparison.tsv")}
    sections = {}
    for doc in json.loads((CACHE / "maps.json").read_text("utf8")):
        if doc["label"] not in targets:
            continue
        path = doc["path"]
        source = args.root / path
        if not doc["sha256"] == inventory[path]["sha256"] == hashlib.sha256(source.read_bytes()).hexdigest():
            raise ValueError(path)
        by_page = defaultdict(list)
        for item in doc["rows"]:
            by_page[item["page"]].append(item)
        with fitz.open(source) as pdf:
            sections[path] = [entry for page, rows in by_page.items()
                              for entry in map_sections(pdf[page-1], rows)]
    (CACHE / "sections.json").write_text(json.dumps(sections, ensure_ascii=False), encoding="utf8")


if __name__ == "__main__":
    main()

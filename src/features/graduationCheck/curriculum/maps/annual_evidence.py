"""Extract source facts only. Never read transcript probes or actual classifications."""
import argparse
import hashlib
import json
import os
import re
from functools import lru_cache
from pathlib import Path

import fitz
from sections import BASE, mincho_maps, read_table, regulation_columns
from extract import norm
from categoryReview import ELECTIVES


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


@lru_cache(None)
def humanities_courses(year, major):
    # 人文履修の手引、紙面14〜42頁。2025年度から紙面43頁に3学類の導入科目表。
    first, last = {"哲学主専攻": (14, 19), "史学主専攻": (20, 29),
                   "考古学・民俗学主専攻": (30, 33), "言語学主専攻": (34, 42)}[major]
    pages = list(range(first, last + 1))
    if year >= "2025":
        pages.append(43)
    courses = {}
    with fitz.open(BASE.parent / f"人文_履修の手引{year}.pdf") as guide:
        for printed in pages:
            number = printed + (2 if year >= "2025" else 3)
            page = guide[number - 1]
            if f"-{printed}-" not in norm(page.get_text()):
                raise ValueError((year, major, number))
            # 単位欄の右に標準履修年次の丸印がある同一行だけを採用する。
            words = page.get_text("words")
            for x, y, _, _, value, *_ in words:
                if not (221 < x < 350 and norm(value) in ("1", "2", "3", "4")):
                    continue
                line = sorted((a, norm(t)) for a, b, _, _, t, *_ in words if abs(b - y) < 2)
                if not any(x < a < x + 116 and t == "○" for a, t in line):
                    continue
                title = "".join(t for a, t in line if (50 if printed == 43 else 100) < a < x)
                if title and not re.search("卒業論文|研究-[ab]$", title):
                    courses.setdefault(title + "/" + norm(value), number)
    return courses


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--maps", default=os.getenv("TSUKUBA_MAPS"), type=Path)
    parser.add_argument("--font", default="C:/Windows/Fonts/msmincho.ttc", type=Path)
    args = parser.parse_args()
    if not args.maps:
        parser.error("Set TSUKUBA_MAPS or pass --maps")
    fonts = mincho_maps(args.font)
    fonts["MS-Mincho-90ms-RKSJ-H"] = fonts["MS-Mincho"]
    docs = {}
    for row in read_table("sources.tsv"):
        path = args.maps / row["file"]
        if digest(path) != row["sha256"]:
            raise ValueError(f"Update sources.tsv and re-audit {path}")
        with fitz.open(path) as pdf:
            if len(pdf) != int(row["pages"]):
                raise ValueError(path)
            if row["kind"] == "スタンダード":
                continue
            numbers = {}
            for page in pdf:
                for word in page.get_text("words"):
                    code = norm(word[4])
                    if re.fullmatch(r"[A-Z0-9]{7}", code) and re.search(r"\d", code):
                        numbers.setdefault(code, []).append(page.number + 1)
            docs[row["year"], row["label"]] = dict(file=row["file"], numbers=numbers)

    # The independent columns of the historical comparison are evidence.
    # Do not gate on verdict, actual, probe or an old transcript result.
    rows = {}
    for r in read_table("course-categories.tsv"):
        key = r["admissionYear"], r["department"], r["major"]
        if r["officialSection"] and r["evidence"] and r["obligation"]:
            rows.setdefault(key, []).append({k: r[k] for k in (
                "code", "name", "units", "obligation", "officialSection",
                "evidence", "regulationPage", "courseSource", "mapPDF", "mapPages")})

    for gy in ("2023", "2024", "2025", "2026"):
        page_idx = 22 if gy == "2026" else 23
        with fitz.open(BASE.parent / f"国際総合_履修ガイド{gy}.pdf") as guide:
            seminar = norm(guide[page_idx].get_text())
            if not all(term in seminar for term in ("BC13", "2科目", "計6単位", "独立論文")):
                raise ValueError(f"Check the {gy} BC13 guide")
    routes = []
    for reg in read_table("regulations.tsv"):
        y, dep, major = reg["year"], reg["department"], reg["major"]
        with fitz.open(BASE.parent / (y + ".pdf")) as pdf:
            page = pdf[int(reg["page"]) - 1]
            decoding = fonts if y == "2025" and ("༢" in page.get_text() or "ᇶ♏" in page.get_text()) else {}
            columns = regulation_columns(page, decoding)
            spans = []
            for block in page.get_text("dict", flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)["blocks"]:
                for line in block.get("lines", []):
                    for span in line["spans"]:
                        mapping = decoding.get(span["font"])
                        value = span["text"]
                        if mapping:
                            value = "".join(mapping.get(ord(c), "?") for c in value)
                        spans.append(norm(value))
            text = "".join(spans)
            if dep == "医学類" and "科目番号がA,Bで始まる" not in text:
                raise ValueError((y, major, "A/B"))
            routes.append(dict(reg=reg, text=text,
                               designated=humanities_courses(y, major) if reg["audit"] == "humanities" else {},
                               columns=[dict(section=c["section"], kind=c["kind"],
                                             text="".join(i[2] for i in c["items"])) for c in columns],
                               evidence=rows.get((y, dep, major), []),
                               departmentMap=docs.get((y, dep)), generalMap=docs[y, "学群教養教育"]))
    sources = {p.name: digest(p) for p in sorted(BASE.parent.glob("*.pdf"))}
    for name in ("sources.tsv", "course-categories.tsv", "regulations.tsv", "compulsory.tsv", "required-evidence.tsv"):
        sources[name] = hashlib.sha256((BASE / name).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    print(json.dumps(dict(sources=sources, routes=routes, prefixes=ELECTIVES,
                          required=read_table("compulsory.tsv"),
                          requiredEvidence=read_table("required-evidence.tsv")), ensure_ascii=False))


if __name__ == "__main__":
    main()

"""Extract source facts only. Never read transcript probes or actual classifications."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path

import fitz
from sections import BASE, mincho_maps, read_table, regulation_columns
from extract import norm
from categoryReview import ELECTIVES


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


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

    with fitz.open(BASE.parent / "国際総合_履修ガイド2026.pdf") as guide:
        seminar = norm(guide[22].get_text())
        if not all(term in seminar for term in ("BC13", "2科目", "計6単位", "独立論文")):
            raise ValueError("Check the 2026 BC13 guide")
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
                               columns=[dict(section=c["section"], kind=c["kind"],
                                             text="".join(i[2] for i in c["items"])) for c in columns],
                               evidence=rows.get((y, dep, major), []),
                               departmentMap=docs.get((y, dep)), generalMap=docs[y, "学群教養教育"]))
    sources = {p.name: digest(p) for p in sorted(BASE.parent.glob("*.pdf"))}
    for name in ("sources.tsv", "course-categories.tsv", "regulations.tsv", "compulsory.tsv"):
        sources[name] = hashlib.sha256((BASE / name).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    print(json.dumps(dict(sources=sources, routes=routes, prefixes=ELECTIVES,
                          required=read_table("compulsory.tsv")), ensure_ascii=False))


if __name__ == "__main__":
    main()

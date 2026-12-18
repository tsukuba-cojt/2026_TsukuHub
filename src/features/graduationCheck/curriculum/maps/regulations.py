"""Match numeric candidates to the existing audit-v1 page references."""
import csv
import hashlib
import re
import unicodedata
from pathlib import Path

import fitz

BASE = Path(__file__).resolve().parent
# PDF page numbers in audits/*.md, columns 2023, 2024, 2025, 2026.
# Major order is checked by label rather than by the order of generated snapshots.
TABLES = {
    "人文学類": ("humanities", "哲学 史学 考古学・民俗学 言語学", [4,4,5,5]),
    "比較文化学類": ("comparative-culture", "比較文化", [8,8,9,9]),
    "日本語・日本文化学類": ("japanese-culture", "日本語・日本文化", [9,9,10,10]),
    "社会学類": ("social", "社会学 法学 政治学 経済学", [17,18,19,19]),
    "国際総合学類": ("international", "国際関係学 国際開発学", [21,22,23,23]),
    "教育学類": ("education", "教育学", [34,35,36,35]),
    "心理学類": ("psychology", "心理学", [35,36,37,36]),
    "障害科学類": ("disability", "障害科学", [36,37,38,37]),
    "医学類": ("medicine", "医学 新医学", [93,94,95,95]),
    "看護学類": ("nursing", "看護師課程 保健師課程", [97,98,99,99]),
    "医療科学類": ("medical-science", "医療科学 国際医療科学", [100,101,102,102]),
    "体育専門学群": ("physical-education", "体育学", [109,110,111,111]),
    "芸術専門学群": ("art", "芸術学 日本芸術", [113,114,116,116]),
    "情報メディア創成学類": ("mast", "情報メディア創成", [86,87,88,88]),
    "情報科学類": ("coins", "ソフトウェアサイエンス 情報システム 知能情報メディア", [83,84,85,85]),
    "工学システム学類": ("esys", "知的・機能工学システム エネルギー・メカニクス", [69,70,71,70]),
    "数学類": ("math", "数学", [62,63,64,63]),
    "生物学類": ("biology", "生物学", [43,44,46,45]),
    "生物資源学類": ("bioresources", "生物資源科学 生命環境学際", [[44,49],[45,50],[47,49],[46,48]]),
    "地球学類": ("earth", "地球環境学 地球進化学 生命環境学際", [[46,47,50],[47,48,51],[50,51,52],[49,50,51]]),
    "物理学類": ("physics", "物理学", [63,64,65,64]),
    "化学類": ("chemistry", "化学", [64,65,66,65]),
    "応用理工学類": ("applied-science", "応用物理 電子・量子工学 物性工学 物質・分子工学", [65,66,67,66]),
    "社会工学類": ("policy-planning", "社会経済システム 経営工学 都市計画", [71,72,73,72]),
    "知識情報・図書館学類": ("klis", "知識科学 知識情報システム 情報資源経営", [[87,87,88],[88,88,89],[89,89,90],[89,89,90]]),
}


def main():
    with (BASE / "comparison.tsv").open(encoding="utf8") as source:
        routes = list(csv.DictReader(source, delimiter="\t"))
    sources = (BASE.parent / "officialSources.ts").read_text("utf8")
    output = ["year\tdepartment\tmajor\taudit\tpage\ttotalToken\tcompulsoryToken\tselectToken\trangeTokens\tstatus"]
    for year in range(2022, 2027):
        path = BASE.parent / f"{year}.pdf"
        if hashlib.sha256(path.read_bytes()).hexdigest() not in sources:
            raise ValueError(path.name)
        with fitz.open(path) as pdf:
            for route in routes:
                if int(route["admissionYear"]) != year:
                    continue
                department, major = route["department"], route["major"]
                audit, labels, pages = TABLES[department]
                index = labels.split().index(major.removesuffix("主専攻"))
                start = 91 if year == 2022 and audit == "medicine" else pages[year - 2023]
                page = start[index] if isinstance(start, list) else start + index
                raw = pdf[page - 1].get_text()
                # MS-Mincho digit CIDs on the 2025 tables. Compare rendered
                # pp.19,88,95,96 before interpreting these as numeric candidates.
                if year == 2025:
                    raw = raw.translate({19 + i: str(i) for i in range(10)})
                    raw = raw.replace("㹼", "~").replace("\x03", " ")
                    raw = raw.translate({ord("㻜") + i: str(i) for i in range(10)})
                    raw = raw.replace("䡚", "~").replace("㻌", " ").replace("㻚", ".")
                text = unicodedata.normalize("NFKC", raw)
                # Presence on the same page is not proof of a particular cell.
                tokens = set(text.split())
                if "0" + route["total"] in tokens:
                    tokens.add(route["total"])  # adjacent free-credit column in the PDF
                compact = re.sub(r"\s+", "", text).replace("〜", "~")
                numbers = [route[k] if route[k] in tokens else "?" for k in ("total", "compulsory", "select")]
                ranges = [v if v.replace("-", "~") in compact else "?" for v in route["groupRanges"].split("/")]
                output.append("\t".join([str(year), department, major, audit, str(page), *numbers,
                                         "/".join(ranges), "needs_review"]))
    (BASE / "regulations.tsv").write_text("\n".join(output) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()

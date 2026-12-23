import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Link, Missing } from "../annualLinks";

const load = (path: string) => JSON.parse(readFileSync(path + ".json", "utf8"));
const root = "public/data/graduation/links/";

test("情報学群の必修欄を開講年別に確認し、クラスや科目群の一部欠落も検出する", () => {
  for (const major of ["coins-ss", "coins-is", "coins-im", "mast", "klis-ksc", "klis-kis", "klis-irm"]) {
    const department = major.split("-")[0];
    for (let year = 2023; year <= 2026; year++) {
      const route = load(root + major + "-" + year);
      const { snapshot } = load("src/features/graduationCheck/curriculum/compiled/" +
        [year, department, major].join("/"));
      const names = snapshot.requirement.courses.compulsory.map((s: string) => s.split(/::|\/\//)[0]) as string[];
      for (let offering = year; offering <= 2026; offering++) {
        const ids: string[] = load(root + offering).ids;
        const blocks: [Link | Missing, number[]][] = route.years[offering].blocks;
        const sets = new Map(names.map(name => [name, new Set<string>()]));
        for (const [link, runs] of blocks) {
          if (typeof link === "string" || link.slot === undefined) continue;
          const codes = sets.get(names[link.slot])!;
          for (let i = 0; i < runs.length; i += 2) {
            for (let j = runs[i]; j <= runs[i + 1]; j++) codes.add(ids[j]);
          }
        }
        const context = route.snapshotId + "/" + offering;
        const pending: string[] = [];
        if (department === "klis" && year === 2026) pending.push("卒業論文（番号確認待ち）");
        if (major === "klis-kis" && offering === 2025) pending.push("専門英語B-2");
        if (major === "mast" && year === 2025 && offering === 2025) pending.push("コンピュータリテラシー");
        expect(names.filter(name => !sets.get(name)!.size), context).toEqual(pending);
        const check = (label: string, ...codes: string[]) =>
          expect(sets.get(label), context + " " + label).toEqual(new Set(codes));
        if (department === "coins") {
          check("線形代数A", "GA15211", "GA15221");
          check("線形代数B", "GB10234", "GB10244");
          check("微分積分A", "GA15311", "GA15321");
          check("微分積分B", "GB10444", "GB10454");
          check("情報数学A", "GA15111", "GA15121");
          check("データ構造とアルゴリズム実験", "GB11956", "GB11966");
          check("情報科学専門語学A", "GB19091", "GB19111");
          check("情報科学専門語学B", "GB19101", "GB19121");
          check("情報科学卒業研究A", "GB19948", "GB19988");
          check("情報科学卒業研究B", "GB19958", "GB19998");
        } else if (major === "mast") {
          check("情報メディア専門英語A", "GC42102", "GC42302");
          check("情報メディア専門英語B", "GC42202", "GC42402");
          check("情報メディア卒業研究A", "GC48708", "GC48808");
          check("情報メディア卒業研究B", "GC48608", "GC48908");
          check("情報数学A", "GA15131", "GA15121");
          check("線形代数A", "GA15231", "GA15241");
          check("微分積分A", "GA15331", "GA15321");
          check("プログラミング", offering === 2026 ? "GC12791" : "GC12701");
        } else {
          check("知識卒業研究A", "GE51118", "GE51128");
          check("知識卒業研究B", "GE51218", "GE51228");
          check("知識情報概論", "GA14111", "GA14121");
          check("アカデミックスキルズ", "GE12112", "GE12122", "GE12132", "GE12142");
          check("専門英語A1", "GE11612", "GE11632", "GE11642");
          check("専門英語A2", "GE11712", "GE11732", "GE11742");
          check("知識情報演習I", "GE11012", "GE11022");
          check("知識情報演習II", "GE11112", "GE11122");
          check("知識情報演習III", "GE11212", "GE11222");
          check("プログラミング入門A", "GA18232", "FH60474", "FH60484", "FH60494");
          check("プログラミング入門B", "GA18332", "FH60574", "FH60584", "FH60594");
        }
      }
    }
  }
});

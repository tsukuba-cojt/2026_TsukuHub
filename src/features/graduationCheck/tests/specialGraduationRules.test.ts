import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Choice, Link, Missing } from "../annualLinks";
import { allocateLinks, distribute } from "../allocateLinks";
import { checkGraduationWithCatalog } from "../checkGraduation";
import { resolveRequirementId, supportedDepartments } from "../data/supportedDepartments";
import { calculateGraduationProgress } from "../progress";
import type { Course, GradRequirement, SelectResult } from "../types";
import { course } from "./helpers";

function lookupLink(major: string, admission: number, code: string, offering = admission): Link | Missing | undefined {
  const root = "public/data/graduation/links/";
  const { ids } = JSON.parse(readFileSync(root + offering + ".json", "utf8"));
  const { years } = JSON.parse(readFileSync(root + major + "-" + admission + ".json", "utf8"));
  const pos = ids.indexOf(code);
  expect(pos, `${offering}:${code}`).toBeGreaterThanOrEqual(0);
  const blocks: [Link | Missing, number[]][] = years[offering].blocks;
  return blocks.find(([, runs]) => runs.some((from, i) => i % 2 === 0 && from <= pos && pos <= runs[i + 1]))?.[0];
}

const runWithLinks = (major: string, year: number, courses: Course[]) => {
  const dep = supportedDepartments.find((d) => d.majors.some((m) => m.key === major))!;
  const id = resolveRequirementId(dep.key, major, year)!;
  return checkGraduationWithCatalog(courses, id, "tsukuba", year);
};

describe("特殊卒業要件・同名別科目除外・配分順序非依存の検証", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(readFileSync("public" + url, "utf8"))));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("生物学類の科学コミュニケーションはI・II両方の修得を要求し、片方や特別事情開講では充足しない", async () => {
    const onlyI = await runWithLinks("biology", 2024, [course("EB13114", "科学コミュニケーションI", 1, "A", 2025)]);
    expect(onlyI.details.compulsoryResults[3]).toMatchObject({ passed: false });
    expect(onlyI.details.requirementItems.find((item) => item.id === "compulsory-3")?.isSatisfied).toBe(false);

    const duplicateI = await runWithLinks("biology", 2024, [
      course("EB13114", "科学コミュニケーションI", 1, "A", 2025),
      course("EB13214", "科学コミュニケーションI", 1, "A", 2025),
    ]);
    expect(duplicateI.details.compulsoryResults[3]).toMatchObject({ passed: false });
    expect(duplicateI.categories[0].earnedUnits).toBe(1);

    const both = await runWithLinks("biology", 2024, [
      course("EB13214", "科学コミュニケーションI", 1, "A", 2025),
      course("EB13224", "科学コミュニケーションII", 1, "A", 2025),
    ]);
    expect(both.details.compulsoryResults[3]).toMatchObject({ passed: true, earnedAlternative: true });
    expect(both.details.requirementItems.find((item) => item.id === "compulsory-3")?.isSatisfied).toBe(true);
    expect(both.categories[0].earnedUnits).toBe(2);

    const specialOnly = await runWithLinks("biology", 2024, [
      course("EB13724", "科学コミュニケーションI", 1, "A", 2025),
      course("EB13734", "科学コミュニケーションII", 1, "A", 2025),
    ]);
    expect(specialOnly.details.compulsoryResults[3].passed).toBe(false);
    expect(specialOnly.details.uncountedCourses.map((c) => c.id)).toEqual(["EB13724", "EB13734"]);
  });

  test("基礎生物学実験Iの別番号クラス重複では3単位を満たさず、I・II・III全構成科目で充足する", async () => {
    const dupLabI = await runWithLinks("biology", 2026, [
      course("EB10013", "基礎生物学実験I", 1, "A", 2026),
      course("EB10063", "基礎生物学実験I", 1, "A", 2026),
      course("EB10023", "基礎生物学実験II", 1, "A", 2026),
    ]);
    expect(dupLabI.details.compulsoryResults[17].passed).toBe(false);
    expect(dupLabI.categories[0].earnedUnits).toBe(2);

    const allThree = await runWithLinks("biology", 2026, [
      course("EB10013", "基礎生物学実験I", 1, "A", 2026),
      course("EB10023", "基礎生物学実験II", 1, "A", 2026),
      course("EB10033", "基礎生物学実験III", 1, "A", 2026),
    ]);
    expect(allThree.details.compulsoryResults[17].passed).toBe(true);
    expect(allThree.categories[0].earnedUnits).toBe(3);
  });

  test("科目名一致による異学類同名科目の混入、和暦・旧入学者限定、短期留学生・個別認定を区別する", () => {
    // 物理学類・化学類の専門選択に他学類の同名科目（応用理工FF、生物資源EC、生物EB）を混入させない
    expect(lookupLink("physics", 2026, "FF25001")).toBe("ambiguous");
    expect(lookupLink("physics", 2026, "FF25021")).toBe("ambiguous");
    expect(lookupLink("chem", 2026, "EC25031")).toBe("ambiguous");
    expect(lookupLink("chem", 2026, "EB15321")).toBe("ambiguous");

    // 生物資源学類の化学実験は自学類EC12163を専門基礎とし、化学類FE12143は関連枠、教職専用FE12153は除外
    expect(lookupLink("bioresources", 2025, "EC12163")).toMatchObject({ choices: [{ index: 1 }] });
    expect(lookupLink("bioresources", 2025, "FE12143")).toMatchObject({ choices: [{ index: 5 }] });
    expect(lookupLink("bioresources", 2025, "FE12153")).toBe("ambiguous");

    // 旧入学者限定（西暦・和暦）、短期留学生限定、留学生限定、個別認定開講
    expect(lookupLink("physics", 2023, "FH60611")).toBe("ambiguous");
    expect(lookupLink("physics", 2023, "GC11391")).toBe("ambiguous");
    expect(lookupLink("physics", 2024, "FCC2241", 2025)).toMatchObject({ choices: [{ index: 0 }] });
    expect(lookupLink("physics", 2025, "FCC2241", 2025)).toBe("ambiguous");
    expect(lookupLink("medical-science", 2023, "HE39003")).toBe("ambiguous");
    expect(lookupLink("international-medical-science", 2023, "HE39013")).toBe("ambiguous");
    expect(lookupLink("international-medical-science", 2024, "HE40011")).toBe("ambiguous");
    expect(lookupLink("bioresources", 2025, "EC00011")).toBe("ambiguous");
    expect(lookupLink("applied-physics", 2025, "FF00208")).toBe("ambiguous");
    // 「短期留学生の場合…」は一般正規生も履修可能なため誤除外しない
    expect(lookupLink("japanese-culture", 2024, "AE13H92")).toMatchObject({ choices: [{ index: 0 }] });

    // 医学類の専門基礎選択はマップ代表番号に加え、医学類・総合学域群クラス番号を含め他学類クラスを除外
    expect(lookupLink("medicine", 2025, "FCB1221")).toMatchObject({ choices: [{ index: 0 }] });
    expect(lookupLink("medicine", 2025, "FCB1231")).toMatchObject({ choices: [{ index: 0 }] });
    expect(lookupLink("medicine", 2025, "FCB1331")).toMatchObject({ choices: [{ index: 0 }] });
    expect(lookupLink("medicine", 2025, "FCB1211")).toBe("ambiguous");
  });

  test("2023〜2026年度公式資料から確定した必修・BC13 member・YBW2933除外を検証する", () => {
    // 国際総合学類2023〜2026のBC50111〜BC50141（国際学I〜IV）必修特定、および2023〜2025のBC13 member付与
    for (const year of [2023, 2024, 2025, 2026]) {
      expect(lookupLink("international-relations", year, "BC50111")).toMatchObject({ slot: 1, label: "国際学I" });
      expect(lookupLink("international-relations", year, "BC50121")).toMatchObject({ slot: 2, label: "国際学II" });
      expect(lookupLink("international-relations", year, "BC50131")).toMatchObject({ slot: 3, label: "国際学III" });
      expect(lookupLink("international-relations", year, "BC50141")).toMatchObject({ slot: 4, label: "国際学IV" });
      expect(lookupLink("international-relations", year, "BC13114")).toMatchObject({ choices: [{ index: 1 }], member: 0 });
    }
    // 障害科学・地球学際・医療科学・看護・体育・2023マップ確定分の必修特定
    expect(lookupLink("disability", 2023, "CA10161")).toMatchObject({ slot: 6 });
    expect(lookupLink("earth-interdisciplinary", 2026, "EG79188")).toMatchObject({ slot: 4, label: "論文作成" });
    expect(lookupLink("medical-science", 2025, "HE39033")).toMatchObject({ slot: 34, label: "臨床実習" });
    expect(lookupLink("medical-science", 2023, "HC21071")).toMatchObject({ slot: 38, label: "人体機能学" });
    expect(lookupLink("medical-science", 2025, "HE35081")).toMatchObject({ slot: 27, label: "検査機器学" });
    expect(lookupLink("nursing", 2025, "HE21021")).toMatchObject({ slot: 55, label: "微生物学" });
    expect(lookupLink("nursing", 2025, "HE21051")).toMatchObject({ slot: 60, label: "医療・生命科学とテクノロジー" });
    expect(lookupLink("public-health-nursing", 2026, "BB00301")).toMatchObject({ slot: 71, label: "日本国憲法" });
    expect(lookupLink("physical-education", 2026, "W160381")).toMatchObject({ slot: 5, label: "スポーツキャリア形成B" });
    expect(lookupLink("physical-education", 2023, "W170011")).toMatchObject({ slot: 2 });
    expect(lookupLink("physical-education", 2023, "W171012")).toMatchObject({ slot: 3 });
    expect(lookupLink("physical-education", 2023, "W171022")).toMatchObject({ slot: 3 });
    expect(lookupLink("physical-education", 2023, "W816011")).toMatchObject({ slot: 8 });
    expect(lookupLink("physical-education", 2023, "W992215")).toMatchObject({ slot: 12 });
    expect(lookupLink("psychology", 2023, "CC21918")).toMatchObject({ slot: 8 });
    expect(lookupLink("math", 2023, "FB13901")).toMatchObject({ slot: 1 });
    expect(lookupLink("math", 2023, "FB13501")).toMatchObject({ slot: 2 });
    expect(lookupLink("physics", 2023, "FCC2464")).toMatchObject({ slot: 4 });

    // YBW2933（インターンシップ(日本芸術)）は2022年度KdB備考空欄でも医学類一般選択枠から除外する
    expect(lookupLink("medicine", 2022, "YBW2933", 2022)).toBe("ambiguous");
    expect(lookupLink("new-medicine", 2022, "YBW2933", 2022)).toBe("ambiguous");
  });

  test("第6段階前半で修正した過剰分類8パターンを除外し、対象所属・重複防止注記は維持する", () => {
    // 1. 化学類の部分一致バグ（「比較文化学類」「日本語・日本文化学類」）修正と自学類履修不可（FE00031）
    expect(lookupLink("chem", 2026, "AC51582")).toBe("ambiguous");
    expect(lookupLink("chem", 2026, "AB84E12")).toBe("ambiguous");
    expect(lookupLink("chem", 2025, "AE13G91")).toBe("ambiguous");
    expect(lookupLink("chem", 2026, "FE00031")).toBe("ambiguous");
    expect(lookupLink("comparative-culture", 2026, "AC51582")).not.toBe("ambiguous");

    // 2. 芸術専門学群14領域限定科目の他学群流出排除（芸術学主専攻では維持）
    expect(lookupLink("humanities-philosophy", 2026, "YBA9047")).toBe("ambiguous");
    expect(lookupLink("physics", 2026, "YBD1202")).toBe("ambiguous");
    expect(lookupLink("art-studies", 2026, "YBA9047")).not.toBe("ambiguous");
    expect(lookupLink("art-studies", 2026, "YBD1202")).not.toBe("ambiguous");

    // 3. 体育専門学群2年生以上限定（他学群は除外、体育2年次開講は維持）
    expect(lookupLink("humanities-philosophy", 2026, "W150181")).toBe("ambiguous");
    expect(lookupLink("physics", 2026, "W890081")).toBe("ambiguous");
    expect(lookupLink("physical-education", 2025, "W150181", 2026)).not.toBe("ambiguous");

    // 4. 国際医療科学主専攻G30コース限定（他学群は除外、国際医療科学では維持）
    expect(lookupLink("humanities-philosophy", 2026, "HE40263")).toBe("ambiguous");
    expect(lookupLink("international-medical-science", 2026, "HE40263")).not.toBe("ambiguous");

    // 5. 英語プログラム学生限定（日本語課程は除外、生命環境学際では維持）
    expect(lookupLink("humanities-philosophy", 2026, "1290171")).toBe("ambiguous");
    expect(lookupLink("earth-interdisciplinary", 2026, "1290171")).not.toBe("ambiguous");

    // 6. 旧入学者必修・コース限定（FH60013, Y221023）
    expect(lookupLink("humanities-philosophy", 2023, "FH60013")).toBe("ambiguous");
    expect(lookupLink("humanities-philosophy", 2023, "Y221023")).toBe("ambiguous");

    // 7. 医学類編入・移行専用（HB32235）
    expect(lookupLink("humanities-philosophy", 2026, "HB32235")).toBe("ambiguous");

    // 8. 履修制限と卒業単位算入条件の区別：重複履修防止注記のみの一般科目は除外しない
    expect(lookupLink("physics", 2026, "FCC2444")).not.toBe("ambiguous");
  });

  test("複数選択候補の単位配分と必修overflowTagsで入力順序によらず有効算入単位を最大化する", () => {
    const choice = (index: number): Choice => ({ index, included: [], limits: [], counts: [], tracks: [] });
    // 小区分下限はいずれも0だが、枠0は上限2、枠1は上限6、グループ下限は6。
    const requirement: GradRequirement = {
      header: { department: "テスト", major: "テスト", enrollYear: 2026 },
      courses: {
        compulsory: ["体育::2"],
        overflowTags: ["体育"],
        compulsorySumUnit: 2,
        selectMinimumUnit: 7.5,
        select: [
          [[], 0, 2, false, "A枠（上限2）", 0],
          [[], 0, 6, false, "B枠（上限6）", 0],
          [["*体育"], 0, 4, false, "選択体育", 2],
        ],
        groups: [
          [0, 6, 8, "専門科目選択"],
          [2, 1.5, 4, "共通科目選択"],
        ],
      },
    };
    const fixedA = course("FIX1", "固定A", 2, "A", 2026);
    const flex1 = course("FLX1", "可変1", 2, "A", 2026);
    const flex2 = course("FLX2", "可変2", 2, "A", 2026);
    const peBig = course("PE15", "体育1.5", 1.5, "A", 2026);
    const pe1 = course("PE10A", "体育1A", 1, "A", 2026);
    const pe2 = course("PE10B", "体育1B", 1, "A", 2026);

    const linkByCourse = new Map<Course, Link>([
      [fixedA, { choices: [choice(0)] }],
      [flex1, { choices: [choice(0), choice(1)] }],
      [flex2, { choices: [choice(0), choice(1)] }],
      [peBig, { slot: 0, label: "体育", choices: [choice(2)] }],
      [pe1, { slot: 0, label: "体育", choices: [choice(2)] }],
      [pe2, { slot: 0, label: "体育", choices: [choice(2)] }],
    ]);
    const permutations = [
      [fixedA, flex1, flex2, peBig, pe1, pe2],
      [peBig, pe1, pe2, flex2, flex1, fixedA],
      [pe1, peBig, pe2, flex1, fixedA, flex2],
    ];
    for (const list of permutations) {
      const matches = new Map<Course, Link | Missing>(
        list.map((c) => [c, linkByCourse.get(c)!]),
      );
      const allocated = allocateLinks(matches, requirement);
      const progress = calculateGraduationProgress(
        requirement,
        allocated.compulsoryResults,
        allocated.selectResults,
        "five-category",
      );
      // 体育は1+1=2単位が必修へ、1.5単位が選択へ回り、可変2科目は上限6のB枠へ配分されて計9.5単位すべて活きる
      expect(progress.summary).toMatchObject({ earnedUnits: 9.5, isSatisfied: true });
    }

    // distribute単体（2引数呼び出し）でも小区分上限で溢れない配分を選択する
    const results: SelectResult[] = requirement.courses.select.slice(0, 2).map(
      ([codes, minimum, maximum, isExcludeRequirement, message, group]) => ({
        codes, minimum, maximum, isExcludeRequirement, message, group, courses: [], mapped: true,
      }),
    );
    const assigned = distribute(
      [
        { course: fixedA, choices: [choice(0)] },
        { course: flex1, choices: [choice(0), choice(1)] },
        { course: flex2, choices: [choice(0), choice(1)] },
      ],
      results,
    );
    expect(assigned.get(flex1)?.index).toBe(1);
    expect(assigned.get(flex2)?.index).toBe(1);
  });
});

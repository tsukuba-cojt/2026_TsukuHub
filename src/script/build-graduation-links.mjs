import { componentLinks } from "./component-links.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { commonCourseLinks } from "./common-course-links.mjs";
import { informationRequired } from "./information-required.mjs";

const root = "src/features/graduationCheck";
const output = "public/data/graduation/links";
const check = process.argv.includes("--check");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const hash = value => createHash("sha256").update(value).digest("hex");
const normalize = s => s.normalize("NFKC").replace(/\s/g, "");
const sources = JSON.parse(execFileSync(process.env.PYTHON || "python", [
  "-B", "-X", "utf8", root + "/curriculum/maps/annual_evidence.py",
  ...process.argv.slice(2).filter(arg => arg !== "--check"),
], { maxBuffer: 64 * 1024 * 1024 }));
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } });
const load = file => vite.ssrLoadModule("/" + root + "/" + file + ".ts");
const { courseCodeTypes: tags } = await load("data/courseCodeTypes");
const { supportedDepartments } = await load("data/supportedDepartments");
const { gradRequirementData } = await load("data/gradRequirementData");
const { gradRequirementData: runtimeDefinitions } = await load("data/requirementDefinitions");
const { serializeRequirement } = await load("requirementVersion");
const { categoryByGroup } = await load("requirementGroups");
const { matchesSelectRequirement } = await load("selectMatcher");
await vite.close();

const report = { schema: 1, sources: sources.sources, catalogs: {}, routes: {}, bytes: 0 };
const reviewedRequired = new Map();
for (const row of sources.requiredEvidence) {
  const key = row.route + "/" + row.offering;
  if (!reviewedRequired.has(key)) reviewedRequired.set(key, new Map());
  const index = reviewedRequired.get(key);
  assert(!index.has(row.id) && row.evidence && row.regulation, key + " " + row.id);
  index.set(row.id, row);
}
function save(path, payload, indent) {
  const data = JSON.stringify(payload, null, indent) + "\n";
  if (check) assert.equal(hash(readFileSync(path, "utf8").replaceAll("\r\n", "\n")), hash(data), path);
  else if (!existsSync(path) || readFileSync(path, "utf8").replaceAll("\r\n", "\n") !== data) writeFileSync(path, data);
  return Buffer.byteLength(data);
}
if (!check) mkdirSync(output, { recursive: true });
const assets = {};
const catalogs = new Map();
const titlesById = new Map();
for (const year of read(root + "/curriculum/compiled/manifest.json").years.map(x => x.admissionYear)) {
  const catalog = read("public/data/courses/tsukuba-" + year + ".json");
  const cross = read("public/data/graduation/tsukuba-" + year + "-cross-listings.json");
  assert.equal(cross.academic_year, year);
  assert.equal(cross.source_sha256, catalog.source_sha256);
  const equivalents = new Map(cross.groups.flatMap(group => group.map(id => [id, group])));
  const rows = catalog.courses.map(row => {
    const id = row.course_number;
    assert.equal(row.academic_year, year);
    assert(id && id === id.trim());
    return {
      id, name: row.course_name, title: normalize(row.course_name), units: Number(row.credits),
      equivalentCourseIds: equivalents.get(id), remarks: row.remarks, semester: row.semester,
      closed: row.remarks.includes(year + "年度開講せず")
    };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const ids = rows.map(c => c.id);
  assert.equal(new Set(ids).size, rows.length);
  const idSet = new Set(ids);
  assert.equal(equivalents.size, cross.groups.flat().length);
  for (const id of [...equivalents.keys(), ...Object.keys(cross.instruction_methods), ...cross.bioresources_core_courses])
    assert(idSet.has(id), year + "/" + id);
  const catalogHash = hash(JSON.stringify(catalog));
  assert.equal(cross.catalog_sha256, catalogHash, "Stale cross-listings for " + year);
  const crossHash = hash(JSON.stringify(cross));
  assets["tsukuba-" + year + "-cross-listings"] = crossHash;
  const version = hash(JSON.stringify({ catalogHash, crossHash, ids }));
  catalogs.set(year, { rows, version });
  // Distinguish a re-used number from a repeat of the same course across years.
  const revisions = {};
  for (const { id, title } of rows) {
    if (!titlesById.has(id)) titlesById.set(id, new Set());
    const titles = titlesById.get(id);
    titles.add(title);
    const revision = [...titles].indexOf(title);
    if (revision) revisions[id] = revision;
  }
  // 対象班・クラスは開講年度によって変わる。複数学類の指定を含む備考もある。
  const sectionsByCode = {};
  for (const { id, remarks } of rows) {
    const sections = remarks.normalize("NFKC").split(/[。.;；\n]/)
      .map(sentence => sentence.trim())
      .filter(sentence => /[0-9A-Z]\s*(?:班|クラス)/.test(sentence) ||
        (/^[1-6]/.test(id) && /[0-9]組|学籍番号末尾|編入|秋学期?入学|再履修生|履修許可者|(?:学類|学群|専攻|学生|総学|人文|比文|日日)対象|再履修者|帰国生徒|移行する学生/.test(sentence)) ||
        (/^6[145][0-3]/.test(id) && sentence.includes("対象")) ||
        (/^AB8[36]K/.test(id) && sentence.includes("卒業予定者")));
    if (sections.length) sectionsByCode[id] = [...new Set(sections)].join("。");
  }
  const dictionary = { schema: 2, year, version, ids, revisions, credits: rows.map(c => c.units), sectionsByCode };
  assets[year] = hash(JSON.stringify(dictionary));
  report.bytes += save(output + "/" + year + ".json", dictionary);
  report.catalogs[year] = {
    rows: rows.length, version, source: catalog.source_url, sha256: catalog.source_sha256,
    catalogHash, crossHash,
    skipped: catalog.skipped_row_count, warnings: catalog.parse_warning_count
  };
}

// A run is a list of positions in the exact annual dictionary, never a course-number interval.
function pushRun(runs, position) {
  if (runs.at(-1) === position - 1) runs[runs.length - 1] = position;
  else runs.push(position, position);
}
const starts = (id, codes = []) => codes.some(code => id.startsWith(code));
const hasTag = (id, tag) => starts(id, tags[tag].codes) && !starts(id, tags[tag].except);
const sections = ["専門科目", "専門基礎科目", "共通科目", "関連科目"];
const categories = ["specialized", "specializedFoundation", "common", "related"];
const general = {
  体育: "体育", 必修英語: "英語", 英語: "英語", 国語: "国語", 情報: "情報", 学士基盤科目: "学士基盤科目",
  外国語: "外国語", 芸術: "芸術", 初修外国語: "初修外国語"
};
const collegeByAudit = {
  humanities: "人文・文化学群",
  "comparative-culture": "人文・文化学群",
  "japanese-culture": "人文・文化学群",
  social: "社会・国際学群",
  international: "社会・国際学群",
  education: "人間学群",
  psychology: "人間学群",
  disability: "人間学群",
  biology: "生命環境学群",
  bioresources: "生命環境学群",
  earth: "生命環境学群",
  math: "理工学群",
  physics: "理工学群",
  chemistry: "理工学群",
  "applied-science": "理工学群",
  esys: "理工学群",
  "policy-planning": "理工学群",
  coins: "情報学群",
  mast: "情報学群",
  klis: "情報学群",
  medicine: "医学群",
  nursing: "医学群",
  "medical-science": "医学群",
  "physical-education": "体育専門学群",
  art: "芸術専門学群",
};

// 全学類共通で総合科目・必修英語等として扱い、選択欄へ配分しない番号。
const commonCompulsoryCodes = ["11", "1227", "1228", "31H", "31J", "31K", "31L"];
const isCommonCompulsory = (id, title) => starts(id, commonCompulsoryCodes) ||
  (hasTag(id, "情報") && /^(情報リテラシー|データサイエンス)/.test(title));
// 番号直接指定の例外ルールと根拠（年度更新時はここを確認）。
const directCodeRules = {
  // 教育学類の独立監査で誤検出と判定した1単位の教職科目。
  educationExcludedCodes: ["CB23481"],
  // 理工学群の選択欄・関連枠から除外するFA45系科目。
  scienceExcludedPrefixes: ["FA45"],
  // 物理・化学・地球・生物資源の専門基礎から除外する線形代数A（FF18系）。
  linearAlgebraAExcludedPrefixes: ["FF18"],
  // 生物学類EB62104・生物資源学類EC22101は医療科学類のHE36191/HE21021とは別科目。
  medicalScienceDistinctCodes: ["EB62104", "EC22101"],
  // 化学類対象の化学実験FE12143は生物資源学類の指定専門基礎（EC12163）とは別科目。
  bioresourcesExcludedFoundationCodes: ["FE12143"],
  // 医学類マップ代表番号FCB1201/FCB1301から振り分けられる医学類・総合学域群クラス番号。
  medicineFoundationClassCodes: ["FCB1221", "FCB1231", "FCB1331"],
  // 国際総合学類EDS選択枠に含めるBC51討論系科目。
  internationalDiscussionPattern: /^(BC513[1-4]4|BC515[78]4)$/,
  // 卒業論文・研究の名称でも正当な選択科目として扱う例外。
  graduationThesisAllowed: {
    "japanese-culture": /^AE10[DE]/,
    "comparative-culture": /^AC67/,
    // 応用理工のFFは取得単位を専門に算入する。備考の対象制限・算入禁止は先に判定する。
    "applied-science": /^FF/,
  },
};
function parseEraYear(token) {
  const match = token.match(/^(平成|令和)(元|\d+)$/);
  assert(match, token);
  return (match[1] === "平成" ? 1988 : 2018) + (match[2] === "元" ? 1 : Number(match[2]));
}
// 国際総合学類2023〜2026年度入学のBC13（2科目以上）の構成科目。
const internationalSeminars = ["国際学ゼミナールI", "国際学ゼミナールII", "独立論文"];
// Japan-Expert(学士)プログラムの備考・タイトル。空白除去後は「プログラム」「・」「コース名」「の」が連続する。
// 例: Japan-Expert(学士)プログラム生に限る / Japan-Expert(学士)プログラムヘルスケアコースの学生に限る /
//     Japan-Expert(学士)プログラム・ヘルスケアコース生対象 / Japan-Expertアグロノミスト養成コース生対象 /
//     Japan-Expert日本語教師養成コース学生に限る / Japan-Expert学生に限る / Japan-Expert学生対象
const japanExpertLimit = /Japan-Expert(?:[(（]学士[)）])?(?:プログラム)?・?(?:(日本語教師養成|アグロノミスト養成|ヘルスケア|日本芸術)コース)?の?(?:生|学生)(?:に限る|が受講できる|対象)/;
const japanExpertTitleCourse = /Japan-Expert[^(（]*[(（](日本語教師養成|アグロノミスト養成|ヘルスケア|日本芸術)コース[)）]/;

const hasExactMention = (text, term) => {
  if (!term) return false;
  // 全25学類中で部分文字列衝突するのは「化学類」⊂「比較文化学類」「日本語・日本文化学類」のみ。
  // 空白除去後の「対面心理学類生に限る」等を誤判定しないよう負後読みは最小限にする。
  if (term === "化学類") return /(?<!文)化学類/.test(text);
  return text.includes(term);
};
const artAreaLimit = /(?:美術史|芸術支援|洋画|版画|日本画|彫塑|書|工芸|総合造形|構成|ビジュアルデザイン|情報・プロダクトデザイン|環境デザイン|建築デザイン)領域の学生に限る/;

// 全25学類の選択科目で共通して適用する対象外フィルタ。
// 必修照合の後段で呼ぶため、必修の特定結果には影響しない。
// 対象外と判定した科目は、選択欄の候補であったかに関わらず ambiguous として記録される。
function isIneligibleForSelection(c, route, offering) {
  const { id, title } = c;
  const { audit, year, department, major } = route.reg;
  const college = collegeByAudit[audit];
  const isJapaneseArt = audit === "art" && major === "日本芸術主専攻";
  const isEnglishProgram = major === "生命環境学際主専攻" || major === "国際医療科学主専攻";
  const remarks = normalize(c.remarks);
  if (remarks.includes("西暦奇数年度開講") && offering % 2 === 0 ||
      remarks.includes("西暦偶数年度開講") && offering % 2 === 1) return true;
  if (/auditor/i.test(remarks)) return true;
  if (/外国人留学生のうち特別聴講学生(?:[(（]学群[)）])?が受講できる|特別聴講学生(?:[(（][^）)]*[)）])?のみ履修可/.test(remarks)) return true;
  // 日本芸術主専攻はJapan-Expert(学士)プログラム日本芸術コースの受入先のため、
  // コース指定なし・日本芸術コース限定の科目は対象外にしない。
  // YBW2933は2023〜2026年度KdBおよび2025年度芸術開設一覧でJE学生限定と確認済み（2022年度備考空欄の補完）。
  if (id === "YBW2933" && !isJapaneseArt) return true;
  const japanExpert = remarks.match(japanExpertLimit);
  if (japanExpert && !(isJapaneseArt && (!japanExpert[1] || japanExpert[1] === "日本芸術"))) return true;
  const jeTitleCourse = title.match(japanExpertTitleCourse);
  if (jeTitleCourse && !(isJapaneseArt && jeTitleCourse[1] === "日本芸術")) return true;
  if (/TG\+プログラム生限定|筑波トランスパシフィックプログラム」生に限る|留学等、特別な事情があると認められた学生のみ履修可/.test(remarks)) return true;
  if (/特別な事情があると認められた者が受講する場合に限り開講|学類長(?:または受け入れ教員)?が(?:特別に|履修を)認めた者に限る/.test(remarks)) return true;
  if (/編入学者に限る|編入学生及び総合学域群からの[^。.]*移行学生対象|教職免許取得目的の者対象/.test(remarks)) return true;
  if (/英語プログラム(?:の)?学生に限る/.test(remarks) && !isEnglishProgram) return true;
  if (artAreaLimit.test(remarks) && audit !== "art") return true;
  if (!remarks.includes("短期留学生の場合") && /短期留学生のみ対象|短期留学生に限る/.test(remarks)) return true;
  const admitYear = Number(year);
  const earlier = remarks.match(/(20\d\d)年度以前入学(?:者|の者|の[^。]{1,20})[^。]{0,18}に限る/);
  const later = remarks.match(/(20\d\d)年度以降入学(?:者|の者)に限る/);
  if (earlier && admitYear > Number(earlier[1]) || later && admitYear < Number(later[1])) return true;
  const legacyReq = remarks.match(/(?:選択)?必修科目[(（](20\d\d)年度以前入学者/);
  if (legacyReq && admitYear > Number(legacyReq[1])) return true;
  const legacyCode = remarks.match(/(20\d\d)年度以前の入学者は([A-Z0-9]{7})を[,、]?それ以外の学生は[A-Z0-9]{7}を履修/);
  if (legacyCode && id === legacyCode[2] && admitYear > Number(legacyCode[1])) return true;
  const eraRange = remarks.match(/(平成\d+|令和(?:元|\d+))年度(?:[~～〜]|から)(平成\d+|令和(?:元|\d+))年度入学者(?:用|対象|に限る)/);
  if (eraRange && (admitYear < parseEraYear(eraRange[1]) || admitYear > parseEraYear(eraRange[2]))) return true;
  const eraEarlier = remarks.match(/(平成\d+|令和(?:元|\d+))年度(?:入学者)?(?:以前|まで)(?:の)?(?:入学者|入学生|入学の[^。.]*?(?:学生|生))?(?:対象|用|に限る|が履修対象|向け|の学生を対象とする)/);
  if (eraEarlier && admitYear > parseEraYear(eraEarlier[1])) return true;
  const eraLater = remarks.match(/(平成\d+|令和(?:元|\d+))年度以降(?:の)?(?:入学者|入学生|入学の[^。.]*?(?:学生|生))?(?:対象|用|に限る|向け|のみ履修可)/);
  if (eraLater && admitYear < parseEraYear(eraLater[1])) return true;
  const eraExact = remarks.match(/(?<![~～〜から])(平成\d+|令和(?:元|\d+))年度入学者(?:対象|用|に限る)/);
  if (eraExact && admitYear !== parseEraYear(eraExact[1])) return true;
  if (remarks.includes("2019年度および2020年度入学生の必修科目") && admitYear > 2020) return true;
  if (/1年次(?:生)?は履修不可|1年次(?:生)?の履修は不可/.test(remarks) && offering === admitYear) return true;
  const migrated = remarks.match(/(20\d\d)年度以降入学(?:者|生)は[A-Z0-9]{7}を履修/);
  if (migrated && admitYear >= Number(migrated[1])) return true;
  const minimumYear = remarks.match(/([2-6])年次以上(?:の学生|の者)?(?:に限る|対象)/);
  if (minimumYear && offering - admitYear + 1 < Number(minimumYear[1])) return true;
  // SOC-02/03の指定番号だけ、他学類向けの登録条件に左右されず取得単位を算入する。
  if (audit === "esys" && (
    (id === "YBQ3831" && major === "エネルギー・メカニクス主専攻" && title === "建築設備計画演習" && c.units === 2) ||
    (offering >= 2025 && c.units === 3 && ((id === "GB26403" && title === "ソフトウェアサイエンス実験A") ||
      (id === "GB46403" && title === "知能情報メディア実験A")))
  )) return false;
  for (const sentence of remarks.split(/[。.\n]/)) {
    if (!remarks.includes("短期留学生の場合") && !sentence.includes("短期留学生") && /留学生に限る/.test(sentence)) return true;
    const majorLimit = sentence.match(/([一-龥ぁ-んァ-ヶ・／]+主専攻)(?:[^。.]*?)?(?:学生|生)に限る/);
    if (majorLimit && !majorLimit[1].includes(major)) return true;
    const deptLimit = sentence.match(/([^。.]*学類[^。.]*?)(?:の)?(?:正規)?(?:学生|生)に限る/);
    if (deptLimit && !deptLimit[1].includes("本学類") && !hasExactMention(deptLimit[1], department)) return true;
    const collegeLimit = sentence.match(/([^。.]*学群[^。.]*?)(?:の)?(?:([1-6])年生?(?:以上)?|正規)?(?:学生|生)?に限る/);
    if (collegeLimit && college && !hasExactMention(collegeLimit[1], college)) return true;
    if (collegeLimit && collegeLimit[2] && offering - admitYear + 1 < Number(collegeLimit[2])) return true;
    if (!remarks.includes("相談")) {
      const deptOnly = sentence.match(/([^。.]*学類[^。.]*?)(?:の)?(?:正規)?(?:学生|生)のみ(?:対象|受講可|履修可|履修可能)/);
      if (deptOnly && !hasExactMention(deptOnly[1], department)) return true;
      const collegeOnly = sentence.match(/([^。.]*学群[^。.]*?)(?:の)?(?:正規)?(?:学生|生|3学類生)のみ(?:対象|受講可|履修可|履修可能)/);
      if (collegeOnly && college && !hasExactMention(collegeOnly[1], college)) return true;
    }
    // 「○○学類生以外は履修不可」や重複履修防止注記（既修・修得済）は除外しない。
    if (hasExactMention(sentence, department) &&
        !sentence.includes(department + "生以外") && !sentence.includes(department + "の学生以外") &&
        !sentence.includes(department + "以外") &&
        !sentence.includes("学群コアカリキュラムとしては履修できない") &&
        !sentence.includes("が特別に認めた者以外は履修できない") &&
        !/修得(?:済|した)|履修済|取得(?:済|した)/.test(sentence) &&
        /履修不可|履修できない|受講できない|履修(?:は|を)認めない|卒業要件(?:には|に)?含まない|卒業要件とならない|卒業単位(?:には|に)?算入しない|卒業単位とならない/.test(sentence)) return true;
  }
  if (/卒業論文|卒業研究|卒業予備研究|特別研究|特別卒業研究|GraduationResearch/i.test(title) &&
      !directCodeRules.graduationThesisAllowed[audit]?.test(id)) return true;
  return false;
}

// 人文・文化学群の別表第1。入学年度ごとの番号群・除外・内数は
// compiled の select を使い、開講年の辞書にある番号にだけ展開する。
function cultureSelection(route, rules, offering) {
  const { audit, year } = route.reg;
  if (!["humanities", "comparative-culture", "japanese-culture"].includes(audit) ||
      !["2023", "2024", "2025", "2026"].includes(year)) return;
  const specialist = rules.filter(r => r.section < 2);
  const related = rules.filter(r => r.section === 3);
  return c => {
    const { id, title, units } = c;
    if (isIneligibleForSelection(c, route, offering)) return [];
    const remarks = normalize(c.remarks);
    const matches = specialist.filter(r => matchesSelectRequirement(c, r.rule));
    if (matches.length) {
      if (audit === "humanities") {
        // 学類長指定。各主専攻の手引き掲載行、番号、開講単位をすべて要求。
        const alias = id === "AB50E11" && title === "言語分析入門" && units === 1 && Number(year) >= 2025
          && offering >= 2025 && route.designated["言語分析学入門/1"];
        if (!(route.designated[title + "/" + units] || alias) || /卒業論文|研究-[ab]$/.test(title)) return [];
      }
      if (audit === "japanese-culture") {
        // AE56・53・54をAE5の一般枠と重ねない。必修・特別プログラムも除外。
        if (/^AE51|^AE10F/.test(id) || /Japan-Expert/i.test(remarks)) return [];
        if (/^AE10[DE]/.test(id) && units !== 3) return [];
        if (/^AE5[346]/.test(id)) return matches.filter(r => r.rule[0].includes(id.slice(0, 4)));
        if (/卒業論文|卒業研究/.test(title) && !/^AE10[DE]/.test(id)) return [];
      }
      if (audit === "comparative-culture" && id.startsWith("AC67") && units !== 1) return [];
      return matches;
    }
    if (/卒業論文|卒業研究|研究-[ab]$/.test(title) || /^(AC52|AE10|AE51)/.test(id)) return [];
    if (c.equivalentCourseIds?.some(code => specialist.some(r =>
      matchesSelectRequirement({ ...c, id: code }, r.rule)))) return [];
    // 比較文化の注9は学群開設の8・9系だけを確認済みの母集団とする。
    // 除外リストにない大学院科目や所属不明の番号に補集合を広げない。
    return related.filter(({ rule }) => (!rule[3] || (audit === "comparative-culture" &&
      /^[89]/.test(id))) && matchesSelectRequirement(c, rule));
  };
}

// 理工学群の別表第1。入学年度ごとの番号群・除外・内数は
// compiled の select を使い、開講年の辞書にある番号にだけ展開する。
function scienceSelection(route, rules, offering) {
  const { audit, year } = route.reg;
  if (!["math", "physics", "chemistry", "applied-science", "esys", "policy-planning"].includes(audit) ||
      !["2023", "2024", "2025", "2026"].includes(year)) return;
  const specialist = rules.filter(r => r.section < 2);
  const related = rules.filter(r => r.section === 3);
  return c => {
    const { id, title } = c;
    if (starts(id, directCodeRules.scienceExcludedPrefixes)) return [];
    if (isIneligibleForSelection(c, route, offering)) return [];
    if (audit === "math" && /^[1-6]/.test(id)) {
      if (isCommonCompulsory(id, title)) return [];
      return rules.filter(r => r.section === 2 && matchesSelectRequirement(c, r.rule));
    }
    let matches = specialist.filter(r => {
      if (r.section === 0 && audit === "physics" && !id.startsWith("FCC")) return false;
      if (r.section === 0 && audit === "chemistry" && !id.startsWith("FE")) return false;
      return matchesSelectRequirement(c, r.rule);
    });
    if (matches.length) {
      if ((audit === "physics" || audit === "chemistry") &&
          starts(id, directCodeRules.linearAlgebraAExcludedPrefixes)) return [];
      if (audit === "esys") {
        if (["GB26403", "GB46403"].includes(id))
          return matches.filter(r => r.rule[4] === "その他の専門科目");
        if (matches.length > 1) {
          const narrow = matches.filter(r => r.rule[1] > 0);
          if (narrow.length === 1 && matches.every(r => r.rule[2] === narrow[0].rule[2])) matches = narrow;
        }
        if (matches.length === 1 && matches[0].rule[1] === 0 &&
            /専門英語|専門実験|応用実験|基礎実験/.test(title)) return [];
      }
      return matches;
    }
    if (c.equivalentCourseIds?.some(code => specialist.some(r =>
      matchesSelectRequirement({ ...c, id: code }, r.rule)))) return [];
    // 補集合ルールの母集団は学群開設のA/B/C/E/F/G/H/W/Y系、または
    // excludeCodes で明示された再包含番号（数学・理科の教科指導法）に限定する。
    return related.filter(({ rule }) => {
      if (!rule[3]) return matchesSelectRequirement(c, rule);
      const inUniverse = /^[ABCEFGHWY]/.test(id) ||
        (rule[6]?.excludeCodes ?? []).some(code => id.startsWith(code));
      return inUniverse && matchesSelectRequirement(c, rule);
    });
  };
}

const remainingAudits = new Set([
  "biology", "bioresources", "earth",
  "social", "international",
  "education", "psychology", "disability",
  "nursing", "medical-science",
  "mast", "klis",
  "physical-education", "art",
]);

// 残る14学類（生命環境・社会国際・人間・医学群看護/医療科学・情報学群・体育・芸術）の
// 別表第1を年度別KdB辞書へ展開する。
function remainingSelection(route, rules, offering) {
  const { audit, year, major } = route.reg;
  if (!remainingAudits.has(audit) || !["2023", "2024", "2025", "2026"].includes(year)) return;
  const specialist = rules.filter(r => r.section < 2);
  const commonRules = rules.filter(r => r.section === 2);
  const related = rules.filter(r => r.section === 3);
  return c => {
    const { id, title } = c;
    if (audit === "education" && directCodeRules.educationExcludedCodes.includes(id)) return [];
    if (isIneligibleForSelection(c, route, offering)) return [];
    if (/^[1-6]/.test(id)) {
      if (audit === "biology" && year >= "2024" && id.startsWith("3")) {
        return related.filter(r => !r.rule[3] && matchesSelectRequirement(c, r.rule));
      }
      if (isCommonCompulsory(id, title)) return [];
      if (audit === "nursing" || audit === "medical-science") {
        return hasTag(id, "学士基盤科目")
          ? commonRules.filter(r => r.rule[0].includes("*学士基盤科目")) : [];
      }
      if (audit === "biology") {
        return hasTag(id, "学士基盤科目") || hasTag(id, "体育")
          ? commonRules.filter(r => matchesSelectRequirement(c, r.rule)) : [];
      }
      if (audit === "earth" && major === "生命環境学際主専攻") {
        return id.startsWith("1")
          ? commonRules.filter(r => r.rule[0].includes("*総合科目"))
          : commonRules.filter(r => !r.rule[0].includes("*総合科目") && matchesSelectRequirement(c, r.rule));
      }
      return commonRules.filter(r => matchesSelectRequirement(c, r.rule));
    }
    if (audit === "international" && directCodeRules.internationalDiscussionPattern.test(id)) {
      return specialist.filter(r => r.rule[0].includes("EDS"));
    }
    // 医療科学類・生物資源学類の同名別科目を専門・基礎から除外。
    let matches = audit === "medical-science" && directCodeRules.medicalScienceDistinctCodes.includes(id)
      ? [] : specialist.filter(r => {
        if (audit === "bioresources" && r.section === 1 &&
            directCodeRules.bioresourcesExcludedFoundationCodes.includes(id)) return false;
        return matchesSelectRequirement(c, r.rule);
      });
    if (matches.length) {
      if ((audit === "earth" || audit === "bioresources") &&
          starts(id, directCodeRules.linearAlgebraAExcludedPrefixes)) return [];
      if (audit === "earth" && matches.some(r => r.section === 0) && matches.some(r => r.section === 1)) {
        matches = matches.filter(r => r.section === 0);
      }
      if ((audit === "bioresources" || audit === "psychology") &&
          matches.some(r => r.section === 0) && matches.some(r => r.section === 1)) {
        matches = matches.filter(r => r.section === 1);
      }
      return matches;
    }
    if (c.equivalentCourseIds?.some(code => specialist.some(r =>
      matchesSelectRequirement({ ...c, id: code }, r.rule)))) return [];
    const universe = audit === "physical-education" ? /^[ABCEFGHVWY8]/ : /^[ABCEFGHVWY]/;
    return related.filter(({ rule }) => (!rule[3] || universe.test(id)) && matchesSelectRequirement(c, rule));
  };
}
function requiredSlots(def, rule, year) {
  const exact = new Map(), grouped = [], reserved = new Set();
  const register = (code, slot) => {
    const list = exact.get(code) ?? [];
    list.push(slot);
    exact.set(code, list);
  };
  def.compulsory.forEach((entry, i) => {
    const [main, other] = entry.split("//");
    const [name, units] = main.split("::");
    if (units && !other) {
      assert(tags[name], name);
      grouped.push({ i, name, units: Number(units) });
      return;
    }
    const names = other ? JSON.parse(other.replaceAll("'", '"')) : [];
    if (!units) names.push(name);
    for (const label of names) {
      reserved.add(normalize(label));
      const row = sources.required.find(r => r.rule === rule && r.name === label);
      const annual = row?.academicYearIds.split(";").find(pair => pair.startsWith(year + "="));
      const ids = annual?.split("=")[1].split(",") ?? def.compulsoryCourseIdsByYear?.[year]?.[label] ?? def.compulsoryCourseIds?.[label] ?? [];
      for (const code of ids) if (code) register(code, { i, label, verified: !!annual });
    }
  });
  return { exact, grouped, reserved };
}
function detail(def, index, c) {
  const options = def.select[index][6];
  const included = [], limits = [], tracks = [];
  options?.minimumIncludedUnits?.forEach((sub, i) => {
    if (sub.codes?.some(code => code.startsWith("*") ? hasTag(c.id, code.slice(1)) : c.id.startsWith(code)) ||
      sub.courseNames?.includes(c.name) || sub.courseIdSuffixes?.some(s => c.id.endsWith(s))) included.push(i);
  });
  options?.maximumIncludedCourses?.forEach((sub, i) => { if (starts(c.id, sub.codes)) limits.push(i) });
  def.studentCourseOptions?.forEach(track => { if (starts(c.id, track.codes)) tracks.push(track.key) });
  const counts = [];
  def.courseCountRequirements?.forEach((r, i) => { if (r.group === def.select[index][5] && starts(c.id, r.codes)) counts.push(i) });
  return { index, included, limits, tracks, counts };
}

function classifier(snapshot, route, year) {
  const def = snapshot.requirement.courses;
  const { text, reg, departmentMap, generalMap } = route;
  const category = categoryByGroup(snapshot.requirement);
  const { exact, grouped, reserved } = requiredSlots(def, snapshot.requirementId, year);
  const evidence = new Map();
  for (const r of route.evidence) {
    if (r.regulationPage !== reg.page) continue;
    if (reg.audit === "education" && directCodeRules.educationExcludedCodes.includes(r.code)) continue;
    const mapped = r.mapPDF === departmentMap?.file && departmentMap.numbers[r.code]?.some(p => r.mapPages.split(",").includes(String(p)));
    if (!(mapped || r.courseSource === "KdB2023" && reg.year === "2023")) continue;
    const rows = evidence.get(r.code) ?? [];
    rows.push(r);
    evidence.set(r.code, rows);
  }
  const column = (section, kind) => route.columns.find(col => col.section === section && col.kind === kind)?.text ?? "";
  const compText = route.columns.filter(col => col.kind === "必").map(col => col.text).join("|");
  const prefixes = (sources.prefixes[reg.audit] ?? []).map((codes, i) => codes.split(" ").filter(code =>
    code && new RegExp(code + "(?![A-Z0-9])").test(column(i, "選"))));
  const medicine = reg.audit === "medicine";
  const coins = reg.audit === "coins";
  const commonColumn = column(2, "選").replace(/\d/g, "");
  // 日本語・日本文化と工学システム（2025年度細則で確認）の学士基盤科目は列抽出で表記がずれる。
  let common = commonColumn;
  if (reg.audit === "japanese-culture" && text.includes("学士基盤科目")) {
    common = common.replace("(学士基盤)科目", "(学士基盤科目)");
  } else if (reg.audit === "esys" && reg.year === "2025" && text.includes("学士基盤科目")) {
    common = common.replace("学士基盤〜科目", "学士基盤科目");
  }
  const rules = def.select.map((rule, index) => {
    const cat = category.get(rule[5]);
    assert(cat && rule[1] >= 0 && rule[2] >= rule[1], snapshot.snapshotId);
    const section = categories.indexOf(cat);
    return { rule, index, cat, section };
  });
  const commonLink = commonCourseLinks(reg, year, grouped, (c, tag) =>
    isIneligibleForSelection(c, route, year) ? [] :
      rules.filter(({ section, rule }) => section === 2 && rule[0].includes(tag) && matchesSelectRequirement(c, rule))
      .map(r => detail(def, r.index, c)));
  const culture = cultureSelection(route, rules, year);
  const science = scienceSelection(route, rules, year);
  const remaining = remainingSelection(route, rules, year);
  const slotsByTitle = new Map(def.compulsory.map((entry, i) => [normalize(entry.split("//")[0]), i]));
  const replacements = def.compulsoryReplacements;
  const specialist = reg.audit === "esys" || reg.audit === "policy-planning";
  const specific = rules.filter(({ section, rule }) => section === 0 && !rule[4].startsWith("その他") &&
    rule[0].every(code => text.includes(code)));
  const nominal = reg.audit === "humanities" || reg.audit === "international";
  const relatedCodes = rules.filter(r => r.section === 3 && !r.rule[3] && r.rule[0].every(code => /^[A-Z]+[0-9]*$/.test(code)))
    .filter(r => text.replaceAll("、", ",").includes(r.rule[0].join(",")));
  const factsByCode = new Map(route.evidence.map(r => [r.code, r]));
  const rows = catalogs.get(year).rows;
  const information = informationRequired(snapshot, year, rows);
  const reviewed = reviewedRequired.get(snapshot.snapshotId + "/" + year) ?? new Map();
  const byId = new Map(rows.filter(course => reviewed.has(course.id)).map(course => [course.id, course]));
  const compulsoryMeta = def.compulsory.map(entry => {
    const [main, other] = entry.split("//");
    const parent = main.split("::")[0];
    const members = other ? JSON.parse(other.replaceAll("'", '"')) : [];
    const distinctMembers = main.includes("::") ? [...new Set(members.map(normalize))] : [];
    return { parent, allowedLabels: new Set([parent, ...members]), distinctMembers };
  });
  for (const [id, row] of reviewed) {
    const slot = Number(row.slot.split("-")[1]);
    const context = snapshot.snapshotId + "/" + year + " " + id;
    assert.equal(row.regulation, snapshot.admissionYear + ".pdf p." + reg.page, context);
    assert(compulsoryMeta[slot]?.allowedLabels.has(row.label), context);
    assert.equal(byId.get(id)?.title, normalize(row.title), context);
    assert.equal(byId.get(id)?.units, Number(row.units), context);
  }
  const medicalByName = new Map();
  if (medicine) for (const c of rows) {
    if (c.id.startsWith("HB") && !c.closed && departmentMap?.numbers[c.id]) {
      medicalByName.set(c.title, (medicalByName.get(c.title) ?? 0) + 1);
    }
  }
  const allowedTags = grouped.filter(t => general[t.name] || t.name === "比較文化第一専門外国語" ||
    tags[t.name].codes.every(code => code.length === 7));
  // 学群別の選択配分。番号の母集団が一致した最初の配分だけを使う。
  const selections = [
    [culture, id => /^[ABCEFGHWY89]/.test(id)],
    [science, id => /^[ABCEFGHWY89]/.test(id) || (reg.audit === "math" && /^[1-6]/.test(id))],
    [remaining, id => /^[1-6ABCEFGHVWY89]/.test(id)],
  ].filter(([select]) => select);
  // 国際総合学類2023〜2026年度のBC13は構成科目の番号(member)を付ける。3単位以外は保留。
  const withMember = (result, c) => {
    if (reg.audit !== "international" || !["2023", "2024", "2025", "2026"].includes(reg.year) || !c.id.startsWith("BC13")) return result;
    const member = internationalSeminars.indexOf(c.title);
    if (member < 0 || c.units !== 3) return "ambiguous";
    return { ...result, member };
  };
  const classifyBase = c => {
    const { id, title } = c;
    if (c.closed || !Number.isFinite(c.units) || c.units <= 0) return "excluded";
    if (/^[1-6]/.test(id)) {

      const link = commonLink(c);
      if (link) return link;
    }
    if (reg.audit === "comparative-culture" && id.startsWith("AC52") &&
        isIneligibleForSelection(c, route, year)) return "excluded";
    if (medicine && ["医療概論I-B", "医学の基礎B", "医科分子生物学", "医科生化学"].includes(title)) return "ambiguous";
    if (replacements?.year === year && [...replacements.ids, ...replacements.onlyIfNoneTaken].includes(id)) {
      if (!replacements.names.every(name => normalize(c.remarks).includes(normalize(name)))) return "ambiguous";
      const replace = replacements.names.map(name => def.compulsory.indexOf(name));
      assert(replace.every(i => i >= 0));
      return { replace, onlyIfNone: replacements.onlyIfNoneTaken.includes(id), choices: [] };
    }
    if (medicine && id === "YBW2933") return "excluded";
    const confirmedRequired = (name, extra = {}) => {
      const slot = compulsoryMeta.findIndex(r => r.parent === name);
      assert(slot >= 0, name);
      return { slot, label: name, choices: [], ...extra };
    };
    if (medicine && id === "HB35153" && c.units === 22 &&
        /^M5クリニカル・クラークシップ\(PhaseIB[,、]PhaseIIA\)$/.test(title)) {
      return confirmedRequired(def.compulsory.find(name => name.startsWith("M5クリニカル・クラークシップ")));
    }
    if (medicine && id === (year === 2022 ? "HB34113" : "HB34117") && title === "医療概論IV" && c.units === 2) {
      const splitWith = text.includes("医療概論IV1アドヴァンストコース1")
        ? def.compulsory.indexOf("アドヴァンストコース") : -1;
      return confirmedRequired(title, splitWith >= 0 ? {
        splitWith, notice: "医療概論IV 1単位とアドヴァンストコース1単位に換算しました。",
      } : {});
    }
    if (reg.audit === "chemistry" && id === "FE14808" && title === "卒業研究" && c.units === 14)
      return confirmedRequired("化学卒業研究");
    const facts = evidence.get(id) ?? [];
    const verified = facts.filter(r => normalize(r.name) === title && Number(r.units) === c.units);
    if (facts.length && !verified.length) return "ambiguous";
    const expected = new Set(verified.map(r => r.obligation === "必修" ? "compulsory" : categories[sections.indexOf(r.officialSection)]));
    if (expected.size > 1) return "conflict";
    const inMap = departmentMap?.numbers[id] || generalMap.numbers[id];
    const required = new Map();
    const confirmed = information.get(id);
    if (confirmed) required.set(confirmed.slot, confirmed.label);
    const row = reviewed.get(id);
    if (row) required.set(Number(row.slot.split("-")[1]), row.label);
    for (const { i, label, verified: annual } of exact.get(id) ?? []) {
      if (normalize(label) !== title) continue;
      // コースの一致は所属情報が得られる実行時に確認。手引の指定表と年別番号の両方を使う。
      if (annual && reg.audit === "humanities" && def.studentCourseOptions) {
        const track = def.studentCourseOptions.find(option => starts(id, option.codes));
        if (track) return { slot: i, label, courseKey: track.key, choices: [] };
      }
      if (annual && ["psychology", "disability", "education"].includes(reg.audit) &&
          /^(CA100[56]1|CB110[89]1)$/.test(id) && c.units === 2) required.set(i, label);
      if (expected.has("compulsory") || (annual && (compText.includes(title) || text.includes(title))) ||
        (inMap && compText.includes(title))) required.set(i, label);
    }
    const slot = slotsByTitle.get(title);
    if (slot !== undefined && text.includes(title) && (departmentMap?.numbers[id] ||
      (medicine && /^HB11(6[789]|7[012])2$/.test(id) && /医学類/.test(c.remarks)))) {
      const clinical = /^HB11(6[789]|7[012])2$/.test(id) && c.units === 1 && /[ABC]クラス/.test(c.remarks);
      const medical = medicine && (clinical || (medicalByName.get(title) === 1 &&
        /^HB[13]/.test(id) && !/平成30年度入学者対象/.test(c.remarks)));
      const classSection = coins && (/^GA15/.test(id) && /情報科学類生は[13]・[24]クラス/.test(c.remarks)
        || /^GB119[56]6$/.test(id) && /[13]・[24]クラス/.test(c.remarks));
      if (medical || classSection) required.set(slot, def.compulsory[slot].split("//")[0]);
    }
    for (const { i, name } of allowedTags) {
      if (!hasTag(id, name)) continue;
      // 比較文化の専門基礎必修はAC52。注4の所属班は成績から確定できない。
      if (name === "比較文化第一専門外国語") {
        if (compText.includes("AC52")) required.set(i, name);
        continue;
      }
      if ((name === "体育" && ((id.startsWith("21") && title.startsWith("基礎体育")) ||
        (id.startsWith("22") && title.startsWith("応用体育")))) ||
        (inMap && compText.includes(title) && !general[name])) required.set(i, name);
    }
    if (required.size && expected.size && !expected.has("compulsory")) return "conflict";
    if (required.size) {
      const [slot, label] = [...required][0];
      const overflow = def.overflowTags?.includes(label) ? rules.filter(({ rule }) =>
        !rule[3] && rule[0].includes("*" + label) && matchesSelectRequirement(c, rule)) : [];
      const distinct = compulsoryMeta[slot]?.distinctMembers ?? [];
      const alternative = ["教育科目", "障害科学"].includes(compulsoryMeta[slot]?.parent);
      const member = alternative ? 0 : distinct.length > 1 ? distinct.indexOf(title) : -1;
      return {
        ...(member >= 0 ? { member } : {}),
        ...(required.size > 1 ? { alternativeSlots: [...required.keys()].slice(1) } : {}),
        slot, label, choices: overflow.map(r => detail(def, r.index, c)),
      };
    }
    if (expected.has("compulsory") || reserved.has(title) || exact.has(id)) return "ambiguous";
    if (reg.audit === "mast" && !isIneligibleForSelection(c, route, year) && c.units === 2) {
      const basis = reg.year + ".pdf p." + reg.page;
      // 情報メディア創成の各年カリキュラムマップ p.2。改行・句読点の違いを固定番号で照合する。
      if (id === "GC27701" && title === "ACPC連携講座:ライブ・コンテンツ論" && departmentMap?.numbers[id]) {
        const rule = rules.find(r => r.section === 1 && r.rule[0].includes("GC2"));
        if (rule) return { choices: [detail(def, rule.index, c)], evidence: basis + " / カリキュラムマップ p.2" };
      }
      // p.4の専門選択GC54091とKdBで相互に同一授業とされたGB22621。
      // 履修番号のGB関連枠も候補として保持する。実行時の同一授業の重複除外を通す。
      if (id === "GB22621" && title === "情報可視化" && departmentMap?.numbers.GC54091 &&
          c.equivalentCourseIds?.includes("GC54091") &&
          rows.some(r => r.id === "GC54091" && !r.closed && r.units === c.units && r.title === title)) {
        const options = rules.filter(r => (r.section === 0 && r.rule[0].includes("GC5")) ||
          (r.section === 3 && !r.rule[3] && r.rule[0].includes("GB")));
        if (options.length === 2) return { choices: options.map(r => detail(def, r.index, c)),
          evidence: basis + " / カリキュラムマップ p.4 / KdB " + year + "（GC54091と同一）" };
      }
    }
    if (factsByCode.get(id)?.courseSource === "番号のみ一致") return "ambiguous";
    const selection = selections.find(([, inUniverse]) => inUniverse(id));
    if (selection) {
      // 母集団内でどの欄にも該当しない科目も ambiguous（unrelated にしない）。
      const selected = selection[0](c);
      const valid = selected.filter(x => !expected.size || expected.has(x.cat));
      if (!valid.length) return "ambiguous";
      return withMember({ choices: valid.map(x => detail(def, x.index, c)) }, c);
    }
    let choices = [];
    let candidate = false;
    for (const { rule, index, cat, section } of rules) {
      if (!matchesSelectRequirement(c, rule)) continue;
      // Negative catch-alls require evidence of the universe of eligible courses.
      if (rule[3]) {
        // 情報科学類 別表第1・注7。母集団は学群の番号に限定。
        if (coins && section === 3 && /^[ABCEFGHWY]/.test(id) && text.includes("以外の科目") &&
          !starts(id, ["GA", "GB", "GC", "GE"]) && !c.equivalentCourseIds?.some(x => x.startsWith("GB"))) choices.push(index);
        continue;
      }
      candidate = true;
      if (expected.size && !expected.has(cat)) continue;
      let ok = expected.has(cat);
      if (section < 2 && starts(id, prefixes[section]) && !/卒業|特別研究|専門語学|専門英語|実験[AB]$/.test(title) &&
        !reg.major.includes("学際") && !["social", "international", "esys", "policy-planning"].includes(reg.audit)) ok = true;
      if (reg.audit === "biology" && section === 0 && /^EB(1[5-9]|[2-9]\d)/.test(id) && text.includes("EB")) ok = true;
      if (specialist && section === 0 && specific.some(r => r.index === index) &&
        !/卒業研究|専門英語|専門実験|応用実験/.test(title)) ok = true;
      if (nominal && section === 3 && relatedCodes.some(r => r.index === index) &&
        !rules.some(r => r.section < 2 && matchesSelectRequirement(c, r.rule))) ok = true;
      if (reg.audit === "international" && id.startsWith("BC13") && text.includes("BC13") && c.units === 3 &&
        internationalSeminars.includes(title)) ok = true;
      if (section === 2) ok = rule[0].some(code => code.startsWith("*") && common.includes(general[code.slice(1)]) && hasTag(id, code.slice(1)));
      if (reg.audit === "biology" && section === 2 && text.includes("総合科目") &&
        (hasTag(id, "学士基盤科目") || hasTag(id, "体育"))) ok = true;
      // 情報特別演習I・II、情報科学特別演習は別表の明示番号。GB1の除外と対にする。
      if (coins && section === 0 && rule[0].includes(id) && /^GB133[123]2$/.test(id) && c.units === 2) ok = true;
      if (coins && section === 1 && /^(GB1|GA1)/.test(id) && column(1, "選").includes(id.slice(0, 3))) ok = true;
      if (coins && section === 3 && column(3, "選").includes("GC") && column(3, "選").includes("GE")) ok = true;
      if (medicine) {
        if (section === 1) ok = (!!departmentMap?.numbers[id] ||
          (directCodeRules.medicineFoundationClassCodes.includes(id) && /医学類|総合学域群/.test(c.remarks))) &&
          text.includes(title) && !title.includes("医科生化学");
        if (section === 2) ok = text.includes("学士基盤科目") && hasTag(id, "学士基盤科目");
        if (section === 3) {
          if (id.startsWith("HB")) ok = id.startsWith("HB21") && !!departmentMap?.numbers[id] && !text.includes(title);
          else ok = /^[ABCEFGHWY]/.test(id) && !c.equivalentCourseIds?.some(x => x.startsWith("HB")) && !/医科生化学|^(力学1|電磁気学1|生物学I|生物学II|化学2|化学3)$/.test(title);
        }
      }
      if (ok) choices.push(index);
    }
    // 日日の総合科目は固定1単位を優先し、残りは0〜10単位の合同枠へ。
    if (reg.audit === "japanese-culture" && choices.length === 2 &&
        choices.every(i => rules[i].section === 2 && rules[i].rule[0].includes("*学士基盤科目"))) {
      if (isIneligibleForSelection(c, route, year)) return "ambiguous";
      return { choices: choices.map(i => detail(def, i, c)) };
    }
    // 「上記以外」および同一群で下限0・上限同一の広い枠は指定枠を優先できる。
    if (specialist && choices.length > 1 && choices.every(i => rules[i].section === 0)) {
      const narrow = choices.filter(i => rules[i].rule[1] > 0);
      if (narrow.length === 1 && choices.every(i => rules[i].rule[2] === rules[narrow[0]].rule[2])) choices = narrow;
    }
    if (!choices.length) return candidate || expected.size ? "ambiguous" : "unrelated";
    if (isIneligibleForSelection(c, route, year)) return "ambiguous";
    return withMember({ choices: choices.map(i => detail(def, i, c)) }, c);
  };
  return componentLinks(reg, year, def, classifyBase);
}

for (const dep of supportedDepartments) for (const major of dep.majors) for (const entry of major.requirements) {
  for (const year of entry.admissionYears) {
    const { snapshot } = read(root + "/curriculum/compiled/" + year + "/" + dep.key + "/" + major.key + ".json");
    const { snapshotId, requirementId, requirement } = snapshot;
    assert.equal(snapshotId, dep.key + "/" + major.key + "/" + year);
    assert.equal(requirementId, entry.requirementId);
    assert.deepEqual(requirement.courses, JSON.parse(JSON.stringify(gradRequirementData[requirementId].courses)));
    const route = sources.routes.find(({ reg }) => reg.year == year && reg.department === dep.label && reg.major === major.label);
    assert(route, snapshotId);
    const def = requirement.courses;
    const groups = categoryByGroup(requirement);
    const { reg } = route;
    const issues = [...snapshot.review.blockingIssues];
    if (!route.departmentMap) issues.push("専用マップなし");
    if (!route.columns.length) issues.push("細則の列分離不可");
    const mismatches = [];
    for (const [i, value] of reg.rangeTokens.split("/").entries()) {
      if (!/^\d+(?:\.\d+)?-\d+(?:\.\d+)?$/.test(value)) continue;
      const groupsForCategory = def.groups.filter(([group]) => groups.get(group) === categories[i]);
      const range = [1, 2].map(index => groupsForCategory.reduce((sum, g) => sum + g[index], 0)).join("-");
      if (range !== value) mismatches.push(categories[i] + " " + range + " / PDF " + value);
    }
    for (const [key, value] of Object.entries({
      totalToken: def.compulsorySumUnit + def.selectMinimumUnit,
      compulsoryToken: def.compulsorySumUnit, selectToken: def.selectMinimumUnit
    })) {
      if (/^\d+(?:\.\d+)?$/.test(reg[key]) && Number(reg[key]) !== value) mismatches.push(key);
    }
    if (mismatches.length) issues.push("細則との不一致 " + mismatches.join(","));
    const stats = report.routes[snapshotId] = {
      requirementId, sha256: snapshot.snapshotSha256, page: reg.page,
      map: route.departmentMap?.file, commonMap: route.generalMap.file, review: snapshot.review.status, issues,
      conditions: reg.rangeTokens, totals: [reg.compulsoryToken, reg.selectToken, reg.totalToken],
      categories: Object.fromEntries(["compulsory", ...categories].map(k => [k, 0])),
      required: def.compulsory.map(() => 0), select: def.select.map(() => 0), years: {}, conflicts: {}
    };
    if (reg.audit === "medicine") issues.push("総合学域群移行者の※印・単位差の個別確認");
    if (def.select.some(rule => rule[3]) && reg.audit !== "coins") issues.push("否定条件の対象範囲未確認");
    const biologyCorrectionPending = dep.key === "biology" && year === 2024;
    if (biologyCorrectionPending) issues.push("2024年度履修細則2026/10/29訂正版 p.44・49 の専門選択を要反映");
    const data = {
      schema: 2, snapshotId, requirementId, auditStatus: snapshot.review.status, issues,
      requirementSha256: hash(serializeRequirement(runtimeDefinitions[requirementId])),
      review: !snapshot.publishable || issues.length > 0, years: {},
    };
    const replacementSlots = new Set();
    if (reg.audit === "medicine") {
      stats.conditionalRequired = def.compulsory.flatMap((name, i) =>
        ["医療概論I-B", "医学の基礎B", "医科分子生物学"].includes(name) ? [i] : []);
      data.conditionalRequired = stats.conditionalRequired;
    }
    if (reg.audit === "international" && year >= 2023 && year <= 2026) {
      const index = def.select.findIndex(rule => rule[0].includes("BC13"));
      assert(index >= 0 && def.select[index][1] === 6);
      data.minimumCourses = { [index]: 2 };
      stats.courseCount = { index, minimum: 2, source: `国際総合_履修ガイド${year}.pdf`, page: year === 2026 ? 23 : 24 };
    }
    for (const [offering, { rows, version }] of catalogs) {
      if (offering < year) continue;
      const classify = classifier(snapshot, route, offering);
      const blocks = new Map();
      const counts = stats.years[offering] = { examined: rows.length, confirmed: 0, links: 0, ambiguous: 0, conflict: 0, excluded: 0, unrelated: 0 };
      rows.forEach((c, pos) => {
        const result = classify(c);
        if (typeof result === "string") {
          counts[result]++;
          if (result === "conflict") (stats.conflicts[offering] ??= []).push(c.id);
          if (result === "unrelated") return;
        } else {
          counts.confirmed++;
          if (result.replace) {
            for (const index of result.replace) replacementSlots.add(index);
            stats.categories.compulsory++;
            counts.links += result.replace.length;
          } else if (result.slot !== undefined) {
            assert(def.compulsory[result.slot]);
            stats.required[result.slot]++;
            if (result.splitWith !== undefined) {
              assert(def.compulsory[result.splitWith]);
              stats.required[result.splitWith]++;
              counts.links++;
            }
            for (const slot of result.alternativeSlots ?? []) {
              assert(def.compulsory[slot]);
              stats.required[slot]++;
              counts.links++;
            }
            stats.categories.compulsory++;
            counts.links++;
          } else stats.categories[groups.get(def.select[result.choices[0].index][5])]++;
          for (const { index, included, limits, counts: countIndexes } of result.choices) {
            for (const i of included) assert(def.select[index][6].minimumIncludedUnits[i]);
            for (const i of limits) assert(def.select[index][6].maximumIncludedCourses[i]);
            for (const i of countIndexes) assert(def.courseCountRequirements[i]);
            assert(def.select[index]);
            stats.select[index]++;
            counts.links++;
          }
        }
        const key = JSON.stringify(result);
        if (!blocks.has(key)) blocks.set(key, [result, []]);
        pushRun(blocks.get(key)[1], pos);
      });
      assert(counts.links >= counts.confirmed);
      assert.equal(counts.examined, counts.confirmed + counts.ambiguous + counts.conflict + counts.excluded + counts.unrelated);
      data.years[offering] = { version, blocks: [...blocks.values()] };
    }
    assert.equal(Object.values(stats.categories).reduce((a, b) => a + b, 0),
      Object.values(stats.years).reduce((s, counts) => s + counts.confirmed, 0));
    stats.missingRequired = stats.required.flatMap((n, i) => n ? [] : [def.compulsory[i]]);
    stats.emptySelect = stats.select.flatMap((n, i) => n ? [] : [def.select[i][4]]);
    data.reviewRequirementIds = [
      ...stats.required.flatMap((n, i) => n || replacementSlots.has(i) ? [] : [`compulsory-${i}`]),
      ...stats.select.flatMap((n, i) => {
        const [, minimum, , , , group, options] = def.select[i];
        const missing = !n && (minimum > 0 || options?.minimumIncludedUnits?.length || data.minimumCourses?.[i]);
        return missing || (biologyCorrectionPending && groups.get(group) === "specialized") ? [`select-${i}`] : [];
      }),
    ];
    // A numbered candidate does not settle a disputed designation or an unpublished list.
    def.compulsory.forEach((entry, i) => {
      if (entry.includes("指定候補") ||
          (reg.audit === "international" && /^国際学(?:I{1,3}|IV)$/.test(entry)))
        data.reviewRequirementIds.push("compulsory-" + i);
    });
    def.select.forEach(([codes, , , complement, label, group], i) => {
      const category = groups.get(group);
      const pending =
        (complement && reg.audit !== "coins") ||
        (major.key === "social-economics" && (label.includes("別途") || category === "related" && /BC|F/.test(label))) ||
        (dep.key === "biology" && year === 2023 && category === "specialized") ||
        (reg.audit === "comparative-culture" && /比較文化学類専門|比較文化研究/.test(label)) ||
        (reg.audit === "applied-science" && category === "specialized") ||
        (reg.audit === "esys" && codes.includes("FJ")) ||
        (reg.audit === "disability" && codes.includes("CE")) ||
        (dep.key === "medical-science" && (category === "specialized" || category === "specializedFoundation")) ||
        /学類長|別途指定|指定候補|要確認/.test(label);
      if (pending) data.reviewRequirementIds.push("select-" + i);
    });
    data.reviewRequirementIds = [...new Set(data.reviewRequirementIds)];
    data.review ||= !!data.reviewRequirementIds.length || !!stats.missingRequired.length || !!stats.emptySelect.length;
    stats.reviewRequirementIds = data.reviewRequirementIds;
    assets[major.key + "-" + year] = hash(JSON.stringify(data));
    stats.bytes = save(output + "/" + major.key + "-" + year + ".json", data);
    report.bytes += stats.bytes;
  }
}
const routes = Object.values(report.routes);
assert.equal(routes.length, sources.routes.length);
const totals = report.totals = {
  departments: supportedDepartments.length, majors: supportedDepartments.reduce((s, d) => s + d.majors.length, 0),
  routes: routes.length
};
for (const key of ["required", "select"]) {
  const slots = routes.flatMap(r => r[key]);
  totals[key] = { identified: slots.filter(Boolean).length, total: slots.length };
}
for (const route of routes) for (const counts of Object.values(route.years))
  for (const [key, n] of Object.entries(counts)) totals[key] = (totals[key] ?? 0) + n;
save(root + "/data/annualAssetHashes.json", assets, 2);
save(root + "/curriculum/links-report.json", report, 2);
console.log(totals, report.bytes, "bytes");

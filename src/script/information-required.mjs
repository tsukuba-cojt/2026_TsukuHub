import assert from "node:assert/strict";

// 2023–26年度の履修細則・学類別マップと開講年度別KdBを照合した番号。
// ページ、対象クラス、保留条件は curriculum/audits/unresolved/information.md 参照。
// [必修欄名, 単位, 番号, KdB名（欄名と異なる場合）, 備考の確認語（番号順）]
const coins = [
  ["情報科学卒業研究A", 3, ["GB19948", "GB19988"], "卒業研究A"],
  ["情報科学卒業研究B", 3, ["GB19958", "GB19998"], "卒業研究B"],
  ["情報科学専門語学A", 2, ["GB19091", "GB19111"], "専門語学A"],
  ["情報科学専門語学B", 2, ["GB19101", "GB19121"], "専門語学B"],
  ["情報数学A", 2, ["GA15111", "GA15121"], null, ["1・2", "3・4"]],
  ["線形代数A", 2, ["GA15211", "GA15221"], null, ["1・2", "3・4"]],
  ["線形代数B", 2, ["GB10234", "GB10244"], null, ["1・2", "3・4"]],
  ["微分積分A", 2, ["GA15311", "GA15321"], null, ["1・2", "3・4"]],
  ["微分積分B", 2, ["GB10444", "GB10454"], null, ["1・2", "3・4"]],
  ["プログラミング入門A", 2, ["GA18212"], null, ["情報科学類"]],
  ["プログラミング入門B", 1, ["GA18312"], null, ["情報科学類"]],
  ["コンピュータとプログラミング", 3, ["GB11964"]],
  ["データ構造とアルゴリズム実験", 2, ["GB11956", "GB11966"], null, ["1・2", "3・4"]],
];
const mast = [
  ["情報メディア卒業研究A", 3, ["GC48708", "GC48808"], "卒業研究A"],
  ["情報メディア卒業研究B", 3, ["GC48608", "GC48908"], "卒業研究B"],
  ["情報メディア専門英語A", 1, ["GC42102", "GC42302"], "専門英語A"],
  ["情報メディア専門英語B", 1, ["GC42202", "GC42402"], "専門英語B"],
  // 履修の優先対象が異なる開講番号も、取得済みなら同名・同単位の必修枠に対応させる。
  ["情報数学A", 2, ["GA15131", "GA15121"], null, ["情報メディア創成学類", "情報科学類生は3・4クラス"]],
  ["線形代数A", 2, ["GA15231", "GA15241"], null, ["情報メディア創成学類", "知識情報・図書館学類生"]],
  ["微分積分A", 2, ["GA15331", "GA15321"], null, ["情報メディア創成学類", "情報科学類生は3・4クラス"]],
  ["プログラミング入門A", 2, ["GA18222"], null, ["情報メディア創成学類"]],
  ["プログラミング入門B", 1, ["GA18322"], null, ["情報メディア創成学類"]],
];
const klis = [
  ["知識卒業研究A", 3, ["GE51118", "GE51128"], "卒業研究A"],
  ["知識卒業研究B", 3, ["GE51218", "GE51228"], "卒業研究B"],
  ["知識情報概論", 1, ["GA14111", "GA14121"]],
  ["アカデミックスキルズ", 1, ["GE12112", "GE12122", "GE12132", "GE12142"]],
  ["専門英語A1", 1, ["GE11612", "GE11632", "GE11642"], null, ["GE11712", "GE11732", "GE11742"]],
  ["専門英語A2", 1, ["GE11712", "GE11732", "GE11742"], null, ["GE11612", "GE11632", "GE11642"]],
  ["情報数学A", 2, ["GA15141"], null, ["知識"]],
  ["統計", 2, ["GE10911"]],
  ["哲学", 2, ["GE10201"]],
  // 細則の必修欄で社会工学類開設も明記。履修許可そのものは判定しない。
  ["プログラミング入門A", 2, ["GA18232", "FH60474", "FH60484", "FH60494"], null,
    ["知識", "社会工学類", "社会工学類", "社会工学類"]],
  ["プログラミング入門B", 1, ["GA18332", "FH60574", "FH60584", "FH60594"], null,
    ["知識", "社会工学類", "社会工学類", "社会工学類"]],
  ["知識情報演習I", 2, ["GE11012"], "知識情報演習I-1"],
  ["知識情報演習I", 2, ["GE11022"], "知識情報演習I-2"],
  ["知識情報演習II", 2, ["GE11112"], "知識情報演習II-1"],
  ["知識情報演習II", 2, ["GE11122"], "知識情報演習II-2"],
  ["知識情報演習III", 2, ["GE11212"], "知識情報演習III-1"],
  ["知識情報演習III", 2, ["GE11222"], "知識情報演習III-2"],
];
const byMajor = new Map([
  ["coins-ss", coins], ["coins-is", coins], ["coins-im", coins], ["mast", mast],
  ...[
    ["klis-ksc", "知識科学", "1", "GE50712", "GE50812"],
    ["klis-kis", "知識情報システム", "2", "GE50722", "GE50822"],
    ["klis-irm", "情報資源経営", "3", "GE50732", "GE50832"],
  ].map(([major, subject, n, b, c]) => [major, [
    ...klis,
    ["専門英語B-" + n, 1, [b], null, [subject + "主専攻"]],
    ["専門英語C-" + n, 1, [c], null, [subject + "主専攻"]],
  ]]),
]);

export function informationRequired(snapshot, year, rows) {
  const major = snapshot.major.key;
  const entries = byMajor.get(major);
  const result = new Map();
  if (!entries || snapshot.admissionYear < 2023 || year < snapshot.admissionYear || year > 2026) return result;
  const labels = snapshot.requirement.courses.compulsory.map(s => s.split("//")[0].split("::")[0]);
  const catalog = new Map(rows.map(c => [c.id, c]));
  const specific = [];
  if (major === "klis-kis") {
    specific.push(["知識情報システム実習A", 1, ["GE70113"]],
      ["知識情報システム実習B", 1, ["GE70123"]]);
  }
  if (major === "mast" && year === 2026) {
    specific.push(["プログラミング", 2, ["GC12791"], null, ["GC12701"]]);
  }
  for (const [label, units, ids, title, targets] of [...entries, ...specific]) {
    const slot = labels.indexOf(label);
    assert(slot >= 0 && labels.lastIndexOf(label) === slot, snapshot.snapshotId + " " + label);
    ids.forEach((id, i) => {
      const course = catalog.get(id);
      const context = [snapshot.snapshotId, year, id].join(" ");
      assert(course && !result.has(id), context);
      assert.equal(course.title, title ?? label, context);
      assert.equal(course.units, units, context);
      if (targets) assert(course.remarks.includes(targets[i]), context);
      if (!course.closed) result.set(id, { slot, label });
    });
  }
  return result;
}

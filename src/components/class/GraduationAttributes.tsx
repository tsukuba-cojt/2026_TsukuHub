import type { GraduationStudentContext } from "../../features/graduationCheck/types";

const flags = [
  ["transition", "総合学域群からの移行"],
  ["transfer", "編入学"],
  ["autumn", "秋学期入学"],
  ["englishPe", "英語開講体育の履修許可"],
] as const;
const languages = ["英語", "ドイツ語", "フランス語", "中国語", "ロシア語", "スペイン語", "韓国語", "", "日本語"];

export default function GraduationAttributes({ value, onChange, major, year }: {
  value: GraduationStudentContext; onChange: (value: GraduationStudentContext) => void;
  major?: string; year: number;
}) {
  const biology = major === "biology" && year >= 2024;
  const native = major === "bioresources-interdisciplinary" && year >= 2025;
  const language = biology ? "approvedLanguage" : "firstLanguage";
  return <details className="gradCheckField">
    <summary>入学区分・履修許可など（任意）</summary>
    <p>不明な項目は未指定のまま確認できます。代替履修は認められた場合のみ指定してください。</p>
    {([...flags, ...native ? [["nativeJapanese", "日本語が母語"] as const] : []]).map(([key, label]) =>
      <label className="gradCheckFieldLabel" key={key}>{label}
        <select value={String(value[key] ?? "")} onChange={e => onChange({ ...value,
          [key]: e.target.value ? e.target.value === "true" : undefined })}>
          <option value="">未指定</option><option value="true">はい</option><option value="false">いいえ</option>
        </select>
      </label>)}
    {value.autumn && <label className="gradCheckFieldLabel">秋入学者向けFYSの指定番号
      <select value={value.autumnSeminar ?? ""} onChange={e => onChange({ ...value, autumnSeminar: e.target.value })}>
        <option value="">未指定</option><option>1109502</option><option>1111302</option>
      </select>
    </label>}
    {(biology || native && value.nativeJapanese) && <label className="gradCheckFieldLabel">
      {biology ? "関連Cで例外認定された言語" : "日本語に代わる第1外国語"}
      <select value={value[language] ?? ""} onChange={e => onChange({ ...value, [language]: e.target.value })}>
        <option value="">未指定</option>
        {languages.map((label, i) => label && (biology ? i > 0 : i < 8) &&
          <option key={label} value={31 + i}>{label}</option>)}
      </select>
    </label>}
  </details>;
}

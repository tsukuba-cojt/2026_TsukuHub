import { useState } from "react";
import { categoryLabels, categoryOrder } from "../../features/graduationCheck/categoryMapping";
import type { CategoryKey, Course, GraduationCheckReport } from "../../features/graduationCheck/types";
import { isFailed } from "../../features/graduationCheck/utils";
import type { ClassificationSelection } from "./UnclassifiedCourseFeedback";

export function ProvisionalCourses({ report, onClassify }: {
  report: GraduationCheckReport; onClassify: (rows: ClassificationSelection[]) => void;
}) {
  const [changes, setChanges] = useState(new Map<Course, CategoryKey>());
  const rows = report.details.allocationTraces.filter(t => t.status === "provisional" && !isFailed(t.course.grade));
  if (!rows.length) return null;
  return <details open className="gradResultSectionNotices">
    <summary>複数の分類候補があります（暫定計上 {rows.length}件）</summary>
    <p>履修細則をご確認ください。変更すると元の配分を外して再集計します。</p>
    {rows.map(({ course, assigned, selectCandidates, requiredCandidates, decision, evidence, notice }, i) => {
      if (assigned.kind === "uncounted") return null;
      const current = assigned.kind === "compulsory" ? "compulsory" : assigned.category;
      const alternatives = [
        ...(requiredCandidates ?? []).filter(c => assigned.kind !== "compulsory" || c.label !== assigned.label)
          .map(c => "必修科目 " + c.label),
        ...selectCandidates.filter(c => assigned.kind !== "select" || c.ruleIndex !== assigned.ruleIndex)
          .map(c => (c.category ? categoryLabels[c.category] : "") + " " + c.label),
      ];
      const choice = changes.get(course);
      return <div key={i} className="gradClassificationRow">
        <div className="gradClassificationCourse">
          <strong>{course.name}（{course.id}・{course.year}年度・{course.grade}）</strong>
          <span>{current && categoryLabels[current]}「{assigned.label}」に{course.unit}単位を暫定配分しました。算入上限が適用されます。</span>
          <span>他の候補 {alternatives.join("、")}</span>
          <span>{decision} {notice} {evidence}</span>
        </div>
        <select value={choice ?? ""} aria-label={course.name + "の暫定分類を変更"}
          onChange={e => setChanges(new Map(changes).set(course, e.target.value as CategoryKey))}>
          <option value="">変更先を選択</option>
          {categoryOrder.map(k => <option key={k} value={k}>{categoryLabels[k]}</option>)}
        </select>
        <button type="button" disabled={!choice} onClick={() => choice && onClassify([{ course, classification: choice }])}>
          分類を変更
        </button>
      </div>;
    })}
  </details>;
}

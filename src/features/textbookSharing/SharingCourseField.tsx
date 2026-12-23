import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useUniversity } from "../../components/university/universityContextValue";
import { listCatalogCourses } from "../../services/courseCatalog";
import type { CatalogCourse } from "../../types/courseCatalog";
import type { SharingCourseLink } from "./sharingDemo";

const academicYears = [2026, 2025, 2024, 2023];
const resultLimit = 8;
const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase();

type CatalogResult = { key: string } & (
  | { status: "loaded"; courses: CatalogCourse[] }
  | { status: "error" }
);

export default function SharingCourseField({ name, course, onNameChange, onCourseChange }: {
  name: string;
  course: SharingCourseLink | undefined;
  onNameChange: (name: string) => void;
  onCourseChange: (course: SharingCourseLink | undefined) => void;
}) {
  const { university, isFeatureEnabled } = useUniversity();
  const enabled = isFeatureEnabled("courses");

  return (
    <fieldset className="sharingCourseField">
      <legend>授業（任意）</legend>
      {course ? (
        <div className="sharingCourseSelection">
          <div><strong>{course.title}</strong><br /><span>{course.code} · {course.year}年度</span></div>
          <button className="sharingButton" type="button" onClick={() => onCourseChange(undefined)}>授業の紐づけを外す</button>
        </div>
      ) : (
        <>
          {enabled && university && <CoursePicker slug={university.slug} onSelect={onCourseChange} />}
          <label>授業名を手入力<input maxLength={120} value={name} onChange={(event) => onNameChange(event.target.value)} /></label>
        </>
      )}
    </fieldset>
  );
}

function CoursePicker({ slug, onSelect }: { slug: string; onSelect: (course: SharingCourseLink) => void }) {
  const [year, setYear] = useState(academicYears[0]);
  const [query, setQuery] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<CatalogResult | null>(null);
  const search = normalize(query);
  const hasQuery = Boolean(search);
  const key = `${slug}/${year}/${retry}`;

  useEffect(() => {
    if (!hasQuery) return;
    let active = true;
    void listCatalogCourses(slug, year).then(
      (courses) => { if (active) setResult({ key, status: "loaded", courses }); },
      () => { if (active) setResult({ key, status: "error" }); },
    );
    return () => { active = false; };
  }, [hasQuery, key, slug, year]);

  const current = hasQuery && result?.key === key ? result : null;
  const matches: CatalogCourse[] = [];
  if (current?.status === "loaded") {
    for (const course of current.courses) {
      if (normalize(course.course_number).includes(search) || normalize(course.course_name).includes(search)) {
        matches.push(course);
        if (matches.length > resultLimit) break;
      }
    }
  }

  return (
    <details className="sharingCoursePicker">
      <summary><Search aria-hidden="true" />授業を検索して紐づける</summary>
      <div className="sharingCourseSearch">
        <label>開講年度
          <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {academicYears.map((option) => <option key={option} value={option}>{option}年度</option>)}
          </select>
        </label>
        <label>授業名・科目番号
          <input type="search" value={query} placeholder="例：統計学" onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault(); }}
          />
        </label>
      </div>
      {hasQuery && !current && <p role="status">授業を読み込んでいます。</p>}
      {current?.status === "error" && (
        <div className="sharingCourseSelection">
          <p role="alert">授業一覧を取得できませんでした。</p>
          <button className="sharingButton" type="button" onClick={() => setRetry((count) => count + 1)}>再試行</button>
        </div>
      )}
      {current?.status === "loaded" && (
        matches.length ? (
          <>
            <ul className="sharingCourseMatches">
              {matches.slice(0, resultLimit).map((item) => (
                <li key={item.course_number}>
                  <button type="button" onClick={() => onSelect({ title: item.course_name, code: item.course_number, year })}>
                    <strong>{item.course_name}</strong><span>{[item.course_number, item.instructor].filter(Boolean).join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
            {matches.length > resultLimit && <p className="sharingMuted" role="status">候補が多い場合は、授業名や科目番号で絞り込めます。</p>}
          </>
        ) : <p role="status">一致する授業はありません。年度を変えるか、授業名を手入力できます。</p>
      )}
    </details>
  );
}

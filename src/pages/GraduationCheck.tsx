import GraduationAttributes from "../components/class/GraduationAttributes";
import type { GraduationStudentContext } from "../features/graduationCheck/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ChevronDown,
  CircleQuestionMark,
  GraduationCap,
} from "lucide-react";
import Globalnav from "../components/utility/Globalnav";
import Footer from "../components/utility/Footer";
import CsvDropzone from "../components/class/CsvDropzone";
import type { CsvDropzoneHandle } from "../components/class/CsvDropzone";
import GraduationCheckConsentModal from "../components/class/GraduationCheckConsentModal";
import GraduationCheckCsvGuideModal from "../components/class/GraduationCheckCsvGuideModal";
import { useAuth } from "../components/auth/authContextValue";
import {
  checkGraduationWithCatalog,
  GraduationCatalogError,
  findDepartment,
  findMajor,
  listAdmissionYearOptions,
  listStudentCourseOptions,
  listDepartmentAdmissionYears,
  listMajorAdmissionYears,
  decodeGradesCsv,
  parseGradesCsv,
  resolveRequirementId,
  supportedDepartments,
} from "../features/graduationCheck";
import {
  buildTimetableHistoriesFromGraduationReport,
  saveGraduationTimetables,
} from "../services/timetableService";
import type {
  SupportedDepartment,
  SupportedMajor,
} from "../features/graduationCheck";
import "../styles/class/GraduationCheck.css";
import { useUniversity } from "../components/university/universityContextValue";
import { newId } from "../features/analytics/browserIdentity";
import { trackGraduationStep } from "../features/analytics/collector";

// 学類・専攻・入学年度の選択肢は
// features/graduationCheck/data/supportedDepartments.ts に集約。
// 卒業要件データが用意できている学類・専攻・年度のみを載せているため、
// 新規登録ページ（Signup.tsx）の全学類リストとは別物として持つ。

// 対応外を選んだときの案内文（対応学類・年度もデータ定義から生成する）
const supportedSummary = supportedDepartments
  .map((department) => {
    const years = listDepartmentAdmissionYears(department);
    return `${department.label}の${years[0]}〜${years[years.length - 1]}年度入学`;
  })
  .join("、");

// 卒業要件チェック アップロードページ（/graduation-checker）
// CSVのパース・要件判定はクライアント内で完結する（features/graduationCheck）。
function GraduationCheck() {
  const { university, path } = useUniversity();
  const navigate = useNavigate();
  const { user } = useAuth();
  const dropzoneRef = useRef<CsvDropzoneHandle>(null);
  const processingRef = useRef(false);
  const [analyticsFlowId] = useState(newId);
  useEffect(() => {
    trackGraduationStep("graduation_open", analyticsFlowId);
  }, [analyticsFlowId]);

  const [departmentKey, setDepartmentKey] = useState("");
  const [majorKey, setMajorKey] = useState("");
  const [admissionYear, setAdmissionYear] = useState("");
  const [courseKey, setCourseKey] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isConsentOpen, setIsConsentOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const department = useMemo(
    () => findDepartment(departmentKey),
    [departmentKey]
  );
  const major = useMemo(
    () => findMajor(departmentKey, majorKey),
    [departmentKey, majorKey]
  );
  // 入学年度の選択肢は要件データが存在する年度のみ。
  // 専攻まで選ばれていれば専攻単位、学類のみなら学類単位の対応年度に絞る。
  const admissionYearOptions = useMemo(
    () => listAdmissionYearOptions(department, major),
    [department, major]
  );
  // 学類・専攻・入学年度の3つが揃うと要件データが一意に決まる（対応外なら null）
  const requirementId = useMemo(
    () => resolveRequirementId(departmentKey, majorKey, admissionYear),
    [departmentKey, majorKey, admissionYear]
  );
  const [attributes, setAttributes] = useState<GraduationStudentContext>({});
  const courseOptions = listStudentCourseOptions(requirementId);
  const selectedCourse = courseOptions.find(option => option.key === courseKey);
  const isUnsupported =
    departmentKey !== "" &&
    majorKey !== "" &&
    admissionYear !== "" &&
    requirementId === null;

  // 学類・専攻を変えたとき、新しい対応年度に含まれない入学年度の選択はリセットする
  const keepAdmissionYearIfSupported = (
    nextDepartment: SupportedDepartment | undefined,
    nextMajor: SupportedMajor | undefined
  ) => {
    const years = nextMajor
      ? listMajorAdmissionYears(nextMajor)
      : nextDepartment
        ? listDepartmentAdmissionYears(nextDepartment)
        : [];
    setAdmissionYear((current) =>
      current !== "" && years.includes(Number(current)) ? current : ""
    );
  };

  // 学類を選び直したら専攻はリセット。専攻が1件だけの学類は、
  // 主専攻が1件のときに自動確定していた従来挙動に合わせてその1件を自動選択する。
  const handleDepartmentChange = (nextDepartmentKey: string) => {
    const nextDepartment = findDepartment(nextDepartmentKey);
    const majors = nextDepartment?.majors ?? [];
    const nextMajor = majors.length === 1 ? majors[0] : undefined;
    setAttributes({});
    setCourseKey("");
    setDepartmentKey(nextDepartmentKey);
    setMajorKey(nextMajor?.key ?? "");
    keepAdmissionYearIfSupported(nextDepartment, nextMajor);
  };

  const handleMajorChange = (nextMajorKey: string) => {
    setAttributes({});
    setCourseKey("");
    setMajorKey(nextMajorKey);
    keepAdmissionYearIfSupported(
      department,
      findMajor(departmentKey, nextMajorKey)
    );
  };

  const openFilePicker = () => dropzoneRef.current?.openFilePicker();

  const handleFileSelect = (selected: File) => {
    trackGraduationStep("graduation_csv_selected", analyticsFlowId);
    setFile(selected);
    setCsvError(null);
  };

  // 「チェックを開始する」→ CSVをその場で判定して結果ページへ遷移。
  // 判定結果は永続化せず、遷移時の state のみで受け渡す（離脱で破棄）。
  //
  // 行単位のパースエラーがあっても中断せず、読めた科目だけで判定して結果を出す。
  // エラーは結果ページへ渡し、警告として表示させる（1件も読めなかった場合のみ中断）。
  const handleStart = async (sharePublic: boolean) => {
    if (!file || requirementId === null || processingRef.current) return;
    trackGraduationStep("graduation_check_started", analyticsFlowId);
    processingRef.current = true;
    setIsProcessing(true);
    try {
      const { courses, errors } = parseGradesCsv(decodeGradesCsv(await file.arrayBuffer()));
      setIsConsentOpen(false);
      if (courses.length === 0) {
        setCsvError(
          "CSVから成績データを読み取れませんでした。TWINSからダウンロードした成績CSVかご確認ください。"
        );
        return;
      }
      const report = await checkGraduationWithCatalog(
        courses,
        requirementId,
        university?.slug ?? "tsukuba",
        Number(admissionYear),
        { ...attributes, courseKey: selectedCourse?.key },
        errors.length,
      );
      const departmentLabel = department?.label ?? "";
      const majorLabel = major?.label ?? departmentLabel;
      const timetableHistories = await buildTimetableHistoriesFromGraduationReport({
        // 卒業判定用に選択したコースを共有時間割の表示名へ追加しない。
        report: { ...report, studentContext: undefined, allocationSource: undefined },
        department: departmentLabel,
        major: majorLabel,
        admissionYear: Number(admissionYear),
        sharePublic,
        ownerId: user?.id,
        universityId: university?.id ?? "",
      });

      const timetableSaveResults = await saveGraduationTimetables(
        timetableHistories,
        university?.id ?? "",
        user?.id,
      );

      navigate(path("/graduation-checker/result"), {
        state: {
          analyticsFlowId,
          fileName: file.name,
          department: departmentLabel,
          major: majorLabel,
          admissionYear,
          csvErrors: errors,
          report,
          timetableHistories,
          timetableSaveResults,
        },
      });
    } catch (error) {
      setIsConsentOpen(false);
      setCsvError(
        error instanceof GraduationCatalogError
          ? error.message
          : "成績データの解析に失敗しました。もう一度お試しください。"
      );
    } finally {
      setIsProcessing(false);
      processingRef.current = false;
    }
  };

  return (
    <div className="gradCheckPage">
      <Globalnav />
      <main className="gradCheckPageLayout">
        <p className="gradCheckBreadcrumb">
          <Link to={path()} className="gradCheckBreadcrumbLink">
            ホーム
          </Link>{" "}
          &gt;{" "}
          <Link to={path("/class/top")} className="gradCheckBreadcrumbLink">
            授業・履修
          </Link>{" "}
          &gt; 卒業要件チェック
        </p>

        {/* 見出しエリア */}
        <div className="gradCheckHeading">
          <h1 className="gradCheckTitle">
            <GraduationCap aria-hidden="true" />
            卒業要件チェック
            <span className="gradCheckBetaBadge">β版</span>
          </h1>
          <p className="gradCheckLead">
            TWINSの成績csvをアップロードすると、5分類ごとの単位取得状況を確認できます
          </p>
        </div>

        <div className="gradCheckCard">
          {/* ステップ1：学類・専攻と入学年度を選択 */}
          <section>
            <div className="gradCheckStepHeader">
              <span className="gradCheckStepNumber" aria-hidden="true">
                1
              </span>
              <h2 className="gradCheckStepTitle">学類・専攻と入学年度を選択</h2>
            </div>

            <div className="gradCheckFieldList">
              <div className="gradCheckField">
                <label
                  className="gradCheckFieldLabel"
                  htmlFor="grad-check-department"
                >
                  学類
                </label>
                <div className="gradCheckSelectWrap">
                  <select
                    id="grad-check-department"
                    className={`gradCheckSelect${departmentKey === "" ? " isPlaceholder" : ""}`}
                    value={departmentKey}
                    onChange={(e) => handleDepartmentChange(e.target.value)}
                  >
                    <option value="" disabled>
                      -- 選択する --
                    </option>
                    {supportedDepartments.map((d) => (
                      <option value={d.key} key={d.key}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="gradCheckSelectChevron" aria-hidden="true" />
                </div>
              </div>

              {/* 学類が未選択のうちは選べない（学類を選ぶと連動して選択肢が入る） */}
              <div className="gradCheckField">
                <label className="gradCheckFieldLabel" htmlFor="grad-check-major">
                  専攻
                </label>
                <div className="gradCheckSelectWrap">
                  <select
                    id="grad-check-major"
                    className={`gradCheckSelect${majorKey === "" ? " isPlaceholder" : ""}`}
                    value={majorKey}
                    disabled={department === undefined}
                    onChange={(e) => handleMajorChange(e.target.value)}
                  >
                    <option value="" disabled>
                      -- 選択する --
                    </option>
                    {(department?.majors ?? []).map((m) => (
                      <option value={m.key} key={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="gradCheckSelectChevron" aria-hidden="true" />
                </div>
              </div>

              {/* 選択肢は要件データが存在する年度のみ。学類が未選択のうちは選べない */}
              <div className="gradCheckField">
                <label className="gradCheckFieldLabel" htmlFor="grad-check-year">
                  入学年度
                </label>
                <div className="gradCheckSelectWrap">
                  <select
                    id="grad-check-year"
                    className={`gradCheckSelect${admissionYear === "" ? " isPlaceholder" : ""}`}
                    value={admissionYear}
                    disabled={admissionYearOptions.length === 0}
                    onChange={(e) => { setAttributes({}); setAdmissionYear(e.target.value); }}
                  >
                    <option value="" disabled>
                      -- 選択する --
                    </option>
                    {admissionYearOptions.map((option) => (
                      <option value={option.value} key={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="gradCheckSelectChevron" aria-hidden="true" />
                </div>
              </div>
            </div>

            <GraduationAttributes value={attributes} onChange={setAttributes} major={major?.key} year={Number(admissionYear)} />
            {courseOptions.length > 0 && (
              <div className="gradCheckField">
                <label className="gradCheckFieldLabel" htmlFor="grad-check-course">所属コース（任意）</label>
                <div className="gradCheckSelectWrap">
                  <select
                    className="gradCheckSelect"
                    id="grad-check-course"
                    value={selectedCourse?.key ?? ""}
                    onChange={event => setCourseKey(event.target.value)}
                  >
                    <option value="">未選択（コース別の条件は要確認）</option>
                    {courseOptions.map(option => (
                      <option key={option.key} value={option.key}>{option.label}</option>
                    ))}
                  </select>
                  <ChevronDown className="gradCheckSelectChevron" aria-hidden="true" />
                </div>
              </div>
            )}
            {isUnsupported && (
              <p className="gradCheckFieldError">
                選択した学類・専攻・入学年度の卒業要件データには現在対応していません（対応:
                {supportedSummary}）
              </p>
            )}
          </section>

          {/* ステップ2：成績CSVをアップロード */}
          <section>
            <div className="gradCheckStepHeader">
              <span className="gradCheckStepNumber" aria-hidden="true">
                2
              </span>
              <h2 className="gradCheckStepTitle">
                成績CSVをアップロード
                <button
                  type="button"
                  className="gradCheckHelpBtn"
                  aria-label="CSVの取得・アップロード方法を見る"
                  onClick={() => setIsGuideOpen(true)}
                >
                  <CircleQuestionMark aria-hidden="true" />
                </button>
              </h2>
            </div>

            <CsvDropzone
              ref={dropzoneRef}
              file={file}
              onFileSelect={handleFileSelect}
            />

            {csvError && <p className="gradCheckFieldError">{csvError}</p>}
          </section>

          {/* アップロードボタン（カード右下） */}
          <div className="gradCheckSubmitRow">
            <button
              type="button"
              className="gradCheckSubmitBtn"
              disabled={!file || requirementId === null}
              onClick={() => setIsConsentOpen(true)}
            >
              {isProcessing ? "解析しています..." : "ファイルをアップロード"}
            </button>
          </div>
        </div>
      </main>
      <Footer />

      {/* B：データ取り扱い確認ポップアップ */}
      {isConsentOpen && (
        <GraduationCheckConsentModal
          guest={!user}
          fileName={file?.name ?? "成績データ.csv"}
          isProcessing={isProcessing}
          onClose={() => setIsConsentOpen(false)}
          onChangeFile={() => {
            // ポップアップを閉じてファイルを選び直す
            setIsConsentOpen(false);
            openFilePicker();
          }}
          onOpenGuide={() => setIsGuideOpen(true)}
          onStart={handleStart}
        />
      )}

      {/* C：CSV取得・アップロード方法の説明ポップアップ */}
      {isGuideOpen && (
        <GraduationCheckCsvGuideModal onClose={() => setIsGuideOpen(false)} />
      )}
    </div>
  );
}

export default GraduationCheck;

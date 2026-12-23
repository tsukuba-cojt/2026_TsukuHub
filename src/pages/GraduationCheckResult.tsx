import { ProvisionalCourses } from "../components/class/ProvisionalCourses";
import { graduationCheckTestEnabled } from "../features/graduationCheck/testMode";
import { categoryRequirementMessage } from "../features/graduationCheck/requirementStatus";
import { useAuth } from "../components/auth/authContextValue";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Check,
  ChevronRight,
  GraduationCap,
  RefreshCw,
  Star,
  TriangleAlert,
} from "lucide-react";
import Globalnav from "../components/utility/Globalnav";
import Footer from "../components/utility/Footer";
import Toast from "../components/utility/Toast";
import GraduationCheckDetailView from "../components/class/GraduationCheckDetailView";
import {
  TimetableAttributeCard,
  TimetableDetailView,
  TimetableHistoryCard,
  TimetableLegend,
} from "../components/class/TimetableDisplay";
import ProgressBar from "../components/class/GraduationProgressBar";
import UnclassifiedCourseFeedback from "../components/class/UnclassifiedCourseFeedback";
import type { ClassificationSelection } from "../components/class/UnclassifiedCourseFeedback";
import {
  formatPercent,
  levelClass,
  levelFromPercent,
} from "../components/class/graduationProgressLevel";
import {
  classifyUncountedCourse, reclassifyProvisional,
  listDepartmentAdmissionYears,
  supportedDepartments,
} from "../features/graduationCheck";
import type {
  CategoryKey,
  CategoryResult,
  CsvRowError,
  GraduationCheckReport,
} from "../features/graduationCheck";
import type { TimetableHistory, TimetableModuleKey } from "../types/timetable";
import { timetableModuleLabels, timetableModuleOrder } from "../types/timetable";
import { saveClassCategorize } from "../services/classCategorizeService";
import type { GraduationTimetableSaveResult } from "../services/timetableService";
import "../styles/class/GraduationCheck.css";
import "../styles/class/GraduationCheckResult.css";
import { useUniversity } from "../components/university/universityContextValue";
import { trackGraduationStep } from "../features/analytics/collector";

const supportedSummary = supportedDepartments
  .map((department) => {
    const years = listDepartmentAdmissionYears(department);
    return `${department.label}の${years[0]}〜${years[years.length - 1]}年度入学`;
  })
  .join("、");

// アップロードページから遷移時に受け取るデータ（永続化しない）
type GraduationCheckResultState = {
  testMode?: boolean;
  analyticsFlowId?: string;
  fileName: string;
  department?: string;
  major: string;
  admissionYear: string;
  /** CSVの行単位パースエラー（0件でない場合は警告トーストを出す） */
  csvErrors: CsvRowError[];
  /** アップロードページで判定済みの結果（features/graduationCheck） */
  report: GraduationCheckReport;
  timetableHistories?: TimetableHistory[];
  timetableSaveResults?: GraduationTimetableSaveResult[];
} | null;

// サマリーカード（取得済み単位 / 不足単位 / GPA）
function SummaryCard({
  tone,
  icon,
  label,
  value,
  valueSub,
  meta,
}: {
  tone: "blue" | "pink" | "purple";
  icon: ReactNode;
  label: string;
  value: string;
  valueSub: string;
  meta?: {
    label: string;
    percent: number;
    prospectivePercent?: number;
    barTone: "blue" | "purple";
    markerPercent?: number;
  };
}) {
  const toneClass = { blue: "isBlue", pink: "isPink", purple: "isPurple" }[tone];
  return (
    <section className={`gradResultSummaryCard ${toneClass}`}>
      <div className="gradResultSummaryTop">
        <span className="gradResultSummaryIcon" aria-hidden="true">
          {icon}
        </span>
        <div>
          <p className="gradResultSummaryLabel">{label}</p>
          <p className="gradResultSummaryValueRow">
            <span className="gradResultSummaryValue gradResultNumFont">
              {value}
            </span>
            <span className="gradResultSummaryValueSub">{valueSub}</span>
          </p>
        </div>
      </div>
      {meta && (
        <div className="gradResultSummaryMeta">
          <p className="gradResultSummaryMetaRow">
            <span className="gradResultSummaryMetaLabel">{meta.label}</span>
            <span className="gradResultSummaryMetaValue">
              <span className="gradResultNumFont">
                {formatPercent(meta.percent)}
              </span>{" "}
              %
              {meta.prospectivePercent !== undefined && (
                <>
                  （<span className="gradResultNumFont">{formatPercent(meta.prospectivePercent)}</span>%）
                </>
              )}
            </span>
          </p>
          <ProgressBar
            percent={meta.percent}
            prospectivePercent={meta.prospectivePercent}
            tone={meta.barTone}
            markerPercent={meta.markerPercent}
          />
        </div>
      )}
    </section>
  );
}

// 要件項目リストの1行。
// 単位数と%は未クランプの実値を出し（100%超あり）、バーの塗りのみ100%で頭打ち。
// 行（またはシェブロン）を押すとその区分の詳細画面へ移動する。
function RequirementRow({
  item,
  onOpenDetail,
}: {
  item: CategoryResult;
  onOpenDetail: (category: CategoryKey) => void;
}) {
  const conditionMessage = categoryRequirementMessage(item);
  const level = item.isSatisfied
    ? "ok"
    : item.percent >= 100
      ? "warn"
      : levelFromPercent(item.percent);
  return (
    <li
      className={`gradResultReqRow ${levelClass[level]}`}
      onClick={() => onOpenDetail(item.category)}
    >
      <div className="gradResultReqName">
        <span
          className={`gradResultReqBadge ${levelClass[level]}`}
          aria-hidden="true"
        >
          {level === "ok" ? <Check /> : "！"}
        </span>
        <span>
          {item.label}
          {conditionMessage && <small className="gradResultReqConditions">{conditionMessage}</small>}
        </span>
      </div>
      <p className="gradResultReqUnits">
        <span className="gradResultReqEarned gradResultNumFont">
          {item.earnedUnits}
        </span>
        <span className="gradResultReqUnitsSub">/ {item.requiredUnits} 単位</span>
      </p>
      <div className="gradResultReqBarCell">
        <ProgressBar
          percent={item.percent}
          prospectivePercent={item.prospectivePercent}
          level={level}
        />
      </div>
      <p className="gradResultReqPct">
        <span className="gradResultNumFont">{formatPercent(item.percent)}</span>{" "}
        %
        （<span className="gradResultNumFont">{formatPercent(item.prospectivePercent)}</span>%）
      </p>
      <button
        type="button"
        className="gradResultReqChevronBtn"
        aria-label={`${item.label}の詳細を見る`}
        onClick={(e) => {
          // 親（行）の onClick と二重に発火させない
          e.stopPropagation();
          onOpenDetail(item.category);
        }}
      >
        <ChevronRight className="gradResultReqChevron" aria-hidden="true" />
      </button>
    </li>
  );
}

// 卒業要件チェック 結果ページ（/graduation-checker/result）
//
// 結果データは意図的に揮発扱いにしている：
// 遷移時の history state をマウント時にメモリへ退避して即座に消去するため、
// リロードやブラウザバックで再訪しても結果は残らない（永続化しない仕様）。
function GraduationCheckResult() {
  const { user } = useAuth();
  const { path } = useUniversity();
  const location = useLocation();
  const navigate = useNavigate();
  const [result] = useState<GraduationCheckResultState>(
    () => location.state as GraduationCheckResultState
  );
  const [report, setReport] = useState<GraduationCheckReport | null>(
    () => result?.report ?? null,
  );
  const failedTimetableSaves = result?.timetableSaveResults?.filter(
    ({ status }) => status === "failed",
  ) ?? [];
  // 詳細画面は同一ページ内のビュー切替にする。
  // 別ルートへ遷移すると、下の useEffect で history state を消しているぶん
  // 判定結果を引き継げず破棄されてしまうため。
  const [view, setView] = useState<"summary" | "detail" | "timetable">("summary");
  const [selectedTimetable, setSelectedTimetable] = useState<TimetableHistory | null>(null);
  const [activeTimetableModule, setActiveTimetableModule] = useState<TimetableModuleKey>("springA");
  const unsupportedCatalogYears =
    result?.report.catalogVerification.unsupportedAcademicYears ?? [];
  const resultWarningMessage = [
    (result?.csvErrors?.length ?? 0) > 0
      ? "CSVエラーのため一部不正確な場合があります"
      : null,
    unsupportedCatalogYears.length > 0
      ? `${unsupportedCatalogYears.join("・")}年度の授業カタログが未対応のため、その年度の同一授業情報は未検証です`
      : null,
  ]
    .filter((message): message is string => message !== null)
    .join("。\n");
  // CSVまたは授業カタログに警告がある場合は、閉じるまで表示し続ける。
  const [isResultWarningOpen, setIsResultWarningOpen] = useState(
    () => resultWarningMessage !== ""
  );
  const [classificationSaveError, setClassificationSaveError] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (location.state !== null) {
      navigate(path("/graduation-checker/result"), { replace: true, state: null });
    }
  }, [location.state, navigate, path]);

  useEffect(() => {
    if (result?.report && !result.testMode && result.analyticsFlowId) {
      trackGraduationStep("graduation_result_viewed", result.analyticsFlowId);
    }
  }, [result]);

  const openDetail = () => {
    setView("detail");
  };

  const backToSummary = () => {
    setView("summary");
    setSelectedTimetable(null);
    window.scrollTo({ top: 0 });
  };

  const openTimetable = (history: TimetableHistory) => {
    const module =
      timetableModuleOrder.find((item) =>
        history.courses.some((course) => course.modules.includes(item))
      ) ?? "springA";
    setSelectedTimetable(history);
    setActiveTimetableModule(module);
    setView("timetable");
    window.scrollTo({ top: 0 });
  };

  const classifyAndSave = (selections: ClassificationSelection[]) => {
    if (!report || selections.length === 0) return;
    let nextReport = report;
    const appliedSelections: ClassificationSelection[] = [];

    selections.forEach(({ course, classification }) => {
      const uncountedIndex = nextReport.details.uncountedCourses.indexOf(course);
      if (uncountedIndex === -1) {
        const changed = reclassifyProvisional(nextReport, course, classification);
        if (changed === nextReport) return;
        nextReport = changed;
      } else nextReport = classifyUncountedCourse(
        nextReport,
        uncountedIndex,
        classification,
      );
      appliedSelections.push({ course, classification });
    });
    if (appliedSelections.length === 0) return;

    // DB保存に失敗しても、利用者が行った画面内の分類と再集計は維持する。
    setReport(nextReport);
    setClassificationSaveError(null);
    if (!user || graduationCheckTestEnabled || result?.testMode) return;
    void Promise.allSettled(
      appliedSelections.map(({ course, classification }) =>
        saveClassCategorize({
          className: course.name,
          classNumber: course.id,
          categorized: classification,
          department: report.requirement.department,
        }),
      ),
    ).then((results) => {
      const failedCount = results.filter(
        (result) => result.status === "rejected",
      ).length;
      if (failedCount > 0) {
        setClassificationSaveError(
          `分類結果を画面には反映しましたが、${failedCount}件のDB記録に失敗しました。`,
        );
      }
    });
  };

  return (
    <div className="gradCheckPage">
      <Globalnav />
      <main className="gradCheckPageLayout">
        {(graduationCheckTestEnabled || result?.testMode) && (
          <p role="status">テストモード：判定結果と手動分類は画面内のみで反映し、DBには保存しません。</p>
        )}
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

        {/* 見出しエリア（アップロードページと共通） */}
        <div className="gradCheckHeading">
          <h1 className="gradCheckTitle">
            <GraduationCap aria-hidden="true" />
            卒業要件チェック
            <span className="gradCheckBetaBadge">β版</span>
          </h1>
          <p className="gradCheckLead">
            TWINSの成績CSVをもとに、5分類の単位数と個別条件の照合結果を表示します。
          </p>
        </div>

        {report?.needsReview && (
          <p role="status">
            卒業判定は要確認です。5分類の単位数は目安です。
            {report.auditStatus && <><br />資料監査 {{
              unsupported: "資料不足・未対応条件あり", needs_review: "確認中", approved: "承認済み",
            }[report.auditStatus]}</>}
            {report.reviewReasons?.map(reason => <span key={reason}><br />{reason}</span>)}
            <br />
            未分類科目は手動で区分の単位数に加算できます。個別条件の照合には自動分類の結果を使います。
          </p>
        )}
        {report && <ProvisionalCourses report={report} onClassify={classifyAndSave} />}
        {!!report?.sectionNotices?.length && (
          <details className="gradResultSectionNotices">
            <summary>履修条件・対象の班・クラスを確認してください（自動分類済みの{report.sectionNotices.length}件）</summary>
            <p>科目番号から分類しました。履修当時の所属班・クラスが対象に含まれるか、開講年度のKdBや学類の掲示で確認してください。</p>
            <ul>
              {report.sectionNotices.map((notice) => <li key={notice}>{notice}</li>)}
            </ul>
          </details>
        )}
        {report && view === "detail" ? (
          <div className="gradCheckCard">
            <GraduationCheckDetailView
              report={report}
              disableDatabase={graduationCheckTestEnabled || result?.testMode === true}
              onBack={backToSummary}
            />
            <UnclassifiedCourseFeedback
              guest={!user}
              report={report}
              onClassify={classifyAndSave}
              disableDatabase={graduationCheckTestEnabled || result?.testMode === true}
            />
          </div>
        ) : report && view === "timetable" && selectedTimetable ? (
          <div className="gradCheckCard timetableDetailPanel">
            <button
              type="button"
              className="timetableBackBtn"
              onClick={backToSummary}
            >
              チェック結果に戻る
            </button>
            <div className="timetableDetailHeading">
              <div>
                <h2>{selectedTimetable.displayName}</h2>
                <p>
                  {selectedTimetable.admissionYear}年度入学・{selectedTimetable.academicYear}年度履修・{selectedTimetable.trackLabel}
                </p>
              </div>
            </div>
            <div className="timetableModuleTabs" role="tablist">
              {timetableModuleOrder.map((module) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTimetableModule === module}
                  className={activeTimetableModule === module ? "isActive" : ""}
                  onClick={() => setActiveTimetableModule(module)}
                  key={module}
                >
                  {timetableModuleLabels[module]}
                </button>
              ))}
            </div>
            <div className="timetableDetailLayout">
              <div>
                <TimetableDetailView
                  history={selectedTimetable}
                  activeModule={activeTimetableModule}
                />
              </div>
              <aside>
                <TimetableAttributeCard history={selectedTimetable} />
              </aside>
            </div>
            <TimetableLegend />
          </div>
        ) : report ? (
          <div className="gradCheckCard">
            {/* 見出し行＋CSV再アップロード */}
            <div className="gradResultCardHeader">
              <div className="gradCheckStepHeader gradResultStepHeader">
                <span className="gradCheckStepNumber" aria-hidden="true">
                  3
                </span>
                <h2 className="gradCheckStepTitle">卒業要件チェック結果</h2>
              </div>
              <Link to={path("/graduation-checker")} className="gradResultReuploadBtn">
                <RefreshCw aria-hidden="true" />
                CSV を再アップロード
              </Link>
            </div>

            {/* サマリーカード（3枚） */}
            <div className="gradResultSummaryGrid">
              <SummaryCard
                tone="blue"
                icon={<GraduationCap />}
                label="5分類の算入単位"
                value={String(report.summary.earnedUnits)}
                valueSub={`/ ${report.summary.requiredUnits} 単位`}
                meta={{
                  label: "進捗率",
                  percent: report.summary.percent,
                  prospectivePercent: report.summary.prospectivePercent,
                  barTone: "blue",
                }}
              />
              <SummaryCard
                tone="pink"
                icon={<TriangleAlert />}
                label="5分類の不足単位"
                value={String(report.summary.shortageUnits)}
                valueSub="単位"
              />
              <SummaryCard
                tone="purple"
                icon={<Star fill="currentColor" />}
                label="GPA"
                value={report.gpa.value === null ? "-" : report.gpa.value.toFixed(2)}
                valueSub={`/ ${report.gpa.max.toFixed(2)}`}
                meta={
                  report.gpa.aRatePercent === null
                    ? undefined
                    : {
                        label: "取得単位中 A以上の割合",
                        percent: report.gpa.aRatePercent,
                        barTone: "purple",
                      }
                }
              />
            </div>

            {/* 要件項目リスト */}
            {report.summary.unsatisfiedRequirementCount > 0 && (
              <p className="gradResultNotes">
                未充足の個別条件が{report.summary.unsatisfiedRequirementCount}件あります。
              </p>
            )}
            <p className="gradResultNotes" role="note">
              この結果は5分類ごとの単位数の目安です。必修科目の内訳、所属コースの指定科目、
              実験・実習などの詳細条件は、入学年度の履修細則でご自身でも確認してください。
            </p>
            <p className="gradResultNotes" role="note">
              ゲージの濃い色は取得済み単位、薄い色は取得見込み分（履修中）を表します。
              割合は取得済み％（取得済み＋取得見込み％）です。
            </p>
            <section>
              <div className="gradResultReqHead">
                <span>要件項目</span>
                <span className="gradResultReqHeadStatus">履修状況</span>
                <span className="gradResultReqHeadDetail">詳細</span>
              </div>
              <ul className="gradResultReqList">
                {report.categories.map((item) => (
                  <RequirementRow
                    item={item}
                    onOpenDetail={openDetail}
                    key={item.category}
                  />
                ))}
              </ul>
              <div className="gradResultNotes">
                <p>
                  現在は{supportedSummary}の卒業要件に対応しています
                </p>
                <p>
                  卒業要件は、
                  <a
                    className="gradResultNotesLink"
                    href="https://www.tsukuba.ac.jp/education/ug-courses-directory/index.html"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    学群等履修細則
                  </a>
                  に基づいています
                </p>
                <p>
                  ツールの使用によって生じた不利益等について、開発側は一切の責任を負いません
                </p>
              </div>
            </section>

            <UnclassifiedCourseFeedback
              guest={!user}
              report={report}
              onClassify={classifyAndSave}
              disableDatabase={graduationCheckTestEnabled || result?.testMode === true}
            />

            {(result?.timetableHistories?.length ?? 0) > 0 && (
              <section className="gradResultTimetableSection">
                <div className="gradResultReqHead">
                  <span>過去の時間割</span>
                </div>
                {failedTimetableSaves.length > 0 && (
                  <ul className="gradResultReqHeadStatus" aria-label="時間割の保存エラー">
                    {failedTimetableSaves.map(({ academicYear }) => (
                      <li key={academicYear}>{academicYear}年度の保存に失敗しました</li>
                    ))}
                  </ul>
                )}
                <div className="timetableResultsScroller">
                  {result?.timetableHistories?.map((history) => {
                    const module =
                      timetableModuleOrder.find((item) =>
                        history.courses.some((course) => course.modules.includes(item))
                      ) ?? "springA";
                    return (
                      <TimetableHistoryCard
                        history={history}
                        moduleKey={module}
                        onOpen={() => openTimetable(history)}
                        key={history.id}
                      />
                    );
                  })}
                </div>
              </section>
            )}

            {/* 見込みメッセージバー */}
            <div className="gradResultForecast">
              <div>
                <p className="gradResultForecastTitle">
                  5分類の単位取得状況を参考に、履修計画を立てましょう
                </p>
                <p className="gradResultForecastSub">
                  不足単位を計画的に取得できるよう、履修提案を活用してみませんか？
                </p>
              </div>
              {/* TODO: 履修プラン機能の実装後に遷移先を設定する（現状はダミー） */}
              <button type="button" className="gradResultPlanBtn">
                <span className="gradResultPlanBtnLabel">
                  履修プランを確認する
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>

            {/* フッターアクション */}
            <div>
              <div className="gradResultActions">
                <Link to={path("/class/top")} className="gradResultBackOutlineBtn">
                  履修トップページへ戻る
                </Link>
                <Link to={path()} className="gradResultBackPrimaryBtn">
                  トップページへ戻る
                </Link>
              </div>
              <p className="gradResultLeaveNote">
                未ログインの場合、ページを離れるとこの結果を再表示できません。
              </p>
            </div>
          </div>
        ) : (
          <div className="gradCheckResultCard">
            <h1 className="gradCheckResultTitle">チェック結果がありません</h1>
            <p className="gradCheckResultBody">
              結果は保存されないため、ページの再読み込みや戻る操作では表示できません。
              <br />
              もう一度CSVをアップロードしてチェックを実行してください。
            </p>
            <Link to={path("/graduation-checker")} className="gradCheckResultBackLink">
              アップロードページへ戻る
            </Link>
          </div>
        )}
      </main>
      <Footer />
      {(classificationSaveError !== null || isResultWarningOpen) && (
        <Toast
          message={classificationSaveError ?? resultWarningMessage}
          variant="warning"
          dismissible
          onClose={() => {
            if (classificationSaveError !== null) {
              setClassificationSaveError(null);
            } else {
              setIsResultWarningOpen(false);
            }
          }}
        />
      )}
    </div>
  );
}

export default GraduationCheckResult;

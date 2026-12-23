import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { CalendarClock, ImageOff, Link2, MapPin, Megaphone, Send, UsersRound } from "lucide-react";
import { useUniversity } from "../components/university/universityContextValue";
import Globalnav from "../components/utility/Globalnav";
import Footer from "../components/utility/Footer";
import CircleBoardPostCard from "../components/circle/CircleBoardPostCard";
import { circleBoardCategories, type CircleBoardCategory } from "../components/circle/circleBoardPosts";
import ScheduleRowsInput from "../components/circle/boardPostForm/ScheduleRowsInput";
import RelatedUrlsInput from "../components/circle/boardPostForm/RelatedUrlsInput";
import LeaveConfirmModal from "../components/timetableShare/LeaveConfirmModal";
import { useLeaveConfirm } from "../components/timetableShare/useLeaveConfirm";
import {
  createCircleBoardPost,
  getStoredCircleSession,
  listAssignedCircles,
  storeCircleSession,
} from "../services/circleManagementService";
import { CIRCLE_BOARD_POST_PATH, circleManagementLoginPath } from "../lib/circleManagementRedirect";
import {
  DETAIL_MAX,
  TITLE_MAX,
  buildPreviewPost,
  clearBoardPostDraft,
  createInitialValues,
  createScheduleRow,
  hasApplicationDeadline,
  hasErrors,
  isDirty,
  isRequiredFilled,
  isScheduleAndPlaceOptional,
  loadBoardPostDraft,
  saveBoardPostDraft,
  toCreatePayload,
  validateBoardPost,
  type BoardPostFormValues,
  type FieldKey,
} from "../components/circle/boardPostForm/boardPostFormState";
import "../styles/class/Class.css";
import "../styles/class/ClassReviewForm.css";
import "../styles/circle/CircleBoard.css";
import "../styles/circle/CircleBoardPostForm.css";

type SessionCheck = { key: string; circleName?: string | null; failed?: boolean };

// サークル掲示板のイベント投稿ページ（/circles/board/new）。
// 投稿できるのはサークル管理者（団体の専用アカウント）のセッションを持つ人だけ。
// セッションの扱い（保存場所・期限切れの判定）はサークル編集（CircleEdit）と同じ。
function CircleBoardPostForm() {
  const { university, loading: universityLoading, path } = useUniversity();
  const navigate = useNavigate();
  const slug = university?.slug;
  const [token] = useState(getStoredCircleSession);
  const [retry, setRetry] = useState(0);
  const [check, setCheck] = useState<SessionCheck>();
  const key = token && slug ? `${slug}/${token}/${retry}` : undefined;
  const current = key && check?.key === key ? check : undefined;
  const loginPath = path(circleManagementLoginPath(CIRCLE_BOARD_POST_PATH));

  // 開いたときにセッションを確かめ、担当サークルの名前を取る
  useEffect(() => {
    if (!key || !slug || !token) return;
    const controller = new AbortController();
    void listAssignedCircles(slug, token, controller.signal).then(
      (circles) => {
        if (controller.signal.aborted) return;
        if (circles === null) {
          // 期限切れ・無効：管理画面と同じくトークンを消してログインへ
          storeCircleSession(null);
          navigate(loginPath, { replace: true, state: { sessionExpired: true } });
          return;
        }
        setCheck({ key, circleName: circles[0]?.name ?? null });
      },
      () => { if (!controller.signal.aborted) setCheck({ key, failed: true }); },
    );
    return () => controller.abort();
  }, [key, slug, token, navigate, loginPath]);

  if (!token) return <Navigate to={loginPath} replace />;

  const status = universityLoading || !current ? "読み込み中..."
    : current.failed ? "投稿の権限を確認できませんでした。"
      : current.circleName === null ? "この大学で投稿できるサークルが見つかりません。運営に担当サークルを確認してください。"
        : null;
  if (status || !slug || !current?.circleName) {
    return (
      <div className="classPage boardPostPage">
        <Globalnav />
        <main className="classPageLayout">
          <p className={`classStatus${current?.failed || current?.circleName === null ? " classStatusError" : ""}`} role="status">
            {status}
          </p>
          {current?.failed && (
            <button type="button" className="reviewFormCancelBtn" onClick={() => setRetry((value) => value + 1)}>
              再読み込み
            </button>
          )}
        </main>
        <Footer />
      </div>
    );
  }

  return <BoardPostFormBody universitySlug={slug} token={token} circleName={current.circleName} loginPath={loginPath} />;
}

type BodyProps = { universitySlug: string; token: string; circleName: string; loginPath: string };

function BoardPostFormBody({ universitySlug, token, circleName, loginPath }: BodyProps) {
  const { path } = useUniversity();
  const navigate = useNavigate();
  const leaveConfirm = useLeaveConfirm();
  const boardPath = path("/circles");

  const [initialValues] = useState(createInitialValues);
  // 送信時にセッションが切れてログインへ移動した場合は、一時保存した入力内容を元に戻す
  const [values, setValues] = useState<BoardPostFormValues>(() => loadBoardPostDraft() ?? initialValues);
  const [touched, setTouched] = useState<Set<FieldKey>>(() => new Set());
  // 日時・関連リンクの行ごとに「離れたか」を記録する（行 id は両者で重ならない）
  const [touchedRows, setTouchedRows] = useState<Set<string>>(() => new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const errors = useMemo(() => validateBoardPost(values), [values]);
  const optional = isScheduleAndPlaceOptional(values.genre);
  const showDeadline = hasApplicationDeadline(values.genre);
  const canSubmit = isRequiredFilled(values) && !submitting;

  // 入力欄から離れたとき・送信を押したときだけエラーを出す
  const fieldError = (key: FieldKey) =>
    submitAttempted || touched.has(key) ? errors[key] : undefined;
  const visibleRowErrors = (rowErrorMap: Record<string, string> | undefined) =>
    Object.fromEntries(
      Object.entries(rowErrorMap ?? {}).filter(([id]) => submitAttempted || touchedRows.has(id)),
    );
  const rowErrors = visibleRowErrors(errors.scheduleRows);
  const relatedUrlRowErrors = visibleRowErrors(errors.relatedUrlRows);
  const touchRow = (id: string) =>
    setTouchedRows((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));

  const touch = (key: FieldKey) =>
    setTouched((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));

  const update = <K extends keyof BoardPostFormValues>(key: K, value: BoardPostFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const handleGenreChange = (genre: CircleBoardCategory) => {
    setValues((prev) => ({
      ...prev,
      genre,
      // お知らせで日時を 0 件にしたあと別のジャンルに変えたら、入力行を 1 つ戻す
      schedules: genre !== "notice" && prev.schedules.length === 0 ? [createScheduleRow()] : prev.schedules,
    }));
    touch("genre");
  };

  // プレビューはジャンルを選んでから出す（カードにはバッジが必須のため）
  const previewPost = values.genre
    ? buildPreviewPost({ ...values, genre: values.genre }, { organizationName: circleName })
    : null;

  const handleSubmit = async () => {
    setSubmitAttempted(true);
    if (hasErrors(errors) || !values.genre) {
      // エラーがスクロール領域の外に隠れないよう、最初のエラーまでスクロールする
      requestAnimationFrame(() => {
        document
          .querySelector(".boardPostPanel .reviewFormScroll .reviewFormError")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }
    setSubmitError(null);
    setSubmitting(true);
    // 団体名・circle_id は送らない（サーバーがセッションから決める）
    const result = await createCircleBoardPost(universitySlug, token, toCreatePayload({ ...values, genre: values.genre }));
    if (result.ok) {
      clearBoardPostDraft();
      navigate(boardPath, { state: { toast: "掲示板に投稿しました！" } });
      return;
    }
    setSubmitting(false);
    if (result.reason === "session_expired") {
      // 入力内容を一時保存してからログインへ。戻ってきたら元に戻す
      saveBoardPostDraft(values);
      storeCircleSession(null);
      navigate(loginPath, { state: { sessionExpired: true } });
      return;
    }
    setSubmitError(
      result.reason === "rate_limited"
        ? "投稿の上限（24時間に20件）に達しました。時間をおいてから投稿してください。"
        : result.reason === "invalid"
          ? "入力内容を確認してください。"
          : "投稿できませんでした。時間をおいて再度お試しください。",
    );
  };

  const handleCancel = () => {
    if (isDirty(values, initialValues)) leaveConfirm.request(boardPath);
    else navigate(boardPath);
  };

  const requiredBadge = (isOptional: boolean) =>
    isOptional ? (
      <span className="reviewFormOptional">任意</span>
    ) : (
      <span className="reviewFormRequired">必須</span>
    );

  const titleError = fieldError("title");
  const placeError = fieldError("place");
  const detailError = fieldError("detail");

  return (
    <div className="classPage boardPostPage">
      <Globalnav />
      <main className="classPageLayout">
        <p className="classBreadcrumb">
          <Link to={path()} className="classBreadcrumbLink">ホーム</Link>{" "}
          &gt;{" "}
          <Link to={boardPath} className="classBreadcrumbLink">サークル・課外活動</Link>{" "}
          &gt;{" "}
          <Link to={boardPath} className="classBreadcrumbLink">サークル掲示板</Link>{" "}
          &gt; イベントを投稿
        </p>

        <section className="reviewFormPanel boardPostPanel">
          <div className="reviewFormHeading">
            <Megaphone className="boardPostHeadingIcon" aria-hidden="true" />
            <h1>イベントを投稿する</h1>
          </div>

          {/* 投稿団体はセッションの担当サークル（読み取り専用） */}
          <p className="boardPostOrganization">
            <UsersRound aria-hidden="true" />
            投稿団体：<strong>{circleName}</strong>
          </p>

          <div className="reviewFormScroll">
            {/* ジャンル */}
            <div className="reviewFormField">
              <p className="reviewFormLabel" id="boardPostGenreLabel">
                ジャンル
                {requiredBadge(false)}
              </p>
              <div className="boardPostGenres" role="radiogroup" aria-labelledby="boardPostGenreLabel">
                {circleBoardCategories.map((option) => {
                  const selected = values.genre === option.value;
                  return (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      key={option.value}
                      // 選択中は掲示板のバッジ（.circleBoardBadge.is-*）と同じ色で塗る
                      className={`circleBoardChip boardPostGenreChip${selected ? ` circleBoardBadge is-${option.value}` : ""}`}
                      onClick={() => handleGenreChange(option.value)}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {fieldError("genre") && <p className="reviewFormError">{fieldError("genre")}</p>}
            </div>

            {/* タイトル */}
            <div className="reviewFormField">
              <label className="reviewFormLabel" htmlFor="boardPostTitle">
                タイトル
                {requiredBadge(false)}
              </label>
              <input
                id="boardPostTitle"
                type="text"
                className={`boardPostInput${titleError ? " isInvalid" : ""}`}
                placeholder="例：冬季限定公演『星降る夜に』開催のお知らせ"
                aria-invalid={Boolean(titleError)}
                value={values.title}
                onChange={(e) => update("title", e.target.value)}
                onBlur={() => touch("title")}
              />
              <p className={`reviewFormCounter${values.title.trim().length > TITLE_MAX ? " isOver" : ""}`}>
                {values.title.trim().length}/{TITLE_MAX}
              </p>
              {titleError && <p className="reviewFormError">{titleError}</p>}
            </div>

            {/* 日時 */}
            <div className="reviewFormField">
              <p className="reviewFormLabel">
                日時
                {requiredBadge(optional)}
              </p>
              <ScheduleRowsInput
                rows={values.schedules}
                onChange={(rows) => update("schedules", rows)}
                onRowBlur={touchRow}
                onRemove={() => touch("schedules")}
                allowEmpty={optional}
                rowErrors={rowErrors}
              />
              {fieldError("schedules") && <p className="reviewFormError">{fieldError("schedules")}</p>}
            </div>

            {/* 短い入力欄は口コミ投稿ページと同じ 3 カラムのグリッド */}
            <div className="reviewFormGrid">
              <div className="reviewFormField">
                <div className="boardPostLabelRow">
                  <label className="reviewFormLabel" htmlFor="boardPostPlace">
                    場所
                    {requiredBadge(optional)}
                  </label>
                  <label className="boardPostCheck">
                    <input
                      type="checkbox"
                      checked={values.online}
                      onChange={(e) => update("online", e.target.checked)}
                    />
                    オンライン
                  </label>
                </div>
                <div className="reviewFormSelectWrap">
                  {values.online ? (
                    <Link2 className="reviewFormSelectIcon" aria-hidden="true" />
                  ) : (
                    <MapPin className="reviewFormSelectIcon" aria-hidden="true" />
                  )}
                  <input
                    id="boardPostPlace"
                    type={values.online ? "url" : "text"}
                    className={`boardPostInput hasIcon${placeError ? " isInvalid" : ""}`}
                    placeholder={values.online ? "https://..." : "例：春日講堂、2E棟前広場"}
                    aria-label={values.online ? "オンライン開催の URL" : undefined}
                    aria-invalid={Boolean(placeError)}
                    value={values.online ? values.onlineUrl : values.place}
                    onChange={(e) => update(values.online ? "onlineUrl" : "place", e.target.value)}
                    onBlur={() => touch("place")}
                  />
                </div>
                {placeError && <p className="reviewFormError">{placeError}</p>}
              </div>

              {showDeadline && (
                <div className="reviewFormField">
                  <label className="reviewFormLabel" htmlFor="boardPostDeadline">
                    申込締切
                    {requiredBadge(true)}
                  </label>
                  <div className="reviewFormSelectWrap">
                    <CalendarClock className="reviewFormSelectIcon" aria-hidden="true" />
                    <input
                      id="boardPostDeadline"
                      type="date"
                      className={`boardPostInput hasIcon${values.applicationDeadline ? "" : " isEmpty"}`}
                      value={values.applicationDeadline}
                      onChange={(e) => update("applicationDeadline", e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 関連リンク（グリッドの次の行。複数追加できる） */}
            <div className="reviewFormField">
              <label className="reviewFormLabel" htmlFor="boardPostRelatedUrl">
                関連リンク
                {requiredBadge(true)}
              </label>
              <RelatedUrlsInput
                rows={values.relatedUrls}
                onChange={(rows) => update("relatedUrls", rows)}
                onRowBlur={touchRow}
                rowErrors={relatedUrlRowErrors}
              />
            </div>

            {/* 詳細 */}
            <div className="reviewFormField">
              <label className="reviewFormLabel" htmlFor="boardPostDetail">
                詳細
                {requiredBadge(true)}
              </label>
              <textarea
                id="boardPostDetail"
                className="reviewFormTextarea"
                placeholder="イベントの内容、参加方法、持ち物、対象者などを書いてください"
                aria-invalid={Boolean(detailError)}
                value={values.detail}
                onChange={(e) => update("detail", e.target.value)}
                onBlur={() => touch("detail")}
              />
              <p className={`reviewFormCounter${values.detail.length > DETAIL_MAX ? " isOver" : ""}`}>
                {values.detail.length}/{DETAIL_MAX}
              </p>
              {detailError && <p className="reviewFormError">{detailError}</p>}
            </div>

            {/* サムネイル画像 */}
            <div className="reviewFormField">
              <p className="reviewFormLabel">
                サムネイル画像
                {requiredBadge(true)}
              </p>
              {/* TODO: 画像のアップロードは未実装。選べない「準備中」の表示にしている */}
              <div className="boardPostThumbComingSoon" aria-disabled="true">
                <ImageOff aria-hidden="true" />
                画像の追加は準備中です
              </div>
            </div>

            {/* プレビュー（掲示板の投稿カードをそのまま使う） */}
            <div className="reviewFormField">
              <p className="reviewFormLabel">プレビュー</p>
              {previewPost ? (
                <div className="boardPostPreview">
                  <CircleBoardPostCard
                    post={{ ...previewPost, title: previewPost.title || "タイトルが入ります" }}
                    bookmarked={false}
                    onToggleBookmark={() => {}}
                  />
                </div>
              ) : (
                <p className="boardPostNote">ジャンルを選ぶと、掲示板での表示が確認できます。</p>
              )}
            </div>
          </div>

          <div className="reviewFormActions boardPostActions">
            {submitError && <p className="reviewFormError">{submitError}</p>}
            <button type="button" className="reviewFormCancelBtn" onClick={handleCancel}>
              キャンセル
            </button>
            <button
              type="button"
              className="reviewFormSubmitBtn"
              disabled={!canSubmit}
              onClick={() => void handleSubmit()}
            >
              <Send aria-hidden="true" />
              {submitting ? "投稿中..." : "投稿する"}
            </button>
          </div>
        </section>
      </main>
      <Footer />

      {leaveConfirm.isOpen && (
        <LeaveConfirmModal
          description="入力した投稿内容は保存されません。"
          onCancel={leaveConfirm.cancel}
          onConfirm={leaveConfirm.confirm}
        />
      )}
    </div>
  );
}

export default CircleBoardPostForm;

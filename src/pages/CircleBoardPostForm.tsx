import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CalendarClock, Link2, MapPin, Megaphone, Send, UsersRound } from "lucide-react";
import { useAuth } from "../components/auth/authContextValue";
import { useUniversity } from "../components/university/universityContextValue";
import Globalnav from "../components/utility/Globalnav";
import Footer from "../components/utility/Footer";
import CircleBoardPostCard from "../components/circle/CircleBoardPostCard";
import { circleBoardCategories, type CircleBoardCategory } from "../components/circle/mockCircleBoardPosts";
import ScheduleRowsInput from "../components/circle/boardPostForm/ScheduleRowsInput";
import ThumbnailInput from "../components/circle/boardPostForm/ThumbnailInput";
import LeaveConfirmModal from "../components/timetableShare/LeaveConfirmModal";
import { useLeaveConfirm } from "../components/timetableShare/useLeaveConfirm";
import {
  DETAIL_MAX,
  TITLE_MAX,
  buildBoardPost,
  createInitialValues,
  createScheduleRow,
  hasApplicationDeadline,
  hasErrors,
  isDirty,
  isRequiredFilled,
  isScheduleAndPlaceOptional,
  submitCircleBoardPost,
  validateBoardPost,
  type BoardPostFormValues,
  type FieldKey,
} from "../components/circle/boardPostForm/boardPostFormState";
import "../styles/class/Class.css";
import "../styles/class/ClassReviewForm.css";
import "../styles/circle/CircleBoard.css";
import "../styles/circle/CircleBoardPostForm.css";

type Thumbnail = { file: File; url: string };

// サークル掲示板のイベント投稿ページ（/circles/board/new）。
// レイアウトは口コミ投稿ページ（CircleReviewForm / ClassReviewForm）の .reviewForm* をそのまま使う。
function CircleBoardPostForm() {
  const { user } = useAuth();
  const { path } = useUniversity();
  const navigate = useNavigate();
  const location = useLocation();
  const leaveConfirm = useLeaveConfirm();
  const boardPath = path("/circles");

  // TODO: ログイン中のユーザーの所属団体を取得できるようになったら、団体名の初期値に入れる
  //（現状はユーザー情報に所属団体がないため空欄から始める）
  const [initialValues] = useState(() => createInitialValues(""));
  const [values, setValues] = useState<BoardPostFormValues>(initialValues);
  const [thumbnail, setThumbnail] = useState<Thumbnail | null>(null);
  const [touched, setTouched] = useState<Set<FieldKey>>(() => new Set());
  const [touchedRows, setTouchedRows] = useState<Set<string>>(() => new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // ページを離れたらプレビュー用の object URL を解放する
  const thumbnailUrlRef = useRef<string | null>(null);
  useEffect(() => () => {
    if (thumbnailUrlRef.current) URL.revokeObjectURL(thumbnailUrlRef.current);
  }, []);

  const errors = useMemo(() => validateBoardPost(values), [values]);
  const optional = isScheduleAndPlaceOptional(values.genre);
  const showDeadline = hasApplicationDeadline(values.genre);
  const canSubmit = isRequiredFilled(values) && !submitting;

  // 入力欄から離れたとき・送信を押したときだけエラーを出す
  const fieldError = (key: FieldKey) =>
    submitAttempted || touched.has(key) ? errors[key] : undefined;
  const rowErrors = Object.fromEntries(
    Object.entries(errors.scheduleRows ?? {}).filter(
      ([id]) => submitAttempted || touchedRows.has(id),
    ),
  );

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

  const setThumbnailFile = (file: File | null) => {
    if (thumbnailUrlRef.current) URL.revokeObjectURL(thumbnailUrlRef.current);
    const next = file ? { file, url: URL.createObjectURL(file) } : null;
    thumbnailUrlRef.current = next?.url ?? null;
    setThumbnail(next);
  };

  // プレビューはジャンルを選んでから出す（カードにはバッジが必須のため）
  const previewPost = values.genre
    ? buildBoardPost({ ...values, genre: values.genre }, { id: "preview", imageUrl: thumbnail?.url ?? null })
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
    try {
      // TODO: 画像のアップロード先ができたら、ここでアップロードして公開 URL を imageUrl に入れる
      const post = buildBoardPost(
        { ...values, genre: values.genre },
        { id: `board-${Date.now()}`, imageUrl: null },
      );
      await submitCircleBoardPost(post);
      navigate(boardPath, { state: { toast: "掲示板に投稿しました！" } });
    } catch {
      setSubmitError("投稿できませんでした。時間をおいて再度お試しください。");
      setSubmitting(false);
    }
  };

  const handleCancel = () => {
    if (isDirty(values, initialValues, Boolean(thumbnail))) leaveConfirm.request(boardPath);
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
  const orgError = fieldError("organizationName");
  const relatedUrlError = fieldError("relatedUrl");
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
                onRowBlur={(id) => setTouchedRows((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))}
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

              <div className="reviewFormField">
                <label className="reviewFormLabel" htmlFor="boardPostOrg">
                  団体名
                  {requiredBadge(false)}
                </label>
                <div className="reviewFormSelectWrap">
                  <UsersRound className="reviewFormSelectIcon" aria-hidden="true" />
                  <input
                    id="boardPostOrg"
                    type="text"
                    className={`boardPostInput hasIcon${orgError ? " isInvalid" : ""}`}
                    placeholder="例：筑波大学演劇部"
                    aria-invalid={Boolean(orgError)}
                    value={values.organizationName}
                    onChange={(e) => update("organizationName", e.target.value)}
                    onBlur={() => touch("organizationName")}
                  />
                </div>
                {orgError && <p className="reviewFormError">{orgError}</p>}
              </div>

              <div className="reviewFormField">
                <label className="reviewFormLabel" htmlFor="boardPostRelatedUrl">
                  関連リンク
                  {requiredBadge(true)}
                </label>
                <div className="reviewFormSelectWrap">
                  <Link2 className="reviewFormSelectIcon" aria-hidden="true" />
                  <input
                    id="boardPostRelatedUrl"
                    type="url"
                    className={`boardPostInput hasIcon${relatedUrlError ? " isInvalid" : ""}`}
                    placeholder="申込フォームや SNS の URL"
                    aria-invalid={Boolean(relatedUrlError)}
                    value={values.relatedUrl}
                    onChange={(e) => update("relatedUrl", e.target.value)}
                    onBlur={() => touch("relatedUrl")}
                  />
                </div>
                {relatedUrlError && <p className="reviewFormError">{relatedUrlError}</p>}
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
              <ThumbnailInput
                previewUrl={thumbnail?.url ?? null}
                onSelect={(file) => setThumbnailFile(file)}
                onRemove={() => setThumbnailFile(null)}
              />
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
            {user ? (
              <button
                type="button"
                className="reviewFormSubmitBtn"
                disabled={!canSubmit}
                onClick={() => void handleSubmit()}
              >
                <Send aria-hidden="true" />
                {submitting ? "投稿中..." : "投稿する"}
              </button>
            ) : (
              <Link
                className="reviewFormSubmitBtn"
                to={path("/login")}
                state={{ from: location.pathname + location.search }}
              >
                ログインして投稿する
              </Link>
            )}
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

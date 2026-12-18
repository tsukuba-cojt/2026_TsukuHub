import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Ellipsis, ThumbsUp, X } from "lucide-react";
import RatingStars from "./RatingStars";
import FeatureTag from "./FeatureTag";
import type { Review } from "./mockReviews";
import { useAuth } from "../auth/authContextValue";
import { createReviewReport } from "../../services/contentService";
import { useUniversity } from "../university/universityContextValue";
import "../../styles/class/ClassReviewCard.css";

type ClassReviewCardProps = {
  review: Review;
  courseCode: string;
};

// これ以上の文字数のコメントは省略表示＋「もっと見る」トグルにする
const CLAMP_THRESHOLD = 100;

function ClassReviewCard({ review, courseCode }: ClassReviewCardProps) {
  const { user } = useAuth();
  const { university, path } = useUniversity();
  const navigate = useNavigate();
  const location = useLocation();
  const [expanded, setExpanded] = useState(false);
  // 参考になったの加算は見た目のみ（永続化は後日実装）
  const [helpful, setHelpful] = useState(review.helpfulCount);
  const [voted, setVoted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportCategory, setReportCategory] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reportError, setReportError] = useState("");
  const [reportMessage, setReportMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const reportDialogRef = useRef<HTMLFormElement>(null);
  const reportTriggerRef = useRef<HTMLButtonElement>(null);
  const reportingRef = useRef(reporting);

  const isLong = review.comment.length > CLAMP_THRESHOLD;

  useEffect(() => {
    reportingRef.current = reporting;
  }, [reporting]);

  // 通報メニュー外クリックで閉じる
  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const handleHelpful = () => {
    // 後日実装：DB への参考になった数の反映。現状はローカル state のみ
    setHelpful((v) => (voted ? v - 1 : v + 1));
    setVoted((v) => !v);
  };

  const openReportDialog = () => {
    setMenuOpen(false);
    if (!user) {
      setReportMessage({ type: "error", text: "口コミの通報にはログインが必要です。" });
      return;
    }
    setReportMessage(null);
    setReportError("");
    setReportCategory("");
    setReportDetails("");
    setReportDialogOpen(true);
  };

  const handleReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !university) return;
    if (!reportCategory) {
      setReportError("通報理由を選択してください。");
      return;
    }
    setReporting(true);
    reportingRef.current = true;
    setReportError("");
    try {
      await createReviewReport({
        university_id: university.id,
        review_id: review.id,
        course_code: courseCode,
        review_snapshot: review.comment,
        reporter_id: user.id,
        reason: reportDetails.trim()
          ? `${reportCategory}：${reportDetails.trim()}`
          : reportCategory,
      });
      setReportDialogOpen(false);
      setReportMessage({ type: "success", text: "通報を受け付けました。運営が内容を確認します。" });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setReportError(message.includes("duplicate") || message.includes("unique")
        ? "この口コミはすでに通報済みです。"
        : "通報を送信できませんでした。時間をおいて再度お試しください。");
    } finally {
      reportingRef.current = false;
      setReporting(false);
    }
  };

  useEffect(() => {
    if (!reportDialogOpen) return;
    const dialog = reportDialogRef.current;
    const reportTrigger = reportTriggerRef.current;
    const handleDialogKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!reportingRef.current) setReportDialogOpen(false);
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleDialogKeys);
    return () => {
      document.removeEventListener("keydown", handleDialogKeys);
      reportTrigger?.focus();
    };
  }, [reportDialogOpen]);

  return (
    <article className="reviewCard">
      <div className="reviewCardHeader">
        <div className="reviewCardMeta">
          <RatingStars rating={review.rating} />
          <span className="reviewAuthor">
            {review.grade} {review.department}
          </span>
        </div>
        <div className="reviewCardHeaderRight">
          <time className="reviewDate">{review.date}</time>
          <div className="reviewMenuWrap" ref={menuRef}>
            <button
              type="button"
              className="reviewMenuBtn"
              aria-label="その他の操作"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              ref={reportTriggerRef}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Ellipsis aria-hidden="true" />
            </button>
            {menuOpen && (
              <div className="reviewMenu" role="menu">
                <button
                  type="button"
                  className="reviewMenuItem"
                  role="menuitem"
                  disabled={reporting}
                  onClick={openReportDialog}
                >
                  通報する
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <p className={`reviewComment${isLong && !expanded ? " isClamped" : ""}`}>
        {review.comment}
      </p>
      {isLong && (
        <button
          type="button"
          className="reviewExpandBtn"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "折りたたむ" : "もっと見る"}
        </button>
      )}

      {review.files && review.files.length > 0 && (
        <div className="reviewFiles">
          {review.files.map((file) => (
            <span className="reviewFileChip" key={file}>
              {file}
            </span>
          ))}
        </div>
      )}

      <div className="reviewCardFooter">
        <div className="reviewTags">
          {review.tags.map((tag) => (
            <FeatureTag label={tag} key={tag} />
          ))}
        </div>
        <button
          type="button"
          className={`reviewHelpfulBtn${voted ? " isVoted" : ""}`}
          onClick={handleHelpful}
        >
          <ThumbsUp aria-hidden="true" />
          参考になった
          <span className="reviewHelpfulCount">{helpful}</span>
        </button>
      </div>
      {reportMessage && (
        <p className={`reviewReportNotice is-${reportMessage.type}`} role={reportMessage.type === "error" ? "alert" : "status"}>
          {reportMessage.text}
          {reportMessage.type === "error" && !user && (
            <> <button type="button" onClick={() => navigate(path("/login"), { state: { from: `${location.pathname}${location.search}` } })}>ログイン</button></>
          )}
        </p>
      )}
      {reportDialogOpen && (
        <div className="reviewReportBackdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !reporting) setReportDialogOpen(false);
        }}>
          <form ref={reportDialogRef} className="reviewReportDialog" role="dialog" aria-modal="true" aria-labelledby={`report-title-${review.id}`} onSubmit={(event) => void handleReport(event)}>
            <header className="reviewReportDialogHeader">
              <div>
                <p className="reviewReportEyebrow">TsukuHubへの通報</p>
                <h2 id={`report-title-${review.id}`}>この口コミを報告</h2>
              </div>
              <button type="button" className="reviewReportClose" aria-label="閉じる" disabled={reporting} onClick={() => setReportDialogOpen(false)}><X aria-hidden="true" /></button>
            </header>
            <p className="reviewReportDescription">内容を確認し、利用規約に沿って対応します。緊急性のある危険については、警察などの窓口にもご連絡ください。</p>
            <fieldset className="reviewReportChoices">
              <legend>通報理由を選択してください</legend>
              {["個人情報が含まれている", "誹謗中傷・差別的な表現", "脅迫・危険な内容", "授業と関係のない投稿", "著作権・その他の問題"].map((category) => (
                <label key={category}>
                  <input type="radio" name={`report-category-${review.id}`} value={category} checked={reportCategory === category} autoFocus={category === "個人情報が含まれている"} onChange={(event) => setReportCategory(event.target.value)} />
                  <span>{category}</span>
                </label>
              ))}
            </fieldset>
            <label className="reviewReportDetailsLabel" htmlFor={`report-details-${review.id}`}>補足（任意）</label>
            <textarea id={`report-details-${review.id}`} value={reportDetails} maxLength={300} rows={3} placeholder="確認に必要な情報があれば入力してください" onChange={(event) => setReportDetails(event.target.value)} />
            <p className="reviewReportPrivacy">通報内容は運営の確認に使用します。投稿者には通報者の氏名を公開しません。</p>
            {reportError && <p className="reviewReportError" role="alert">{reportError}</p>}
            <div className="reviewReportActions">
              <button type="button" className="reviewReportCancel" disabled={reporting} onClick={() => setReportDialogOpen(false)}>キャンセル</button>
              <button type="submit" className="reviewReportSubmit" disabled={reporting}>{reporting ? "送信中…" : "通報を送信"}</button>
            </div>
          </form>
        </div>
      )}
    </article>
  );
}

export default ClassReviewCard;

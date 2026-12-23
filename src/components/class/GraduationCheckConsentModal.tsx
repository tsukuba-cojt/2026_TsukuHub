import { useEffect, useState } from "react";
import { Check, CircleQuestionMark, FileSpreadsheet, FileText, X } from "lucide-react";
import "../../styles/class/GraduationCheck.css";

type Props = {
  testMode?: boolean;
  /** アップロード済みファイル名（未取得時は呼び出し側でダミーを渡す） */
  fileName: string;
  isProcessing: boolean;
  onClose: () => void;
  /** 「データを変更」：モーダルを閉じてファイルを選び直す */
  onChangeFile: () => void;
  /** CSV取得方法モーダル（C）を開く */
  onOpenGuide: () => void;
  onStart: () => void;
};

// データ取り扱い確認ポップアップ（B）
// チェックボックスは開くたびに初期状態OFF（本コンポーネントの再マウントで担保）
function GraduationCheckConsentModal({
  testMode = false,
  fileName,
  isProcessing,
  onClose,
  onChangeFile,
  onOpenGuide,
  onStart,
}: Props) {
  const [agreed, setAgreed] = useState(false);

  // モーダル表示中は ESC キーで閉じる（Contact のモーダルと同じパターン）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="gradCheckModalOverlay" onClick={onClose}>
      <div
        className="gradCheckModalPanel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="grad-check-consent-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="gradCheckModalClose"
          aria-label="閉じる"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>

        <div className="gradCheckModalHeader">
          <FileText className="gradCheckModalHeaderIcon" aria-hidden="true" />
          <div>
            <h2 className="gradCheckModalTitle" id="grad-check-consent-title">
              卒業要件チェックについて
            </h2>
            <p className="gradCheckModalSub">データの取り扱いについてご確認ください</p>
          </div>
        </div>

        {/* 読み込んだファイル */}
        <div className="gradCheckFileRow">
          <FileSpreadsheet className="gradCheckFileRowIcon" aria-hidden="true" />
          <span className="gradCheckFileRowName">{fileName}</span>
          <span className="gradCheckFileRowCheck" aria-label="読み込み済み">
            <Check aria-hidden="true" />
          </span>
          <button
            type="button"
            className="gradCheckFileRowChange"
            onClick={onChangeFile}
          >
            データを変更
          </button>
        </div>

        <p className="gradCheckConsentSummary" id="grad-check-consent-summary">
          {testMode
            ? "テストモードでは、ブラウザ内で卒業要件を判定します。データの保存・統計利用・公開は行いません。"
            : "同意すると、CSVで卒業要件を判定し、成績と時間割を保存します。評定は科目ごとの統計に利用し、時間割は「みんなの時間割」に掲載します。"}
        </p>

        {/* 同意チェック */}
        <div className="gradCheckConsentList">
          <label className="gradCheckConsentRow">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              aria-describedby="grad-check-consent-summary"
              required
            />
            データの取り扱いに同意する
            <span className="gradCheckBadgeRequired" aria-hidden="true">必須</span>
          </label>

          <button
            type="button"
            className="gradCheckGuideLink"
            onClick={onOpenGuide}
          >
            <CircleQuestionMark aria-hidden="true" />
            CSVの取得方法・データの取り扱い詳細はこちら
          </button>
        </div>

        {/* 下部ボタン */}
        <div className="gradCheckModalActions">
          <button type="button" className="gradCheckCancelBtn" onClick={onClose}>
            キャンセル
          </button>
          <button
            type="button"
            className="gradCheckStartBtn"
            disabled={!agreed || isProcessing}
            onClick={onStart}
          >
            {isProcessing ? "解析しています..." : "チェックを開始する"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default GraduationCheckConsentModal;

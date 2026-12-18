import { useEffect, useState } from "react";
import { Check, CircleQuestionMark, FileSpreadsheet, FileText, X } from "lucide-react";
import "../../styles/class/GraduationCheck.css";

type Props = {
  guest?: boolean;
  testMode?: boolean;
  /** アップロード済みファイル名（未取得時は呼び出し側でダミーを渡す） */
  fileName: string;
  isProcessing: boolean;
  onClose: () => void;
  /** 「データを変更」：モーダルを閉じてファイルを選び直す */
  onChangeFile: () => void;
  /** CSV取得方法モーダル（C）を開く */
  onOpenGuide: () => void;
  onStart: (sharePublic: boolean) => void;
};

const policyItems = [
  "CSVに含まれる科目を開講年度ごとに分け、学類・専攻・入学年度・科目・科目区分・単位数・評定・時間割を保存します。",
  "評定は科目ごとに集計し、10件以上で統計を表示します。個別の評定は公開しません。",
  "CSVファイル自体やCSV内の氏名・学籍番号・メールアドレスは保存しません。",
];

// データ取り扱い確認ポップアップ（B）
// チェックボックスは開くたびに初期状態OFF（本コンポーネントの再マウントで担保）
function GraduationCheckConsentModal({
  guest = false,
  testMode = false,
  fileName,
  isProcessing,
  onClose,
  onChangeFile,
  onOpenGuide,
  onStart,
}: Props) {
  const [agreedRequired, setAgreedRequired] = useState(false);
  const [sharePublic, setSharePublic] = useState(false);
  const notices = testMode
    ? ["テストモードでは判定のみ行い、データの保存・統計利用・公開は行いません。"]
    : [...policyItems, guest
      ? "未ログインの場合はアカウントに紐付けずに保存します。"
      : "ログイン中は本人履歴として保存し、同じ年度の履歴を更新します。"];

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

        {/* このチェックでのデータの扱い */}
        <div className="gradCheckPolicyBox">
          <p className="gradCheckPolicyBoxTitle">このチェックでのデータの扱い</p>
          {notices.map((item) => (
            <p className="gradCheckPolicyItem" key={item}>
              <Check aria-hidden="true" />
              {item}
            </p>
          ))}
        </div>

        {/* 同意チェック */}
        <div className="gradCheckConsentList">
          <label className="gradCheckConsentRow">
            <input
              type="checkbox"
              checked={agreedRequired}
              onChange={(e) => setAgreedRequired(e.target.checked)}
            />
            {testMode
              ? "CSVを卒業要件の判定に利用することに同意します"
              : "CSVによる卒業要件の判定と、成績・時間割の保存および統計利用に同意します"}
            <span className="gradCheckBadgeRequired">必須</span>
          </label>

          <div>
            {!testMode && (
              <>
                <label className="gradCheckConsentRow">
                  <input
                    type="checkbox"
                    checked={sharePublic}
                    onChange={(e) => setSharePublic(e.target.checked)}
                  />
                  「みんなの時間割」への掲載に同意します
                  <span className="gradCheckBadgeOptional">任意</span>
                </label>
                <p className="gradCheckConsentNote">
                  チェックした場合、保存した時間割を掲載します。掲載内容には所属・入学年度・履修科目・取得単位数が含まれます。
                </p>
              </>
            )}
            <button
              type="button"
              className="gradCheckGuideLink"
              onClick={onOpenGuide}
            >
              <CircleQuestionMark aria-hidden="true" />
              CSVの取得方法・データの取り扱い詳細はこちら
            </button>
          </div>
        </div>

        {/* 下部ボタン */}
        <div className="gradCheckModalActions">
          <button type="button" className="gradCheckCancelBtn" onClick={onClose}>
            キャンセル
          </button>
          <button
            type="button"
            className="gradCheckStartBtn"
            disabled={!agreedRequired || isProcessing}
            onClick={() => onStart(sharePublic)}
          >
            {isProcessing ? "解析しています..." : "チェックを開始する"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default GraduationCheckConsentModal;

import { useEffect, useRef } from "react";
import { FileSpreadsheet, X } from "lucide-react";
import "../../styles/class/GraduationCheck.css";

type Props = {
  onClose: () => void;
  testMode?: boolean;
};

function GraduationCheckCsvGuideModal({ onClose, testMode = false }: Props) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    closeButtonRef.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div className="gradCheckModalOverlay" onClick={onClose}>
      <div
        className="gradCheckModalPanel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="grad-check-guide-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="gradCheckModalClose"
          aria-label="閉じる"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>

        <div className="gradCheckModalHeader gradCheckGuideHeader">
          <FileSpreadsheet className="gradCheckModalHeaderIcon" aria-hidden="true" />
          <h2 className="gradCheckModalTitle" id="grad-check-guide-title">
            成績CSVの取得方法・ファイルの例
          </h2>
        </div>
        <ol className="gradCheckGuideSteps" role="list">
          <li>
            <span className="gradCheckStepNumber" aria-hidden="true">1</span>
            <div>
              <h3 className="gradCheckStepTitle">TWINSで「成績」を開く</h3>
              <p className="gradCheckModalSub">TWINSにログインし、「成績」の画面を開きます。</p>
            </div>
          </li>
          <li>
            <span className="gradCheckStepNumber" aria-hidden="true">2</span>
            <div>
              <h3 className="gradCheckStepTitle">全年度のCSVをダウンロード</h3>
              <p className="gradCheckModalSub">成績の一覧からCSVをダウンロードします。年度などの絞り込みがある場合は、全年度の成績が含まれる状態にしてください。</p>
            </div>
          </li>
          <li>
            <span className="gradCheckStepNumber" aria-hidden="true">3</span>
            <div>
              <h3 className="gradCheckStepTitle">そのままここへ</h3>
              <p className="gradCheckModalSub">取得した.csvファイルを、そのまま「成績CSVをアップロード」の欄で選択します。履修登録用のCSVやPDFでは読み込めません。</p>
            </div>
          </li>
        </ol>

        <section className="gradCheckGuidePolicy" aria-labelledby="grad-check-guide-policy">
          <h3 className="gradCheckStepTitle" id="grad-check-guide-policy">データの取り扱い</h3>
          {testMode ? (
            <p className="gradCheckModalSub">
              テストモードでは、CSVの読み取りと卒業要件の判定をブラウザ内で行います。成績と時間割の保存、評定の統計利用、「みんなの時間割」への掲載は行いません。
            </p>
          ) : (
            <ul className="gradCheckGuidePolicyList">
              <li>
                <strong>卒業要件の判定と保存</strong>
                <p className="gradCheckModalSub">成績CSVで卒業要件を判定し、開講年度ごとに学類・専攻・入学年度・科目・科目区分・単位数・評定・時間割を保存します。CSVファイル自体や、CSV内の氏名・学籍番号・メールアドレスは保存しません。</p>
                <p className="gradCheckModalSub">ログイン中は本人の履歴として保存し、同じ年度の履歴を更新します。未ログインの場合はアカウントに紐付けずに保存します。</p>
              </li>
              <li>
                <strong>評定の統計利用</strong>
                <p className="gradCheckModalSub">評定は科目ごとに集計し、10件以上で統計を表示します。個別の評定は公開しません。</p>
              </li>
              <li>
                <strong>「みんなの時間割」への掲載</strong>
                <p className="gradCheckModalSub">保存した時間割を掲載します。掲載内容には所属・入学年度・履修科目・取得単位数が含まれます。</p>
              </li>
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default GraduationCheckCsvGuideModal;

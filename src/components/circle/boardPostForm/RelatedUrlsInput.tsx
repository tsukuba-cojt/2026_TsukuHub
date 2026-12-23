import { Link2, Plus, Trash2 } from "lucide-react";
import { RELATED_URL_MAX, createRelatedUrlRow, type RelatedUrlRow } from "./boardPostFormState";

type Props = {
  rows: RelatedUrlRow[];
  onChange: (rows: RelatedUrlRow[]) => void;
  /** 行の入力欄から離れたとき（その行のエラーを出し始める） */
  onRowBlur: (rowId: string) => void;
  /** 行ごとのエラー（表示してよいものだけ渡す） */
  rowErrors: Record<string, string>;
};

// 関連リンク（申込フォーム、SNS など）の入力行。「＋ リンクを追加」で行を増やせる。
export default function RelatedUrlsInput({ rows, onChange, onRowBlur, rowErrors }: Props) {
  return (
    <div className="boardPostSchedules">
      {rows.map((row, index) => {
        const error = rowErrors[row.id];
        const label = `関連リンク${index + 1}件目`;
        return (
          <div className="boardPostScheduleItem" key={row.id}>
            <div className="boardPostScheduleRow">
              <div className="reviewFormSelectWrap boardPostLinkInput">
                <Link2 className="reviewFormSelectIcon" aria-hidden="true" />
                <input
                  id={index === 0 ? "boardPostRelatedUrl" : undefined}
                  type="url"
                  className={`boardPostInput hasIcon${error ? " isInvalid" : ""}`}
                  placeholder="申込フォームや SNS の URL"
                  aria-label={index === 0 ? undefined : label}
                  aria-invalid={Boolean(error)}
                  value={row.url}
                  onChange={(e) =>
                    onChange(rows.map((item) => (item.id === row.id ? { ...item, url: e.target.value } : item)))
                  }
                  onBlur={() => onRowBlur(row.id)}
                />
              </div>
              {index > 0 ? (
                <button
                  type="button"
                  className="boardPostIconBtn"
                  aria-label={`${label}を削除`}
                  onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              ) : (
                <span className="boardPostIconBtnSpacer" aria-hidden="true" />
              )}
            </div>
            {error && <p className="reviewFormError">{error}</p>}
          </div>
        );
      })}
      {rows.length < RELATED_URL_MAX && (
        <button
          type="button"
          className="boardPostAddBtn"
          onClick={() => onChange([...rows, createRelatedUrlRow()])}
        >
          <Plus aria-hidden="true" />
          リンクを追加
        </button>
      )}
    </div>
  );
}

import { CalendarDays, Clock, Plus, Trash2 } from "lucide-react";
import { createScheduleRow, type ScheduleRow } from "./boardPostFormState";

type Props = {
  rows: ScheduleRow[];
  onChange: (rows: ScheduleRow[]) => void;
  /** 行の入力欄から離れたとき（その行のエラーを出し始める） */
  onRowBlur: (rowId: string) => void;
  /** 行を削除したとき（日時 0 件のエラーを出し始める） */
  onRemove: () => void;
  /** true なら 1 行目も削除できる（お知らせは日時 0 件で投稿できる） */
  allowEmpty: boolean;
  /** 行ごとのエラー（表示してよいものだけ渡す） */
  rowErrors: Record<string, string>;
};

// 日時の入力行（日付・開始時刻・終了時刻）。「＋ 日程を追加」で行を増やせる。
export default function ScheduleRowsInput({ rows, onChange, onRowBlur, onRemove, allowEmpty, rowErrors }: Props) {
  const updateRow = (id: string, patch: Partial<ScheduleRow>) => {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  return (
    <div className="boardPostSchedules">
      {rows.map((row, index) => {
        const error = rowErrors[row.id];
        const canRemove = index > 0 || allowEmpty;
        const label = `${index + 1}件目の日程`;
        return (
          <div className="boardPostScheduleItem" key={row.id}>
            <div className="boardPostScheduleRow" role="group" aria-label={label}>
              <div className="reviewFormSelectWrap boardPostScheduleDate">
                <CalendarDays className="reviewFormSelectIcon" aria-hidden="true" />
                <input
                  type="date"
                  className={`boardPostInput hasIcon${row.date ? "" : " isEmpty"}${error ? " isInvalid" : ""}`}
                  aria-label={`${label}：日付（必須）`}
                  aria-invalid={Boolean(error)}
                  value={row.date}
                  onChange={(e) => updateRow(row.id, { date: e.target.value })}
                  onBlur={() => onRowBlur(row.id)}
                />
              </div>
              <div className="reviewFormSelectWrap boardPostScheduleTime">
                <Clock className="reviewFormSelectIcon" aria-hidden="true" />
                <input
                  type="time"
                  className={`boardPostInput hasIcon${row.startTime ? "" : " isEmpty"}`}
                  aria-label={`${label}：開始時刻（任意）`}
                  value={row.startTime}
                  onChange={(e) => updateRow(row.id, { startTime: e.target.value })}
                  onBlur={() => onRowBlur(row.id)}
                />
              </div>
              <span className="boardPostScheduleTilde" aria-hidden="true">〜</span>
              <div className="reviewFormSelectWrap boardPostScheduleTime">
                <Clock className="reviewFormSelectIcon" aria-hidden="true" />
                <input
                  type="time"
                  className={`boardPostInput hasIcon${row.endTime ? "" : " isEmpty"}${error && row.date ? " isInvalid" : ""}`}
                  aria-label={`${label}：終了時刻（任意）`}
                  value={row.endTime}
                  onChange={(e) => updateRow(row.id, { endTime: e.target.value })}
                  onBlur={() => onRowBlur(row.id)}
                />
              </div>
              {canRemove ? (
                <button
                  type="button"
                  className="boardPostIconBtn"
                  aria-label={`${label}を削除`}
                  onClick={() => {
                    onChange(rows.filter((item) => item.id !== row.id));
                    onRemove();
                  }}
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
      <button
        type="button"
        className="boardPostAddBtn"
        onClick={() => onChange([...rows, createScheduleRow()])}
      >
        <Plus aria-hidden="true" />
        日程を追加
      </button>
    </div>
  );
}

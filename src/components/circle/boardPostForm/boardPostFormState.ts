import { DEFAULT_AVATAR_COLOR } from "../../../lib/userProfile";
import {
  formatScheduleSummary,
  isCircleBoardCategory,
  toLocalIsoDate,
  type CircleBoardCategory,
  type CircleBoardPost,
  type CircleBoardScheduleSlot,
} from "../circleBoardPosts";
import type { CircleBoardPostPayload } from "../../../services/circleManagementService";

// サークル掲示板のイベント投稿ページ（/circles/board/new）のフォーム状態とバリデーション。
// 画面から切り離した純粋関数にして、テストで確かめられるようにしている。
// 団体名は入力させない（サーバーがサークル管理者のセッションの担当サークルから決める）。

// 文字数・件数の上限。DB の check 制約（20261223100000_circle_board_posts.sql）とそろえる
export const TITLE_MAX = 40;
export const DETAIL_MAX = 1000;
export const RELATED_URL_MAX = 5;

export type ScheduleRow = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
};

export type RelatedUrlRow = {
  id: string;
  url: string;
};

export type BoardPostFormValues = {
  genre: CircleBoardCategory | null;
  title: string;
  schedules: ScheduleRow[];
  online: boolean;
  place: string;
  onlineUrl: string;
  detail: string;
  relatedUrls: RelatedUrlRow[];
  applicationDeadline: string;
};

export type FieldKey = "genre" | "title" | "schedules" | "place" | "detail";

export type BoardPostFormErrors = Partial<Record<FieldKey, string>> & {
  // 日時の行ごとのエラー（行 id → メッセージ）
  scheduleRows?: Record<string, string>;
  // 関連リンクの行ごとのエラー（行 id → メッセージ）
  relatedUrlRows?: Record<string, string>;
};

let rowSeq = 0;
export function createScheduleRow(): ScheduleRow {
  rowSeq += 1;
  return { id: `schedule-${rowSeq}`, date: "", startTime: "", endTime: "" };
}

let linkSeq = 0;
export function createRelatedUrlRow(): RelatedUrlRow {
  linkSeq += 1;
  return { id: `related-url-${linkSeq}`, url: "" };
}

export function createInitialValues(): BoardPostFormValues {
  return {
    genre: null,
    title: "",
    schedules: [createScheduleRow()],
    online: false,
    place: "",
    onlineUrl: "",
    detail: "",
    relatedUrls: [createRelatedUrlRow()],
    applicationDeadline: "",
  };
}

// お知らせのときは日時と場所を任意にする
export const isScheduleAndPlaceOptional = (genre: CircleBoardCategory | null) =>
  genre === "notice";

// 申込締切はジャンルが新歓・メンバー募集のときだけ使う
export const hasApplicationDeadline = (genre: CircleBoardCategory | null) =>
  genre === "shinkan" || genre === "recruit";

export function isValidHttpUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateBoardPost(values: BoardPostFormValues): BoardPostFormErrors {
  const errors: BoardPostFormErrors = {};
  const optional = isScheduleAndPlaceOptional(values.genre);

  if (!values.genre) errors.genre = "ジャンルを選択してください";

  const title = values.title.trim();
  if (!title) errors.title = "タイトルを入力してください";
  else if (title.length > TITLE_MAX) errors.title = `タイトルは${TITLE_MAX}字以内で入力してください`;

  if (!optional && values.schedules.length === 0) {
    errors.schedules = "日時を1件以上入力してください";
  }
  const rowErrors: Record<string, string> = {};
  for (const row of values.schedules) {
    if (!row.date) rowErrors[row.id] = "日付を入力してください";
    else if (row.startTime && row.endTime && row.endTime < row.startTime) {
      rowErrors[row.id] = "終了時刻は開始時刻より後にしてください";
    }
  }
  if (Object.keys(rowErrors).length > 0) errors.scheduleRows = rowErrors;

  if (values.online) {
    const url = values.onlineUrl.trim();
    if (!url) {
      if (!optional) errors.place = "オンライン開催の URL を入力してください";
    } else if (!isValidHttpUrl(url)) {
      errors.place = "URL の形式が正しくありません（https:// から入力してください）";
    }
  } else if (!optional && !values.place.trim()) {
    errors.place = "場所を入力してください";
  }

  if (values.detail.length > DETAIL_MAX) {
    errors.detail = `詳細は${DETAIL_MAX}字以内で入力してください`;
  }

  const urlRowErrors: Record<string, string> = {};
  for (const row of values.relatedUrls) {
    const url = row.url.trim();
    if (url && !isValidHttpUrl(url)) {
      urlRowErrors[row.id] = "URL の形式が正しくありません（https:// から入力してください）";
    }
  }
  if (Object.keys(urlRowErrors).length > 0) errors.relatedUrlRows = urlRowErrors;

  return errors;
}

export const hasErrors = (errors: BoardPostFormErrors) =>
  Object.keys(errors).some((key) => key !== "scheduleRows" && key !== "relatedUrlRows") ||
  Object.keys(errors.scheduleRows ?? {}).length > 0 ||
  Object.keys(errors.relatedUrlRows ?? {}).length > 0;

// 「投稿する」を押せるか：必須項目がそろっているか（形式のチェックは送信時に行う）
export function isRequiredFilled(values: BoardPostFormValues) {
  const optional = isScheduleAndPlaceOptional(values.genre);
  if (!values.genre || !values.title.trim()) return false;
  if (!optional && values.schedules.length === 0) return false;
  if (values.schedules.some((row) => !row.date)) return false;
  if (!optional && !(values.online ? values.onlineUrl.trim() : values.place.trim())) return false;
  return true;
}

// 入力済みの項目があるか（キャンセル時の確認ダイアログに使う）
export function isDirty(values: BoardPostFormValues, initial: BoardPostFormValues) {
  if (values.genre !== initial.genre || values.online !== initial.online) return true;
  const textKeys = ["title", "place", "onlineUrl", "detail", "applicationDeadline"] as const;
  if (textKeys.some((key) => values[key].trim() !== initial[key].trim())) return true;
  if (values.relatedUrls.some((row) => row.url.trim())) return true;
  return values.schedules.some((row) => row.date || row.startTime || row.endTime);
}

// 日程を日付順（同じ日は開始時刻順）に並べ替えて保存用の形にする
export function toScheduleSlots(rows: ScheduleRow[]): CircleBoardScheduleSlot[] {
  return rows
    .filter((row) => row.date)
    .map((row) => ({
      date: row.date,
      ...(row.startTime ? { startTime: row.startTime } : {}),
      ...(row.endTime ? { endTime: row.endTime } : {}),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
}

// サーバーに送る内容。団体名・circle_id は含めない
export function toCreatePayload(values: BoardPostFormValues & { genre: CircleBoardCategory }): CircleBoardPostPayload {
  const onlineUrl = values.online ? values.onlineUrl.trim() : "";
  const place = values.online ? "" : values.place.trim();
  const detail = values.detail.trim();
  const deadline = hasApplicationDeadline(values.genre) ? values.applicationDeadline : "";
  return {
    category: values.genre,
    title: values.title.trim(),
    schedules: toScheduleSlots(values.schedules),
    ...(place ? { place } : {}),
    ...(onlineUrl ? { onlineUrl } : {}),
    ...(detail ? { detail } : {}),
    relatedUrls: values.relatedUrls.map((row) => row.url.trim()).filter(Boolean),
    ...(deadline ? { applicationDeadline: deadline } : {}),
  };
}

// プレビュー用に掲示板カードの形を作る（団体名はセッションの担当サークル名）
export function buildPreviewPost(
  values: BoardPostFormValues & { genre: CircleBoardCategory },
  options: { organizationName: string; now?: Date },
): CircleBoardPost {
  const payload = toCreatePayload(values);
  return {
    id: "preview",
    category: values.genre,
    title: payload.title,
    schedule: formatScheduleSummary(payload.schedules),
    place: payload.place ?? (payload.onlineUrl ? "オンライン" : undefined),
    organizationName: options.organizationName,
    organizationColor: DEFAULT_AVATAR_COLOR,
    // TODO: 画像のアップロードは未実装。常にグレーのプレースホルダー
    imageUrl: null,
    postedAt: toLocalIsoDate(options.now ?? new Date()),
  };
}

// ── 送信時にセッションが切れていたときの入力内容の一時保存（sessionStorage） ──
const DRAFT_STORAGE_KEY = "tsukuhub-circle-board-post-draft";

export function saveBoardPostDraft(values: BoardPostFormValues) {
  try {
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(values));
  } catch {
    // 保存できなくてもログインへの移動は続ける
  }
}

export function clearBoardPostDraft() {
  try {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // 何もしない
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const str = (value: unknown) => (typeof value === "string" ? value : "");

// 保存した入力内容を読み出す。形が壊れていれば null（行の id は振り直す）
export function loadBoardPostDraft(): BoardPostFormValues | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data)) return null;
    const schedules = Array.isArray(data.schedules) ? data.schedules.filter(isRecord) : [];
    const relatedUrls = Array.isArray(data.relatedUrls) ? data.relatedUrls.filter(isRecord) : [];
    return {
      genre: isCircleBoardCategory(data.genre) ? data.genre : null,
      title: str(data.title),
      schedules: schedules.map((row) => ({
        ...createScheduleRow(), date: str(row.date), startTime: str(row.startTime), endTime: str(row.endTime),
      })),
      online: data.online === true,
      place: str(data.place),
      onlineUrl: str(data.onlineUrl),
      detail: str(data.detail),
      relatedUrls: relatedUrls.length > 0
        ? relatedUrls.map((row) => ({ ...createRelatedUrlRow(), url: str(row.url) }))
        : [createRelatedUrlRow()],
      applicationDeadline: str(data.applicationDeadline),
    };
  } catch {
    return null;
  }
}

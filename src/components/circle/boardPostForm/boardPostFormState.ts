import { DEFAULT_AVATAR_COLOR } from "../../../lib/userProfile";
import type {
  CircleBoardCategory,
  CircleBoardPost,
  CircleBoardScheduleSlot,
} from "../mockCircleBoardPosts";

// サークル掲示板のイベント投稿ページ（/circles/board/new）のフォーム状態とバリデーション。
// 画面から切り離した純粋関数にして、テストで確かめられるようにしている。

// 文字数の上限（掲示板のテーブル設計が決まるまでの仮の値）
export const TITLE_MAX = 40;
export const DETAIL_MAX = 1000;
// サムネイル画像の上限（アップロード先が決まるまでの仮の値）
export const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024;
// 関連リンクの上限件数（仮の値）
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
  organizationName: string;
  detail: string;
  relatedUrls: RelatedUrlRow[];
  applicationDeadline: string;
};

export type FieldKey =
  | "genre"
  | "title"
  | "schedules"
  | "place"
  | "organizationName"
  | "detail";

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

export function createInitialValues(organizationName = ""): BoardPostFormValues {
  return {
    genre: null,
    title: "",
    schedules: [createScheduleRow()],
    online: false,
    place: "",
    onlineUrl: "",
    organizationName,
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

  if (!values.organizationName.trim()) errors.organizationName = "団体名を入力してください";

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
  if (!values.genre || !values.title.trim() || !values.organizationName.trim()) return false;
  if (!optional && values.schedules.length === 0) return false;
  if (values.schedules.some((row) => !row.date)) return false;
  if (!optional && !(values.online ? values.onlineUrl.trim() : values.place.trim())) return false;
  return true;
}

// 入力済みの項目があるか（キャンセル時の確認ダイアログに使う）
export function isDirty(values: BoardPostFormValues, initial: BoardPostFormValues, hasThumbnail: boolean) {
  if (hasThumbnail) return true;
  if (values.genre !== initial.genre || values.online !== initial.online) return true;
  const textKeys = ["title", "place", "onlineUrl", "organizationName", "detail", "applicationDeadline"] as const;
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

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// "2026-12-19" + 18:00〜20:00 → "12/19（土）18:00〜20:00"（掲示板の既存データと同じ書き方）
export function formatScheduleSlot(slot: CircleBoardScheduleSlot) {
  const [year, month, day] = slot.date.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  let text = `${month}/${day}（${weekday}）`;
  if (slot.startTime || slot.endTime) {
    text += `${slot.startTime ?? ""}〜${slot.endTime ?? ""}`;
  }
  return text;
}

// 掲示板カードに出す 1 行の日程。複数あるときは最初の日程＋件数にする
export function formatScheduleSummary(slots: CircleBoardScheduleSlot[]) {
  if (slots.length === 0) return undefined;
  const first = formatScheduleSlot(slots[0]);
  return slots.length > 1 ? `${first} ほか${slots.length - 1}日程` : first;
}

const toIsoDate = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// フォームの値から掲示板の投稿データを作る（プレビューと送信で共通）
export function buildBoardPost(
  values: BoardPostFormValues & { genre: CircleBoardCategory },
  options: { id: string; imageUrl: string | null; now?: Date },
): CircleBoardPost {
  const slots = toScheduleSlots(values.schedules);
  const onlineUrl = values.online ? values.onlineUrl.trim() : "";
  const place = values.online ? (onlineUrl ? "オンライン" : "") : values.place.trim();
  const detail = values.detail.trim();
  const relatedUrls = values.relatedUrls.map((row) => row.url.trim()).filter(Boolean);
  const deadline = hasApplicationDeadline(values.genre) ? values.applicationDeadline : "";

  return {
    id: options.id,
    category: values.genre,
    title: values.title.trim(),
    schedule: formatScheduleSummary(slots),
    place: place || undefined,
    organizationName: values.organizationName.trim(),
    // TODO: 団体の情報（アバター色）が取れるようになったら差し替える。現状はグレー固定
    organizationColor: DEFAULT_AVATAR_COLOR,
    imageUrl: options.imageUrl,
    postedAt: toIsoDate(options.now ?? new Date()),
    ...(slots.length > 0 ? { schedules: slots } : {}),
    ...(onlineUrl ? { onlineUrl } : {}),
    ...(detail ? { detail } : {}),
    ...(relatedUrls.length > 0 ? { relatedUrls } : {}),
    ...(deadline ? { applicationDeadline: deadline } : {}),
  };
}

// TODO: 掲示板のテーブル・API ができたら実際の保存処理に置き換える。
// 現状はモック（少し待って成功を返すだけで、掲示板の一覧には反映されない）。
export async function submitCircleBoardPost(post: CircleBoardPost): Promise<CircleBoardPost> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return post;
}

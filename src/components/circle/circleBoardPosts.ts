import type { AvatarColor } from "../../lib/userProfile";

// サークル掲示板（/circles トップ）の投稿データの型とカテゴリ定義。
// 投稿は DB（public.circle_board_posts）から読む。取得は services/circleBoardService.ts。

// DB の category の値（event / live / shinkan / recruit / notice）と画面の表示名の対応は、ここ 1 か所で定義する。
// DB 側の check 制約（supabase/migrations/20261223100000_circle_board_posts.sql）と値をそろえること。
export type CircleBoardCategory = "event" | "live" | "shinkan" | "recruit" | "notice";

// フィルターチップ・投稿フォームのジャンルの並び順。表示名はバッジと共通。
export const circleBoardCategories: { value: CircleBoardCategory; label: string }[] = [
  { value: "event", label: "イベント" },
  { value: "live", label: "ライブ・公演" },
  { value: "shinkan", label: "新歓" },
  { value: "recruit", label: "メンバー募集" },
  { value: "notice", label: "お知らせ" },
];

export const circleBoardCategoryLabel: Record<CircleBoardCategory, string> = Object.fromEntries(
  circleBoardCategories.map(({ value, label }) => [value, label]),
) as Record<CircleBoardCategory, string>;

export const isCircleBoardCategory = (value: unknown): value is CircleBoardCategory =>
  circleBoardCategories.some((category) => category.value === value);

// 投稿の日程 1 件分（日付順に並べて保存する）
export type CircleBoardScheduleSlot = {
  date: string; // ISO 日付（YYYY-MM-DD）
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
};

export type CircleBoardPost = {
  id: string;
  category: CircleBoardCategory;
  title: string;
  // 表示用の日程（例: 12/19（土）18:00〜）。お知らせは日時なしで投稿できるため省略可
  schedule?: string;
  // 場所。お知らせは場所なしで投稿できるため省略可（オンラインのときは「オンライン」）
  place?: string;
  organizationName: string;
  organizationColor: AvatarColor; // 団体アバターの色（lib/userProfile の AVATAR_COLORS）
  imageUrl: string | null; // null のときはグレーのプレースホルダー
  postedAt: string; // ISO 日付
  schedules?: CircleBoardScheduleSlot[];
  onlineUrl?: string; // オンライン開催のときの URL
  // 詳細と関連リンクはプレーンテキストとして扱う（HTML として描画しない）
  detail?: string;
  relatedUrls?: string[]; // 申込フォームや SNS など（複数可）
  applicationDeadline?: string; // ISO 日付。新歓・メンバー募集のみ
};

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// "2026-12-19" + 18:00〜20:00 → "12/19（土）18:00〜20:00"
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

// Date → "YYYY-MM-DD"（ローカル時刻）
export function toLocalIsoDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

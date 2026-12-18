import type { AvatarColor } from "../../lib/userProfile";

// サークル掲示板（/circles トップ）の投稿データ。
// TODO: 掲示板のテーブル・API ができたら、このモックを取得処理に置き換える。

export type CircleBoardCategory = "event" | "live" | "shinkan" | "recruit" | "notice";

// フィルターチップの並び順。表示名はバッジと共通。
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

export type CircleBoardPost = {
  id: string;
  category: CircleBoardCategory;
  title: string;
  schedule: string; // 表示用の日程（例: 12/19（土）〜12/20（日））
  place: string;
  organizationName: string;
  organizationColor: AvatarColor; // 団体アバターの色（lib/userProfile の AVATAR_COLORS）
  imageUrl: string | null; // null のときはグレーのプレースホルダー
  postedAt: string; // ISO 日付
};

export const mockCircleBoardPosts: CircleBoardPost[] = [
  {
    id: "board-1",
    category: "live",
    title: "冬季限定公演『星降る夜に』開催のお知らせ",
    schedule: "12/19（土）〜12/20（日）",
    place: "春日講堂",
    organizationName: "筑波大学演劇部",
    organizationColor: "purple",
    imageUrl: null,
    postedAt: "2026-12-14",
  },
  {
    id: "board-2",
    category: "event",
    title: "軽音祭　出演者募集！",
    schedule: "12/26（土）",
    place: "2E棟前広場",
    organizationName: "軽音楽サークル",
    organizationColor: "pink",
    imageUrl: null,
    postedAt: "2026-12-14",
  },
  {
    id: "board-3",
    category: "shinkan",
    title: "天文同好会新歓のお知らせ",
    schedule: "4/10（土）18:00〜",
    place: "総合研究棟A",
    organizationName: "天文同好会",
    organizationColor: "blue",
    imageUrl: null,
    postedAt: "2026-12-14",
  },
  {
    id: "board-4",
    category: "notice",
    title: "サークル棟の利用について",
    schedule: "12/15（火）〜",
    place: "文化系サークル棟",
    organizationName: "学生生活課",
    organizationColor: "gray",
    imageUrl: null,
    postedAt: "2026-12-13",
  },
  {
    id: "board-5",
    category: "recruit",
    title: "学園祭実行委員　新メンバー募集",
    schedule: "1/8（金）19:00〜",
    place: "1C棟",
    organizationName: "学園祭実行委員会",
    organizationColor: "orange",
    imageUrl: null,
    postedAt: "2026-12-16",
  },
  {
    id: "board-6",
    category: "live",
    title: "アカペラ冬ライブ「Winter Harmony」",
    schedule: "12/23（水）18:30〜",
    place: "大学会館ホール",
    organizationName: "アカペラサークル",
    organizationColor: "yellow",
    imageUrl: null,
    postedAt: "2026-12-17",
  },
];

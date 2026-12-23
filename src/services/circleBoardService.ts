import { supabase } from "../lib/supabase";
import { DEFAULT_AVATAR_COLOR } from "../lib/userProfile";
import {
  formatScheduleSummary,
  isCircleBoardCategory,
  toLocalIsoDate,
  type CircleBoardPost,
  type CircleBoardScheduleSlot,
} from "../components/circle/circleBoardPosts";

// サークル掲示板の投稿の取得。作成はサークル管理者のセッションで行う（circleManagementService.createCircleBoardPost）。

// 一度に表示する件数の上限（ページングは未実装）
const BOARD_POST_LIMIT = 100;

type CircleBoardPostRow = {
  id: string;
  category: string;
  title: string;
  organization_name: string;
  schedules: unknown;
  place: string | null;
  online_url: string | null;
  detail: string | null;
  related_urls: string[] | null;
  application_deadline: string | null;
  created_at: string;
};

const isScheduleSlot = (value: unknown): value is CircleBoardScheduleSlot =>
  Boolean(value) && typeof value === "object" && typeof (value as { date?: unknown }).date === "string";

export function toCircleBoardPost(row: CircleBoardPostRow): CircleBoardPost | null {
  if (!isCircleBoardCategory(row.category)) return null;
  const schedules = Array.isArray(row.schedules) ? row.schedules.filter(isScheduleSlot) : [];
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    schedule: formatScheduleSummary(schedules),
    place: row.place ?? (row.online_url ? "オンライン" : undefined),
    organizationName: row.organization_name,
    // TODO: 団体のアバター色が DB にできたら差し替える。現状はグレー固定
    organizationColor: DEFAULT_AVATAR_COLOR,
    // TODO: 画像のアップロードは未実装。常にグレーのプレースホルダー
    imageUrl: null,
    postedAt: toLocalIsoDate(new Date(row.created_at)),
    ...(schedules.length > 0 ? { schedules } : {}),
    ...(row.online_url ? { onlineUrl: row.online_url } : {}),
    ...(row.detail ? { detail: row.detail } : {}),
    ...(row.related_urls?.length ? { relatedUrls: row.related_urls } : {}),
    ...(row.application_deadline ? { applicationDeadline: row.application_deadline } : {}),
  };
}

export async function listCircleBoardPosts(universityId: string, signal?: AbortSignal) {
  let query = supabase
    .from("circle_board_posts")
    .select("id, category, title, organization_name, schedules, place, online_url, detail, related_urls, application_deadline, created_at")
    .eq("university_id", universityId)
    .order("created_at", { ascending: false })
    .limit(BOARD_POST_LIMIT);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw error;
  return (data as CircleBoardPostRow[]).map(toCircleBoardPost).filter((post): post is CircleBoardPost => post !== null);
}

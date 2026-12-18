import { supabase } from "../lib/supabase";
import { LISTING_PAGE_SIZE } from "../lib/listingSearch";
import type { Circle, CircleCategory, CircleListItem } from "../components/circle/circleDisplay";
import type {
  CircleAffiliationRatioRow, CircleCategoryCode, CircleGradeMemberRow,
  CircleLinkRow, CircleNoticeRow, CirclePublicRow, CircleTagRow,
} from "../types/circle";

const categoryLabels: Record<CircleCategoryCode, CircleCategory> = {
  culture: "文化系", sports: "体育系", academic: "学術系", volunteer: "ボランティア系",
};
const listColumns = "id,name,category,description,members_count,activity_days,image_storage_path,status,circle_tags(kind,name,position)";
export const CIRCLE_BATCH_SIZE = LISTING_PAGE_SIZE * 3;

export type CircleFilters = { name: string; category: CircleCategoryCode | "uncategorized" | ""; activity: string; tags: string[] };
export type CircleSort = "name" | "members";

const contains = (value: string) => `%${value.trim().replace(/[\\%_*]/g, (character) => `\\${character}`)}%`;

type SummaryRow = Pick<CirclePublicRow, "id" | "name" | "category" | "description" |
  "members_count" | "activity_days" | "image_storage_path" | "status"> & {
  circle_tags: Pick<CircleTagRow, "kind" | "name" | "position">[];
};
export type DetailRow = SummaryRow & Pick<CirclePublicRow, "organization_type" | "activity_time" |
  "activity_place" | "fee_description" | "atmosphere_description" | "additional_info"> & {
  circle_grade_members: Pick<CircleGradeMemberRow, "grade" | "program" | "count">[];
  circle_affiliation_ratios: Pick<CircleAffiliationRatioRow, "program" | "name_snapshot" | "percent" | "position">[];
  circle_links: Pick<CircleLinkRow, "label" | "url" | "position">[];
  circle_notices: Pick<CircleNoticeRow, "notice_date" | "title" | "body">[];
};

const byPosition = <T extends { position: number }>(items: T[]) => [...items].sort((a, b) => a.position - b.position);
const tagNames = (row: SummaryRow, kind: CircleTagRow["kind"]) =>
  byPosition(row.circle_tags.filter((tag) => tag.kind === kind)).map((tag) => tag.name);

function toListItem(row: SummaryRow): CircleListItem {
  return {
    id: row.id,
    name: row.name,
    category: row.category ? categoryLabels[row.category] : "未分類",
    description: row.description ?? "",
    tags: tagNames(row, "feature"),
    frequency: row.activity_days ?? "未登録",
    members: row.members_count === null ? "不明" : `${row.members_count}名`,
    memberCount: row.members_count,
    isDraft: row.status === "draft",
    image: row.image_storage_path
      ? supabase.storage.from("circle-images").getPublicUrl(row.image_storage_path).data.publicUrl
      : undefined,
  };
}

export async function listCircles(universityId: string, filters: CircleFilters, sort: CircleSort, offset: number, signal: AbortSignal) {
  // Each alias matches a different required tag. The main embed still returns all card tags.
  const tagAliases = filters.tags.map((_, index) => `tag_filter_${index}`);
  const columns = [listColumns, ...tagAliases.map((alias) => `${alias}:circle_tags!inner()`)].join(",");
  const query = supabase.from("circles").select(columns, { count: "exact" })
    .eq("university_id", universityId).eq("status", "published");

  if (filters.name.trim()) query.ilike("name", contains(filters.name));
  if (filters.activity.trim()) query.ilike("activity_days", contains(filters.activity));
  if (filters.category === "uncategorized") query.is("category", null);
  else if (filters.category) query.eq("category", filters.category);
  tagAliases.forEach((alias, index) => query.eq(`${alias}.kind`, "feature").eq(`${alias}.name`, filters.tags[index]));
  if (sort === "members") query.order("members_count", { ascending: false, nullsFirst: false });

  const { data, error, count } = await query.order("name").order("id")
    .range(offset, offset + CIRCLE_BATCH_SIZE - 1).abortSignal(signal).returns<SummaryRow[]>();
  if (error) throw error;
  return { items: data.map(toListItem), total: count ?? 0 };
}

export async function getCircle(universityId: string, id: string, signal: AbortSignal): Promise<(Circle & CircleListItem) | undefined> {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return undefined;
  const { data, error } = await supabase.from("circles").select(`${listColumns},
    organization_type,activity_time,activity_place,fee_description,atmosphere_description,additional_info,
    circle_grade_members(grade,program,count),circle_affiliation_ratios(program,name_snapshot,percent,position),
    circle_links(label,url,position),circle_notices(notice_date,title,body)`)
    .eq("university_id", universityId).eq("id", id).eq("status", "published")
    .abortSignal(signal).maybeSingle().overrideTypes<DetailRow, { merge: false }>();
  if (error) throw error;
  return data ? toCircleDetail(data) : undefined;
}

export function toCircleDetail(data: DetailRow): Circle & CircleListItem {
  return {
    ...toListItem(data),
    organizationType: data.organization_type === "recognized" ? "公認" : data.organization_type === "unrecognized" ? "非公認" : "不明",
    fee: data.fee_description ?? "不明",
    detail: {
      activityDays: data.activity_days ?? "未登録",
      activityTime: data.activity_time ?? "",
      activityPlace: data.activity_place ?? "未登録",
      notices: [...data.circle_notices].sort((a, b) => b.notice_date.localeCompare(a.notice_date))
        .map(({ notice_date, title, body }) => ({ date: notice_date, title, body: body ?? "" })),
      gradeMembers: data.circle_grade_members.flatMap(({ count, ...grade }) => count === null ? [] : [{ ...grade, count }]),
      facultyRatios: byPosition(data.circle_affiliation_ratios).map(({ name_snapshot, percent, program }) => ({ name: name_snapshot, percent, program })),
      atmosphereTags: tagNames(data, "atmosphere"),
      atmosphereDescription: data.atmosphere_description ?? "",
      links: byPosition(data.circle_links).filter(({ url }) => /^https?:\/\//i.test(url))
        .map(({ label, url }) => ({ label, url, text: url })),
      additionalInfo: data.additional_info ?? undefined,
      reviews: [],
    },
  };
}

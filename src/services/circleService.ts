import { supabase } from "../lib/supabase";
import type {
  Circle,
  CircleCategory,
  CircleGradeMembers,
  CircleNotice,
  CircleFacultyRatio,
} from "../components/circle/mockCircles";

export type CircleEditorInput = {
  circleId: string | null;
  expectedVersion: number | null;
  universityId: string;
  name: string;
  category: CircleCategory;
  description: string;
  membersCount: number;
  activityDays: string;
  activityTime: string;
  activityPlace: string;
  atmosphereDescription: string;
  additionalInfo?: string;
  image: string;
  imageStoragePath: string | null;
  tags: string[];
  atmosphereTags: string[];
  gradeMembers: { program: NonNullable<CircleGradeMembers["program"]>; grade: number; count: number }[];
  facultyRatios: { program: NonNullable<CircleFacultyRatio["program"]>; name: string; percent: number }[];
  links: { label: string; url: string }[];
  notices: CircleNotice[];
};

type CircleRow = {
  id: string;
  name: string;
  category: "culture" | "sports" | "academic" | "volunteer";
  organization_type: "recognized" | "unrecognized";
  description: string;
  members_count: number;
  activity_days: string | null;
  activity_time: string | null;
  activity_place: string | null;
  fee_description: string | null;
  image_storage_path: string | null;
  atmosphere_description: string | null;
  additional_info: string | null;
  version: number;
};

const categoryToDb: Record<CircleCategory, CircleRow["category"]> = {
  文化系: "culture",
  体育系: "sports",
  学術系: "academic",
  ボランティア系: "volunteer",
};

const categoryFromDb: Record<CircleRow["category"], CircleCategory> = {
  culture: "文化系",
  sports: "体育系",
  academic: "学術系",
  volunteer: "ボランティア系",
};

const formatNoticeDate = (date: string) => date.slice(0, 10).replaceAll("-", "/");
const parseNoticeDate = (date: string) => date.replaceAll("/", "-");

const throwIfError = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};

function mapCircle(row: CircleRow, children: {
  grades: { program: "undergraduate" | "graduate"; grade: number; count: number }[];
  ratios: { program: "undergraduate" | "graduate"; name_snapshot: string; percent: number }[];
  tags: { kind: "feature" | "atmosphere"; name: string }[];
  links: { label: string; url: string }[];
  notices: { notice_date: string; title: string; body: string | null }[];
}): Circle {
  const image = row.image_storage_path
    ? supabase.storage.from("circle-images").getPublicUrl(row.image_storage_path).data.publicUrl
    : undefined;
  return {
    id: row.id,
    name: row.name,
    category: categoryFromDb[row.category],
    organizationType: row.organization_type === "recognized" ? "公認" : "非公認",
    description: row.description,
    tags: children.tags.filter((tag) => tag.kind === "feature").map((tag) => tag.name),
    frequency: row.activity_days ?? "",
    members: `${row.members_count}名`,
    fee: row.fee_description ?? "",
    image,
    detail: {
      activityDays: row.activity_days ?? "",
      activityTime: row.activity_time ?? "",
      activityPlace: row.activity_place ?? "",
      notices: children.notices.map((notice) => ({
        date: formatNoticeDate(notice.notice_date),
        title: notice.title,
        body: notice.body ?? "",
      })),
      gradeMembers: children.grades.map((item) => ({
        program: item.program,
        grade: item.grade as CircleGradeMembers["grade"],
        count: item.count,
      })),
      facultyRatios: children.ratios.map((item) => ({
        program: item.program,
        name: item.name_snapshot,
        percent: Number(item.percent),
      })),
      atmosphereTags: children.tags.filter((tag) => tag.kind === "atmosphere").map((tag) => tag.name),
      atmosphereDescription: row.atmosphere_description ?? "",
      links: children.links.map((link) => ({ label: link.label, url: link.url, text: link.url })),
      additionalInfo: row.additional_info ?? undefined,
      reviews: [],
    },
  };
}

export async function getCircleById(circleId: string, universityId: string): Promise<{ circle: Circle; imageStoragePath: string | null; version: number }> {
  const { data: row, error } = await supabase
    .from("circles")
    .select("*")
    .eq("id", circleId)
    .eq("university_id", universityId)
    .maybeSingle();
  throwIfError(error);
  if (!row) throw new Error("サークル情報が見つからないか、閲覧権限がありません。");

  const [grades, ratios, tags, links, notices] = await Promise.all([
    supabase.from("circle_grade_members").select("program, grade, count").eq("circle_id", circleId),
    supabase.from("circle_affiliation_ratios").select("program, name_snapshot, percent").eq("circle_id", circleId).order("position"),
    supabase.from("circle_tags").select("kind, name").eq("circle_id", circleId).order("position"),
    supabase.from("circle_links").select("label, url").eq("circle_id", circleId).order("position"),
    supabase.from("circle_notices").select("notice_date, title, body").eq("circle_id", circleId)
      .order("notice_date", { ascending: false }).order("created_at", { ascending: false }).order("id"),
  ]);
  [grades, ratios, tags, links, notices].forEach((result) => throwIfError(result.error));

  return {
    circle: mapCircle(row as CircleRow, {
      grades: grades.data ?? [],
      ratios: ratios.data ?? [],
      tags: tags.data ?? [],
      links: links.data ?? [],
      notices: notices.data ?? [],
    }),
    imageStoragePath: row.image_storage_path,
    version: row.version,
  };
}

function dataUrlToBlob(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) throw new Error("画像データを読み取れませんでした。画像を選び直してください。");
  const bytes = atob(match[2]);
  const buffer = new Uint8Array(bytes.length);
  for (let index = 0; index < bytes.length; index += 1) buffer[index] = bytes.charCodeAt(index);
  return { blob: new Blob([buffer], { type: match[1] }), mimeType: match[1] };
}

const imageExtension = (mimeType: string) => ({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
}[mimeType] ?? "img");

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "サークル情報を保存できませんでした。";
  if (message.includes("circle_version_conflict")) {
    return "別の編集内容が先に保存されています。最新の情報を読み込み直してから保存してください。";
  }
  if (message.includes("circle_creation_requires_global_admin")) {
    return "新しいサークルの初回登録には全体管理者の権限が必要です。管理者に初回保存を依頼してください。";
  }
  if (message.includes("save_circle_editor_content") || message.includes("PGRST202")) {
    return "保存用SQLがDBに適用されていません。20261124100000_circle_editor_persistence.sqlをSupabase SQL Editorで実行してください。";
  }
  return message;
}

export async function saveCircleEditorContent(input: CircleEditorInput): Promise<string> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  throwIfError(authError);
  if (!auth.user) throw new Error("ログインしてから保存してください。");

  let nextImageStoragePath = input.imageStoragePath;
  let uploadedImagePath: string | null = null;
  if (input.image.startsWith("data:")) {
    const { blob, mimeType } = dataUrlToBlob(input.image);
    uploadedImagePath = `${auth.user.id}/${crypto.randomUUID()}.${imageExtension(mimeType)}`;
    const { error } = await supabase.storage.from("circle-images").upload(uploadedImagePath, blob, {
      contentType: mimeType,
      cacheControl: "3600",
      upsert: false,
    });
    if (error) throw new Error(`画像を保存できませんでした: ${error.message}`);
    nextImageStoragePath = uploadedImagePath;
  } else if (!input.image) {
    nextImageStoragePath = null;
  }

  try {
    const { data: affiliations, error: affiliationError } = await supabase
      .from("academic_affiliations")
      .select("id, program, name")
      .eq("university_id", input.universityId)
      .eq("is_active", true);
    throwIfError(affiliationError);
    const affiliationIdByName = new Map((affiliations ?? []).map((item) => [`${item.program}:${item.name}`, item.id]));

    const { data: savedCircleId, error } = await supabase.rpc("save_circle_editor_content", {
      target_circle_id: input.circleId,
      expected_version: input.expectedVersion,
      target_university_id: input.universityId,
      circle_data: {
        name: input.name,
        category: categoryToDb[input.category],
        description: input.description,
        members_count: input.membersCount,
        activity_days: input.activityDays,
        activity_time: input.activityTime,
        activity_place: input.activityPlace,
        atmosphere_description: input.atmosphereDescription,
        additional_info: input.additionalInfo ?? null,
        image_storage_path: nextImageStoragePath,
      },
      grade_data: input.gradeMembers,
      ratio_data: input.facultyRatios.map((item, position) => ({
        affiliation_id: affiliationIdByName.get(`${item.program}:${item.name}`) ?? null,
        program: item.program,
        name_snapshot: item.name,
        percent: item.percent,
        position,
      })),
      tag_data: [
        ...input.tags.map((name, position) => ({ kind: "feature", name, position })),
        ...input.atmosphereTags.map((name, position) => ({ kind: "atmosphere", name, position })),
      ],
      link_data: input.links.map((item, position) => ({ ...item, position })),
      notice_data: input.notices.map((item) => ({
        notice_date: parseNoticeDate(item.date),
        title: item.title,
        body: item.body.trim() || null,
      })),
    });
    throwIfError(error);
    if (typeof savedCircleId !== "string") throw new Error("保存したサークルIDを取得できませんでした。");

    if (input.imageStoragePath && input.imageStoragePath !== nextImageStoragePath) {
      await supabase.storage.from("circle-images").remove([input.imageStoragePath]);
    }
    return savedCircleId;
  } catch (error) {
    if (uploadedImagePath) await supabase.storage.from("circle-images").remove([uploadedImagePath]);
    throw new Error(errorMessage(error));
  }
}

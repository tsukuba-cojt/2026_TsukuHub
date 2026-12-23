import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import type { CircleAffiliationRatio, CircleRow, CircleSaveInput } from "../types/circle";
import type { DetailRow } from "./circleService";

type AssignedCircle = Pick<CircleRow, "id" | "name" | "status"> & { role: "owner" };
const sessionStorageKey = "tsukuhub-circle-management-session";

export function getStoredCircleSession() {
  try {
    return sessionStorage.getItem(sessionStorageKey);
  } catch {
    return null;
  }
}

export function storeCircleSession(token: string | null) {
  try {
    if (token) sessionStorage.setItem(sessionStorageKey, token);
    else sessionStorage.removeItem(sessionStorageKey);
  } catch {
    // The current page can still use its in-memory session.
  }
}

export async function signInCircleManagement(universitySlug: string, accountName: string, password: string) {
  const { data, error } = await supabase.functions.invoke<{ token: string }>("circle-management-auth", {
    body: { action: "login", universitySlug, accountName, password },
  });
  if (error) throw error;
  if (!data?.token) throw new Error("Missing circle session token");
  return data.token;
}

export async function listAssignedCircles(universitySlug: string, token: string, signal: AbortSignal) {
  const { data, error } = await supabase.functions.invoke<{ circles: AssignedCircle[] }>("circle-management-auth", {
    body: { action: "session", universitySlug, token }, signal,
  });
  if (error instanceof FunctionsHttpError && error.context.status === 401) return null;
  if (error) throw error;
  if (!data) throw new Error("Missing circle session response");
  return data.circles;
}

export async function signOutCircleManagement(token: string) {
  const { error } = await supabase.functions.invoke("circle-management-auth", {
    body: { action: "logout", token },
  });
  if (error) throw error;
}

export type CircleEditorRow = DetailRow & Pick<CircleRow, "version"> & {
  circle_affiliation_ratios: CircleAffiliationRatio[];
};
export type CircleEditorChanges = Omit<CircleSaveInput, "circle_id" | "fields"> & {
  fields: Omit<CircleSaveInput["fields"], "image_storage_path" | "activity_status" | "fee_description" | "additional_info">;
};

export async function getCircleEditor(universitySlug: string, token: string, circleId: string, signal: AbortSignal) {
  const { data, error } = await supabase.functions.invoke<{ circle: CircleEditorRow }>("circle-management-auth", {
    body: { action: "editor", universitySlug, token, circleId }, signal,
  });
  if (error instanceof FunctionsHttpError && [401, 404].includes(error.context.status)) return null;
  if (error) throw error;
  return data?.circle ?? null;
}

export async function saveCircleEditor(
  universitySlug: string, token: string, circleId: string,
  changes: CircleEditorChanges, image: File | null, removeImage: boolean,
) {
  const request = { action: "save", universitySlug, token, circleId, changes, removeImage };
  let body: typeof request | FormData = request;
  if (image) {
    body = new FormData();
    body.append("request", JSON.stringify(request));
    body.append("image", image);
  }
  const { error } = await supabase.functions.invoke("circle-management-auth", { body });
  if (!error) return;
  const status = error instanceof FunctionsHttpError ? error.context.status : undefined;
  if (status === 409) throw new Error("サークル情報は別の画面で更新されました。入力内容を控えてから再読み込みしてください。");
  if (status === 404 || status === 401) throw new Error("編集権限を確認できませんでした。管理画面からログインし直してください。");
  if (status === 400) throw new Error("入力内容または画像を確認してください。");
  throw new Error("サークル情報を保存できませんでした。時間をおいてもう一度お試しください。");
}

// サークル掲示板への投稿。団体名と circle_id は送らない（サーバーがセッションの担当サークルから決める）
export type CircleBoardPostPayload = {
  category: string;
  title: string;
  schedules: { date: string; startTime?: string; endTime?: string }[];
  place?: string;
  onlineUrl?: string;
  detail?: string;
  relatedUrls: string[];
  applicationDeadline?: string;
};

export type CreateCircleBoardPostResult =
  | { ok: true }
  | { ok: false; reason: "session_expired" | "rate_limited" | "invalid" | "failed" };

export async function createCircleBoardPost(
  universitySlug: string, token: string, post: CircleBoardPostPayload,
): Promise<CreateCircleBoardPostResult> {
  const { error } = await supabase.functions.invoke("circle-management-auth", {
    body: { action: "board_post", universitySlug, token, post },
  });
  if (!error) return { ok: true };
  const status = error instanceof FunctionsHttpError ? error.context.status : undefined;
  if (status === 401) return { ok: false, reason: "session_expired" };
  if (status === 429) return { ok: false, reason: "rate_limited" };
  if (status === 400) return { ok: false, reason: "invalid" };
  return { ok: false, reason: "failed" };
}

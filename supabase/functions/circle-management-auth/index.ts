import { createClient } from "https://esm.sh/@supabase/supabase-js@2.110.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { ...corsHeaders, "Cache-Control": "no-store" } });
const imageExtensions = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["image/gif", "gif"],
]);

// 掲示板の投稿で受け付ける項目だけを取り出す（形の細かい検査は DB 側で行う）
function boardPostInput(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const text = (key: string) => (typeof input[key] === "string" ? input[key] : undefined);
  if (input.schedules !== undefined && !Array.isArray(input.schedules)) return null;
  if (input.relatedUrls !== undefined && !Array.isArray(input.relatedUrls)) return null;
  return {
    category: text("category"),
    title: text("title"),
    schedules: input.schedules ?? [],
    place: text("place"),
    onlineUrl: text("onlineUrl"),
    detail: text("detail"),
    relatedUrls: input.relatedUrls ?? [],
    applicationDeadline: text("applicationDeadline"),
  };
}

export async function handleRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" });

  const form = request.headers.get("content-type")?.startsWith("multipart/form-data")
    ? await request.formData().catch(() => null) : null;
  const body = form ? JSON.parse(String(form.get("request"))) : await request.json().catch(() => null);
  const action: unknown = body?.action;
  const universitySlug = body?.universitySlug;
  const accountName = typeof body?.accountName === "string" ? body.accountName.trim().toLowerCase() : "";
  const password = body?.password;
  const token = body?.token;
  const circleId = body?.circleId;
  if (action !== "login" && action !== "session" && action !== "logout" && action !== "editor" && action !== "save" &&
    action !== "board_post") {
    return json(400, { error: "invalid_request" });
  }
  if (action !== "logout" && (typeof universitySlug !== "string" || !/^[a-z][a-z0-9-]{0,99}$/.test(universitySlug))) {
    return json(400, { error: "invalid_request" });
  }
  if (action === "login" && (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(accountName) ||
    typeof password !== "string" || !password || password.includes("\0") || new TextEncoder().encode(password).length > 72)) {
    return json(401, { error: "invalid_credentials" });
  }
  if (action !== "login" && (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))) {
    return json(401, { error: "invalid_session" });
  }
  if ((action === "editor" || action === "save") &&
    (typeof circleId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(circleId))) {
    return json(404, { error: "circle_not_found" });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const key = (secretKeys ? JSON.parse(secretKeys).default : undefined) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(503, { error: "service_unavailable" });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  switch (action) {
    case "login": {
      const { data, error } = await db.rpc("sign_in_circle_management", {
        university_slug: universitySlug, login_name: accountName, password,
      });
      if (error) return json(503, { error: "service_unavailable" });
      return data ? json(200, { token: data }) : json(401, { error: "invalid_credentials" });
    }
    case "session": {
      const { data, error } = await db.rpc("read_circle_management_session", {
        session_token: token, university_slug: universitySlug,
      });
      if (error) return json(503, { error: "service_unavailable" });
      return data ? json(200, data) : json(401, { error: "invalid_session" });
    }
    case "logout": {
      const { error } = await db.rpc("end_circle_management_session", { session_token: token });
      return error ? json(503, { error: "service_unavailable" }) : json(200, { signedOut: true });
    }
    case "editor": {
      const { data, error } = await db.rpc("read_circle_management_editor", {
        session_token: token, university_slug: universitySlug, target_circle_id: circleId,
      });
      if (error) return json(503, { error: "service_unavailable" });
      return data ? json(200, { circle: data }) : json(404, { error: "circle_not_found" });
    }
    case "board_post": {
      // 団体名と circle_id はクライアントから受け取らない。DB がセッションの担当サークルから決める
      const post = boardPostInput(body?.post);
      if (!post) return json(400, { error: "invalid_request" });
      const { data, error } = await db.rpc("create_circle_board_post", {
        session_token: token, university_slug: universitySlug, post,
      });
      if (!error) return json(200, { id: data });
      if (error.code === "28000") return json(401, { error: "invalid_session" });
      if (error.code === "CB429") return json(429, { error: "rate_limited" });
      if (/^(22|23)/.test(error.code)) return json(400, { error: "invalid_post" });
      return json(503, { error: "service_unavailable" });
    }
    case "save": {
      const { changes, removeImage } = body;
      if (!changes?.fields || typeof changes.fields !== "object" || Array.isArray(changes.fields) ||
        !Number.isInteger(changes.expected_version)) return json(400, { error: "invalid_request" });
      const fields = { ...changes.fields };
      delete fields.image_storage_path;
      if (removeImage === true) fields.image_storage_path = null;
      const image = form?.get("image");
      const bucket = db.storage.from("circle-images");
      let uploadedPath: string | undefined;
      if (image != null) {
        const extension = image instanceof File ? imageExtensions.get(image.type) : undefined;
        if (!(image instanceof File) || !extension || !image.size || image.size > 5 * 1024 * 1024) {
          return json(400, { error: "invalid_image" });
        }
        const { data, error } = await db.rpc("read_circle_management_editor", {
          session_token: token, university_slug: universitySlug, target_circle_id: circleId,
        });
        if (error) return json(503, { error: "service_unavailable" });
        if (!data) return json(404, { error: "circle_not_found" });
        if (data.version !== changes.expected_version) return json(409, { error: "circle_version_conflict" });
        uploadedPath = `circle-management/${circleId}/${crypto.randomUUID()}.${extension}`;
        const upload = await bucket.upload(uploadedPath, image, { contentType: image.type });
        if (upload.error) return json(503, { error: "image_upload_failed" });
        fields.image_storage_path = uploadedPath;
      }
      const { error } = await db.rpc("save_circle_management_editor", {
        session_token: token, university_slug: universitySlug, target_circle_id: circleId,
        changes: { ...changes, fields },
      });
      if (!error) return json(200, { saved: true });
      // A SQLSTATE confirms the transaction was rejected. A transport failure may occur after commit.
      if (uploadedPath && /^[\dA-Z]{5}$/.test(error.code) && !error.code.startsWith("PGRST")) {
        await bucket.remove([uploadedPath]);
      }
      if (error.code === "40001") return json(409, { error: "circle_version_conflict" });
      if (["28000", "42501", "P0002"].includes(error.code)) return json(404, { error: "circle_not_found" });
      if (/^(22|23)/.test(error.code)) return json(400, { error: "invalid_circle_values" });
      return json(503, { error: "service_unavailable" });
    }
  }
}

if (import.meta.main) {
  Deno.serve(async (request) => {
    try {
      return await handleRequest(request);
    } catch {
      return json(503, { error: "service_unavailable" });
    }
  });
}

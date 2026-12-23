import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, existsSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { circleProvisionConfig, issueCircleAccounts, provisionFetch } from "./provision-circle-accounts.mjs";
import { circleAccountEmail, circleAccountName } from "../lib/circleAccount.mjs";

const directories: string[] = [];
const outputFile = () => { const path = mkdtempSync(join(tmpdir(), "circle-provision-test-")); directories.push(path); return join(path, "credentials.json"); };
afterEach(() => {
  for (const path of directories.splice(0)) {
    for (const name of ["credentials.json", "credentials.json.lock", "credentials.json.tmp"]) {
      if (existsSync(join(path, name))) unlinkSync(join(path, name));
    }
    rmdirSync(path);
  }
});

describe("provisioning connection diagnostics", () => {
  const jwt = (role: string, ref = "correctref") =>
    `header.${Buffer.from(JSON.stringify({ role, ref })).toString("base64url")}.signature`;

  it("rejects example URLs and Dashboard URLs before a request can be sent", () => {
    for (const url of ["https://YOUR_PROJECT.supabase.co", "https://project-ref.supabase.co",
      "https://supabase.com/dashboard/project/test", "postgresql://user:password@db.test/postgres"]) {
      expect(() => circleProvisionConfig({ SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" })).toThrow("SUPABASE_URL");
    }
  });

  it("requires a server key and detects mismatched legacy JWT projects without exposing the key", () => {
    const base = { SUPABASE_URL: "https://correctref.supabase.co" };
    for (const key of ["YOUR_SERVICE_ROLE_KEY", "sb_publishable_test", jwt("anon")]) {
      expect(() => circleProvisionConfig({ ...base, SUPABASE_SERVICE_ROLE_KEY: key })).toThrow();
    }
    expect(() => circleProvisionConfig({ ...base, SUPABASE_SERVICE_ROLE_KEY: jwt("service_role", "wrongref") })).toThrow("一致しません");
    expect(circleProvisionConfig({ ...base, SUPABASE_SERVICE_ROLE_KEY: jwt("service_role") }).url).toBe(base.SUPABASE_URL);
    expect(circleProvisionConfig({ ...base, SUPABASE_SECRET_KEY: "sb_secret_test" }).key).toBe("sb_secret_test");
  });

  it("reports the DNS cause without including request secrets in the error", async () => {
    const failure = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("original internal details"), { code: "ENOTFOUND" }),
    });
    const request = provisionFetch(vi.fn().mockRejectedValue(failure) as typeof fetch);
    const result = request("https://correctref.supabase.co/rest/v1/rpc/prepare_circle_account", {
      headers: { apikey: "PRIVATE_SERVER_KEY" }, body: "PRIVATE_PASSWORD",
    });
    await expect(result).rejects.toThrow("ENOTFOUND");
    await expect(result).rejects.not.toThrow(/PRIVATE_SERVER_KEY|PRIVATE_PASSWORD|original internal details/);
  });

  it("keeps an HTTP authentication error distinct from a network failure", async () => {
    const response = new Response("Unauthorized", { status: 401 });
    const request = provisionFetch(vi.fn().mockResolvedValue(response) as typeof fetch);
    expect((await request("https://correctref.supabase.co")).status).toBe(401);
  });
});
const plan = [{ research_key: "tsukuba-001", university_slug: "tsukuba", name: "Sample",
  account_name: "tsukuba-001", email: "tsukuba-001@circle.tsukuhub.com" }];

function mockClient({ loseResponse = false, preexisting = false } = {}) {
  let remote: { id: string; app_metadata: Record<string, string> } | null = preexisting
    ? { id: "existing", app_metadata: { account_type: "circle", circle_account_key: "tsukuba-001", provision_nonce: "other" } } : null;
  const client = {
    rpc: vi.fn(async () => ({ data: { id: "reservation", user_id: remote?.id ?? null }, error: null })),
    auth: { admin: {
      getUserById: vi.fn(async () => ({ data: { user: remote }, error: null })),
      createUser: vi.fn(async (payload: { app_metadata: Record<string, string> }) => {
        remote = { id: "created", app_metadata: payload.app_metadata };
        return loseResponse ? { data: { user: null }, error: { message: "network interrupted" } }
          : { data: { user: remote }, error: null };
      }),
    } },
  };
  return client;
}

describe("circle account issuance", () => {
  it("uses account names, like cafeteria staff, without a user email address", () => {
    expect(circleAccountEmail(" Tsukuba-001 ")).toBe("tsukuba-001@circle.tsukuhub.com");
    expect(circleAccountName("tsukuba-001@circle.tsukuhub.com")).toBe("tsukuba-001");
    expect(() => circleAccountEmail("person@example.com")).toThrow();
  });

  it("issues through Auth Admin with no email verification and reuses the account without password reset", async () => {
    const client = mockClient();
    const path = outputFile();
    const options = { plan, client: client as unknown as SupabaseClient, projectUrl: "https://example.supabase.co", outputFile: path };
    expect((await issueCircleAccounts(options)).created).toBe(1);
    const saved = JSON.parse(readFileSync(path, "utf8"));
    expect(saved.accounts[0].password.length).toBeGreaterThan(32);
    expect(client.auth.admin.createUser.mock.calls[0][0]).toMatchObject({ email_confirm: true,
      app_metadata: { account_type: "circle", circle_account_key: "tsukuba-001" } });
    expect((await issueCircleAccounts(options)).reused).toBe(1);
    expect(client.auth.admin.createUser).toHaveBeenCalledTimes(1);
    expect(JSON.parse(readFileSync(path, "utf8")).accounts[0].password).toBe(saved.accounts[0].password);
  });

  it("recovers after a lost creation response without generating a second password", async () => {
    const client = mockClient({ loseResponse: true });
    const path = outputFile();
    const options = { plan, client: client as unknown as SupabaseClient, projectUrl: "https://example.supabase.co", outputFile: path };
    await expect(issueCircleAccounts(options)).rejects.toThrow("network interrupted");
    const pending = JSON.parse(readFileSync(path, "utf8")).accounts[0].password;
    expect((await issueCircleAccounts(options)).reused).toBe(1);
    expect(JSON.parse(readFileSync(path, "utf8")).accounts[0].password).toBe(pending);
    expect(client.auth.admin.createUser).toHaveBeenCalledTimes(1);
  });

  it("does not invent credentials or modify an existing account whose password is unavailable", async () => {
    const client = mockClient({ preexisting: true });
    const path = outputFile();
    const result = await issueCircleAccounts({ plan, client: client as unknown as SupabaseClient,
      projectUrl: "https://example.supabase.co", outputFile: path });
    expect(result.credentials_unavailable).toBe(1);
    expect(JSON.parse(readFileSync(path, "utf8")).accounts[0].password).toBeUndefined();
    expect(client.auth.admin.createUser).not.toHaveBeenCalled();
  });
});

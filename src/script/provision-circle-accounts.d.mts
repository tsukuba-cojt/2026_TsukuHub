import type { SupabaseClient } from "@supabase/supabase-js";

export type CircleAccountPlan = {
  research_key: string; name: string; university_slug: string; account_name: string; email: string;
};
export function planCircleAccounts(input: unknown): CircleAccountPlan[];
export function circleProvisionConfig(env: Record<string, string | undefined>): {
  url: string; key: string; keyVariable: "SUPABASE_SECRET_KEY" | "SUPABASE_SERVICE_ROLE_KEY";
};
export function provisionFetch(fetcher?: typeof fetch): typeof fetch;
export function issueCircleAccounts(options: {
  plan: CircleAccountPlan[]; client: SupabaseClient; projectUrl: string; outputFile: string;
}): Promise<{ created: number; reused: number; credentials_unavailable: number; output_file: string }>;

import { createClient } from "@supabase/supabase-js";
import { claimPageView, getVisitorId, newId } from "./browserIdentity";
import { sendGaEvent } from "./ga4";
import { featureEventPages, isFunnelEvent, uuidPattern, type AnalyticsEvent, type AnalyticsPage, type FeatureEvent, type FunnelEvent } from "./model";

export const analyticsEnabled = import.meta.env.VITE_ANALYTICS_ENABLED === "true";
let collector: ReturnType<typeof createClient> | undefined;

// An independent anonymous client: neither Supabase auth user ID nor profile metadata
// enters the analytics transport, including when the visitor is signed in.
export function getAnalyticsCollector() {
  collector ??= createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "tsukuhub-analytics-anon",
    },
  });
  return collector;
}

let writeQueue = Promise.resolve();
const sentSteps = new Set<string>();
const lastSearch = new Map<FeatureEvent, number>();

function enqueue(event: AnalyticsEvent, page: AnalyticsPage, flowId?: string) {
  // Allocate once for a logical event. The database also enforces uniqueness.
  const eventId = newId();
  try { sendGaEvent(event, page); } catch { /* Analytics must not interrupt the app. */ }
  writeQueue = writeQueue.then(async () => {
    const visitorId = await getVisitorId();
    const signal = AbortSignal.timeout(10_000);
    const recordEvent = getAnalyticsCollector().rpc as unknown as (
      name: "analytics_record_event",
      args: { p_event_id: string; p_visitor_id: string; p_page: string; p_event: string; p_flow_id: string | null },
    ) => { abortSignal(signal: AbortSignal): PromiseLike<{ error: unknown }> };
    const { error } = await recordEvent("analytics_record_event", {
      p_event_id: eventId,
      p_visitor_id: visitorId,
      p_page: page,
      p_event: event,
      p_flow_id: flowId ?? null,
    }).abortSignal(signal);
    if (error) throw error;
  }).catch(() => { /* Network error or migration not yet applied: fail open for the user. */ });
}

// Preserve navigation order even when the storage lock is queued.
let pageQueue = Promise.resolve();
export function trackPageView(page: AnalyticsPage) {
  if (!analyticsEnabled) return;
  pageQueue = pageQueue.then(async () => {
    if (await claimPageView(page)) enqueue("page_view", page);
  }).catch(() => {});
}

export function trackSearchInteraction(event: "class_search_used" | "circle_search_used") {
  if (!analyticsEnabled) return;
  const now = Date.now();
  if (now - (lastSearch.get(event) ?? 0) < 1_000) return;
  lastSearch.set(event, now);
  enqueue(event, featureEventPages[event]);
}

export function trackGraduationStep(event: FunnelEvent, flowId: string) {
  if (!analyticsEnabled || !isFunnelEvent(event) || !uuidPattern.test(flowId)) return;
  const key = `${flowId}:${event}`;
  if (sentSteps.has(key)) return;
  if (sentSteps.size >= 2_000) {
    const oldest = sentSteps.values().next().value;
    if (oldest) sentSteps.delete(oldest);
  }
  sentSteps.add(key);
  enqueue(event, featureEventPages[event], flowId);
}

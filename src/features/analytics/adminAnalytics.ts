import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { countPresence, presenceTopic, type AnalyticsEvent, type AnalyticsPage, type PageCount } from "./model";

export type AnalyticsPeriod = 7 | 30 | 90;
export type AnalyticsSummary = {
  from: string;
  to: string;
  days: AnalyticsPeriod;
  pv: number;
  uu: number;
  dau: number;
  wau: number;
  mau: number;
  daily: { date: string; pv: number; uu: number }[];
  pages: { page: AnalyticsPage; pv: number; uu: number }[];
  events: { event: AnalyticsEvent; count: number }[];
  retention: { day: number; eligible: number; returned: number; rate: number | null }[];
  funnel: { event: AnalyticsEvent; count: number }[];
};

export async function getAnalyticsSummary(days: AnalyticsPeriod, signal: AbortSignal): Promise<AnalyticsSummary> {
  const { data, error } = await supabase.rpc("admin_analytics_summary", { p_days: days }).abortSignal(signal);
  if (error || !data) throw new Error("アクセス解析データを取得できませんでした。");
  return data as AnalyticsSummary;
}

type PresenceReport = { status: "connecting" | "ready" | "disconnected"; pages: PageCount[] };
let previousPresenceCleanup = Promise.resolve();

export function useAdminPresence(): PresenceReport {
  const [report, setReport] = useState<PresenceReport>({ status: "connecting", pages: [] });
  useEffect(() => {
    // This client uses the logged-in admin's JWT. The server's Realtime policy
    // is required even if somebody tries joining the channel without this page.
    let channel: ReturnType<typeof supabase.channel> | undefined;
    let active = true;
    let synchronized = false;
    const update = () => {
      if (active && synchronized && channel) setReport({ status: "ready", pages: countPresence(channel.presenceState(), Date.now()) });
    };
    // Wait for a previous channel teardown (including React StrictMode and
    // rapid admin navigation) before registering a new subscription.
    void previousPresenceCleanup.then(() => {
      if (!active) return;
      channel = supabase.channel(presenceTopic, { config: { private: true, presence: { enabled: true } } });
      channel.on("presence", { event: "sync" }, () => {
        synchronized = true;
        update();
      }).subscribe((status) => {
        if (!active || status === "SUBSCRIBED") return;
        synchronized = false;
        setReport({ status: "disconnected", pages: [] });
      });
    }).catch(() => {
      if (active) setReport({ status: "disconnected", pages: [] });
    });
    const timer = window.setInterval(update, 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (channel) previousPresenceCleanup = supabase.removeChannel(channel).then(() => {}, () => {});
    };
  }, []);
  return report;
}

import { getAnalyticsCollector } from "./collector";
import { presenceTopic, presenceHeartbeatMs, type AnalyticsPage } from "./model";

export function createPresencePublisher(visitorId: string) {
  const client = getAnalyticsCollector();
  // Sending only. No presence listeners are registered here, and no SELECT
  // permission is assigned to anonymous or ordinary authenticated visitors.
  const channel = client.channel(presenceTopic, {
    config: { private: true, presence: { key: visitorId, enabled: false } },
  });
  let page: AnalyticsPage | null = null;
  let activeAt = Date.now();
  let subscribed = false;
  let tracking = false;
  let closed = false;
  let suspended = false;

  function publish() {
    if (!subscribed || closed) return;
    if (page && !suspended && document.visibilityState === "visible" && navigator.onLine) {
      tracking = true;
      void channel.track({ page, active_at: activeAt, seen_at: Date.now() }).catch(() => {});
    } else if (tracking) {
      tracking = false;
      void channel.untrack().catch(() => {});
    }
  }

  function activate() {
    if (document.visibilityState === "visible") activeAt = Date.now();
    publish();
  }

  function onHide() { suspended = true; publish(); }
  function onShow() { suspended = false; activate(); }

  channel.subscribe((status) => {
    if (closed) return;
    subscribed = status === "SUBSCRIBED";
    if (!subscribed) tracking = false;
    else publish();
  });
  document.addEventListener("visibilitychange", activate);
  window.addEventListener("focus", activate);
  window.addEventListener("online", activate);
  window.addEventListener("offline", publish);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  const timer = window.setInterval(publish, presenceHeartbeatMs);

  return {
    setPage(next: AnalyticsPage | null) {
      if (next === page) return;
      page = next;
      activate();
    },
    close() {
      if (closed) return;
      suspended = true;
      publish();
      closed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", activate);
      window.removeEventListener("focus", activate);
      window.removeEventListener("online", activate);
      window.removeEventListener("offline", publish);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      void client.removeChannel(channel).catch(() => {});
    },
  };
}

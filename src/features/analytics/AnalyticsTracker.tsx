import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useUniversity } from "../../components/university/universityContextValue";
import { getVisitorId } from "./browserIdentity";
import { analyticsEnabled, trackPageView } from "./collector";
import { setGaPage } from "./ga4";
import { classifyPage, createNavigationDeduplicator, type AnalyticsPage } from "./model";
import { createPresencePublisher } from "./presencePublisher";

export default function AnalyticsTracker() {
  const { university } = useUniversity();
  const { pathname } = useLocation();
  const page = university?.status === "active" ? classifyPage(pathname, university.slug) : null;
  const currentPage = useRef<AnalyticsPage | null>(null);
  const deduplicate = useRef(createNavigationDeduplicator());
  const publisher = useRef<ReturnType<typeof createPresencePublisher> | null>(null);
  const activeUniversity = university?.status === "active";

  useEffect(() => {
    if (!analyticsEnabled || !activeUniversity) return;
    let cancelled = false;
    void getVisitorId().then((visitorId) => {
      if (cancelled) return;
      const connection = createPresencePublisher(visitorId);
      publisher.current = connection;
      connection.setPage(currentPage.current);
    }).catch(() => {});
    return () => {
      cancelled = true;
      publisher.current?.close();
      publisher.current = null;
      setGaPage(null);
    };
  }, [activeUniversity]);

  useEffect(() => {
    if (!analyticsEnabled) return;
    currentPage.current = page;
    publisher.current?.setPage(page);
    setGaPage(page);
    const view = () => {
      const next = deduplicate.current(pathname, page, document.visibilityState === "visible");
      if (next) trackPageView(next);
    };
    view();
    document.addEventListener("visibilitychange", view);
    return () => document.removeEventListener("visibilitychange", view);
  }, [page, pathname]);

  return null;
}

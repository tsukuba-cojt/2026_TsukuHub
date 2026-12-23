import { pages, type AnalyticsEvent, type AnalyticsPage } from "./model";

type Gtag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & { dataLayer?: unknown[]; gtag?: Gtag };
const measurementId = import.meta.env.VITE_GA4_MEASUREMENT_ID?.trim() ?? "";
const configured = /^G-[A-Z0-9]+$/.test(measurementId);
let initialized = false;
let previousPage: AnalyticsPage | null = null;

function safeContext(page: AnalyticsPage | null, referrer: AnalyticsPage | null) {
  return {
    page_location: `${window.location.origin}/campus/${page ?? "untracked"}`,
    page_title: page ? pages[page] : "TsukuHub",
    page_referrer: `${window.location.origin}/campus/${referrer ?? "entry"}`,
  };
}

function initialize(page: AnalyticsPage) {
  if (!configured) return;
  const analyticsWindow = window as AnalyticsWindow;
  if (initialized) return;
  initialized = true;
  analyticsWindow.dataLayer ??= [];
  analyticsWindow.gtag = (...args: unknown[]) => { analyticsWindow.dataLayer?.push(args); };
  const gtag = analyticsWindow.gtag;
  gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
  gtag("set", safeContext(page, null));
  gtag("js", new Date());
  gtag("config", measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    ...safeContext(page, null),
  });
  const script = document.createElement("script");
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.append(script);
}

export function setGaPage(page: AnalyticsPage | null) {
  if (!initialized) return;
  (window as AnalyticsWindow).gtag?.("set", safeContext(page, previousPage));
}

export function sendGaEvent(event: AnalyticsEvent, page: AnalyticsPage) {
  if (!configured) return;
  initialize(page);
  const gtag = (window as AnalyticsWindow).gtag;
  const context = safeContext(page, previousPage);
  if (event === "page_view") {
    gtag?.("set", context);
    previousPage = page;
  }
  // GA4 never receives our browser UUID or graduation run ID.
  gtag?.("event", event, { ...context, send_to: measurementId });
}

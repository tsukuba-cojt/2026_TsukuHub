export const pages = {
  home: "ホーム",
  news: "ニュース", topics: "注目トピック",
  career: "キャリア・インターン", career_articles: "キャリア記事一覧", career_article: "キャリア記事詳細",
  internships: "インターン一覧", internship: "インターン詳細", alumni: "卒業生体験記一覧", alumni_detail: "卒業生体験記詳細",
  class_top: "授業・履修", class_search: "授業検索", class_detail: "授業詳細", class_review: "授業口コミ投稿", class_guides: "履修戦略一覧", class_guide: "履修戦略詳細",
  graduation_check: "卒業要件チェック", graduation_result: "卒業要件チェック結果",
  timetable: "時間割", timetable_share: "時間割共有",
  circle_search: "サークル検索", circle_detail: "サークル詳細", circle_notices: "サークルお知らせ", circle_reviews: "サークル口コミ",
  life: "生活・便利情報", cafeteria: "学食情報", cafeteria_review: "学食口コミ投稿", housing: "住まい情報",
  sharing: "教科書ゆずり合い", sharing_new: "譲り合い出品", sharing_detail: "譲り合い詳細", sharing_activity: "譲り合い申請",
  my_applications: "申請一覧", circle_edit: "サークル編集", other: "その他のページ",
  login: "ログイン", signup: "新規登録", contact: "お問い合わせ", terms: "利用規約", privacy: "プライバシーポリシー",
} as const;

export type AnalyticsPage = keyof typeof pages;

const staticPages: Record<string, AnalyticsPage> = {
  "": "home", news: "news", topics: "topics", career: "career", "career/basics": "career_articles",
  "career/internships": "internships", "career/alumni": "alumni", "career/stories": "alumni",
  "class/top": "class_top", class: "class_search",
  "graduation-checker": "graduation_check", "graduation-checker/result": "graduation_result",
  timetable: "timetable", "timetable/share": "timetable_share", "circles/search": "circle_search",
  life: "life", "life/cafeteria": "cafeteria", "life/housing": "housing",
  "life/sharing": "sharing", "life/sharing/new": "sharing_new", "life/sharing/activity": "sharing_activity",
  "mypage/applications": "my_applications",
  login: "login", signup: "signup", contact: "contact", terms: "terms", privacy: "privacy",
};
const dynamicPages: [RegExp, AnalyticsPage][] = [
  [/^career\/articles\/[^/]+$/, "career_article"],
  [/^career\/internships\/[^/]+$/, "internship"],
  [/^career\/alumni\/[^/]+$/, "alumni_detail"],
  [/^class\/guides\/[^/]+$/, "class_guides"],
  [/^class\/guide\/[^/]+$/, "class_guide"],
  [/^class\/[^/]+\/review$/, "class_review"],
  [/^class\/[^/]+$/, "class_detail"],
  [/^circles\/[^/]+\/notices$/, "circle_notices"],
  [/^circles\/[^/]+\/(reviews|review)$/, "circle_reviews"],
  [/^circles\/[^/]+\/edit$/, "circle_edit"],
  [/^circles\/[^/]+$/, "circle_detail"],
  [/^life\/cafeteria\/[^/]+\/review$/, "cafeteria_review"],
  [/^life\/sharing\/[^/]+$/, "sharing_detail"],
];

// Never send the pathname, query, fragment, dynamic values, title or location state.
export function classifyPage(pathname: string, universitySlug: string): AnalyticsPage | null {
  const [tenant, ...segments] = pathname.split(/[?#]/, 1)[0].replace(/^\/|\/$/g, "").split("/");
  if (!universitySlug || tenant !== universitySlug) return null;
  const relative = segments.join("/").toLowerCase();
  if (relative === "life/sharing/contacts") return null;
  if (relative === "auth/confirm" || relative.startsWith("auth/")) return null;
  if (Object.hasOwn(staticPages, relative)) return staticPages[relative];
  return dynamicPages.find(([pattern]) => pattern.test(relative))?.[1] ?? "other";
}

export function isAnalyticsPage(value: unknown): value is AnalyticsPage {
  return typeof value === "string" && Object.hasOwn(pages, value);
}

export function createNavigationDeduplicator() {
  let path: string | null = null;
  let sent = false;
  return (pathname: string, page: AnalyticsPage | null, visible: boolean): AnalyticsPage | null => {
    const canonicalPath = pathname.replace(/\/+$/, "") || "/";
    if (path !== canonicalPath || !page) {
      path = canonicalPath;
      sent = false;
    }
    if (!page || !visible || sent) return null;
    sent = true;
    return page;
  };
}

export const featureEventPages = {
  class_search_used: "class_search",
  circle_search_used: "circle_search",
  graduation_open: "graduation_check",
  graduation_csv_selected: "graduation_check",
  graduation_check_started: "graduation_check",
  graduation_result_viewed: "graduation_result",
} as const satisfies Record<string, AnalyticsPage>;
export type FeatureEvent = keyof typeof featureEventPages;
export type AnalyticsEvent = "page_view" | FeatureEvent;
export type FunnelEvent = Extract<FeatureEvent, `graduation_${string}`>;
export function isFunnelEvent(event: AnalyticsEvent): event is FunnelEvent {
  return event.startsWith("graduation_");
}

export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export const presenceTopic = "tsukuhub:analytics:presence:v1";
export const presenceHeartbeatMs = 25_000;
export const presenceExpiryMs = 75_000;

type PresenceRecord = { page?: unknown; active_at?: unknown; seen_at?: unknown };
export type PageCount = { page: AnalyticsPage; count: number };

// Several visible windows and temporary duplicated connections share one random browser key.
// Select the last activated screen; heartbeats are used only to detect stale connections.
export function countPresence(state: Record<string, PresenceRecord[]>, now: number): PageCount[] {
  const counts = new Map<AnalyticsPage, number>();
  for (const [key, records] of Object.entries(state)) {
    if (!uuidPattern.test(key) || !Array.isArray(records)) continue;
    let latest: { page: AnalyticsPage; active: number; seen: number } | undefined;
    for (const record of records) {
      if (!record || typeof record !== "object") continue;
      const { page, active_at: active, seen_at: seen } = record;
      if (!isAnalyticsPage(page) || typeof active !== "number" || typeof seen !== "number" ||
        !Number.isFinite(active) || !Number.isFinite(seen) || active > seen || seen < now - presenceExpiryMs || seen > now + presenceHeartbeatMs) continue;
      if (!latest || active > latest.active || (active === latest.active && seen > latest.seen)) latest = { page, active, seen };
    }
    if (latest) counts.set(latest.page, (counts.get(latest.page) ?? 0) + 1);
  }
  return [...counts].map(([page, count]) => ({ page, count })).sort((a, b) => b.count - a.count);
}

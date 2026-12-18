# TsukuHub access analytics

## What is collected

- The browser creates a random UUID in `localStorage`. It is shared between tabs in the same browser profile, is not derived from the signed-in account, and is sent only to the anonymous analytics RPC and the private Realtime Presence topic.
- Supabase stores fixed page keys and fixed event names with timestamps. Page paths, route IDs, query strings, fragments, search terms, names, email addresses, student numbers, and grade CSV contents are not stored. Dynamic pages use a fixed category such as `class_detail`.
- GA4 is optional and receives manually sent page views and fixed custom event names. The page location, title, and referrer are replaced with fixed TsukuHub labels. The browser UUID and graduation flow ID are never sent to GA4.
- Admin reports aggregate all university tenants because the tenant slug is deliberately not stored. Daily boundaries use Japan Standard Time. PV and UU include page views only; UU means distinct browser IDs, not verified people.
- Graduation retention is D1/D7/D30 return rate by first observed browser visit. Only cohorts whose return day has finished are eligible. Graduation funnel counts unique browser/flow pairs that reached each stage in order.
- Presence is transient Realtime state. Only visible, online tabs publish a fixed page key and activity/heartbeat times. Multiple tabs sharing a browser ID count once on the most recently activated page. A hidden or disconnected tab is removed promptly or expires after 75 seconds.

The Google Tag Manager container `GTM-KQFVMPFK` is loaded from the shared `index.html`, so it is present on all SPA routes. The tags that run are controlled by the published GTM container. `VITE_ANALYTICS_ENABLED=true` and the SQL migration enable this app's Supabase event collection; historical Supabase metrics begin at activation. This dashboard does not import GA4 history and does not use the Google Analytics Data API.

## Environment

Copy `.env.example` to `.env.local` and set the project's existing Supabase URL and publishable key. Set:

```dotenv
VITE_ANALYTICS_ENABLED=true
VITE_GA4_MEASUREMENT_ID=G-XXXXXXXXXX
```

The measurement ID is optional; omit it to use the Supabase dashboard only. No Google service-account key or other server secret is needed. These are Vite build-time values, so restart the dev server or rebuild after changing them. Keep analytics disabled until the migration is installed.

## Supabase setup

1. Review and apply `supabase/migrations/20261218090000_access_analytics.sql` to the intended Supabase project using the normal migration workflow (`supabase db push`) or the SQL Editor.
2. Confirm Realtime is enabled for the project. The migration adds policies to `realtime.messages`; it does not make the analytics topic public.
3. Confirm the existing `public.is_global_admin()` function returns true for the intended administrator. `/admin/analytics` is guarded by the existing administrator route, and both SQL RPC authorization and Realtime read policies independently check global-admin status.
4. Set the two Vite variables above, restart/rebuild the app, and visit `/admin/analytics` as a global administrator. An ordinary account and an anonymous user must not see summary data or current viewer counts.

The event table has no direct table grants, including for administrators. Writes go through a bounded, validated RPC; historical reads go through an aggregate-only admin RPC. Anonymous event writes are capped at 120 per browser UUID per minute. The Realtime Presence channel is private: visitors may publish but cannot read it; only global administrators can subscribe to the state.

## GA4 setup

The `GTM-KQFVMPFK` container ID is not a GA4 measurement ID. Sign in to [Google Tag Manager](https://tagmanager.google.com/), open this container, configure the intended tags, then use Preview and Submit/Publish. For direct GA4 collection by this app, create a GA4 web data stream and put its separate `G-...` measurement ID in `.env.local`. Do not configure the same GA4 stream both as a firing GTM tag and as the app's direct GA4 destination, because that can duplicate events. In whichever GA4 setup you use, turn off **all Enhanced Measurement events**, including page views; this app sends page views manually. Do not attach advertising products or enable Google Signals for this property. Validate with GA4 DebugView/Realtime using a test property before enabling it for users.

The app sets `send_page_view: false`, disables Google Signals/ad-personalization signals, loads the GA script with a `no-referrer` policy, and uses a strict page/event allowlist. Do not add automatic URL, form, or click collection without first reviewing the privacy requirements and this allowlist.

## Metrics and limits

- The period selector covers 7, 30, or 90 Japan-time calendar days including today.
- DAU/WAU/MAU use distinct browser IDs with a 1/7/30-day window ending today. PV/UU, daily charts, page tables, events, retention cohorts, and the funnel use the selected report window.
- Browser storage clearing, another browser profile, or another device creates a new UU. This is intentionally anonymous and is not a count of authenticated people.
- Simultaneous same-page tab loads within two seconds share one page-view claim when Web Locks and local storage are available. When those browser features are unavailable, per-tab suppression still applies, but cross-tab deduplication is best effort.
- An absent `G-...` ID leaves GA4 disabled without affecting Supabase metrics. An absent SQL migration causes anonymous writes to fail open, so the app continues working but no Supabase historical events are stored.

## Verification

From the repository root:

```powershell
npm run build
npm test
npm run lint
```

`npm run lint` currently reports existing lint violations in career, header, class-guide, and class-page code; it reports no errors in the analytics files. For a rollback-only integration check against local Supabase, start the local stack, reset its database, then run:

```bash
docker exec -i supabase_db_2026_TsukuHub psql -U postgres -d postgres < supabase/tests/access_analytics.sql
```

The test inserts a synthetic event inside a transaction, checks anonymous table/admin reads are denied, checks an unsafe route is rejected, and rolls back. Never use production data as a test fixture.

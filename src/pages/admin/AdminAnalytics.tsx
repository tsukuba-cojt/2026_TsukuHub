import { useEffect, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import AdminLayout from "../../components/admin/AdminLayout";
import { useAuth } from "../../components/auth/authContextValue";
import { analyticsEnabled } from "../../features/analytics/collector";
import { getAnalyticsSummary, useAdminPresence, type AnalyticsPeriod, type AnalyticsSummary } from "../../features/analytics/adminAnalytics";
import { pages, type AnalyticsEvent } from "../../features/analytics/model";
import "../../styles/admin/AdminAnalytics.css";

const periods: AnalyticsPeriod[] = [7, 30, 90];
const number = (value: number) => value.toLocaleString("ja-JP");
const eventLabels: Record<AnalyticsEvent, string> = {
  page_view: "ページ閲覧",
  class_search_used: "授業検索の操作",
  circle_search_used: "サークル検索の操作",
  graduation_open: "チェック画面を開く",
  graduation_csv_selected: "CSVを選択する",
  graduation_check_started: "チェックを開始する",
  graduation_result_viewed: "結果を表示する",
};

type LoadState =
  | { key: string; data: AnalyticsSummary; error?: never }
  | { key: string; data?: never; error: string };

export default function AdminAnalytics() {
  // Unmount all cached data and the private channel when the auth account changes.
  const { user } = useAuth();
  return <AdminAnalyticsContent key={user?.id} />;
}

function AdminAnalyticsContent() {
  const [days, setDays] = useState<AnalyticsPeriod>(30);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<LoadState | null>(null);
  const requestKey = `${days}:${refresh}`;
  const current = result?.key === requestKey ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    void getAnalyticsSummary(days, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ key: requestKey, data }); },
      () => { if (!controller.signal.aborted) setResult({ key: requestKey, error: "集計を取得できませんでした。権限やSQLマイグレーション、接続状況を確認してください。" }); },
    );
    return () => controller.abort();
  }, [days, requestKey]);

  return (
    <AdminLayout title="アクセス解析">
      <div className="analyticsDashboard">
        <p className="analyticsLead">全大学の利用状況を集計します。人数は匿名のブラウザ単位、日本時間で表示します。</p>
        {!analyticsEnabled && <p className="analyticsNotice" role="status">この環境では新規のアクセス計測が無効です。</p>}
        <div className="analyticsToolbar">
          <div className="analyticsPeriods" role="group" aria-label="集計期間">
            {periods.map((period) => (
              <button type="button" key={period} aria-pressed={period === days} onClick={() => setDays(period)}>過去{period}日間</button>
            ))}
          </div>
          <button className="analyticsRefresh" type="button" onClick={() => setRefresh((value) => value + 1)}>集計を更新</button>
        </div>
        <LivePanel />
        {!current && <section className="adminPanel" role="status">集計を読み込んでいます…</section>}
        {current?.error && <section className="adminPanel" role="alert">{current.error}</section>}
        {current?.data && <HistoricalReport data={current.data} />}
      </div>
    </AdminLayout>
  );
}

function LivePanel() {
  const report = useAdminPresence();
  const total = report.pages.reduce((sum, row) => sum + row.count, 0);
  return (
    <section className="adminPanel analyticsLive" aria-labelledby="analytics-live-title">
      <div className="analyticsPanelHeading">
        <h2 id="analytics-live-title">リアルタイム（現在閲覧中）</h2>
        <span className={`analyticsConnection ${report.status}`}>{report.status === "ready" ? "● 接続中" : report.status === "connecting" ? "接続待ち" : "未接続・再接続待ち"}</span>
      </div>
      <div className="analyticsLiveTotal"><strong>{report.status === "ready" ? number(total) : "—"}</strong> 人</div>
      <p>表示中のタブのみを、同じブラウザにつき1人として集計します。</p>
      {report.status === "ready" && (
        <ul className="analyticsBarList">
          {report.pages.map((row) => (
            <li key={row.page}>
              <div><span>{pages[row.page]}</span><strong>{number(row.count)} 人</strong></div>
              <div className="analyticsBarTrack"><span style={{ width: `${row.count / Math.max(1, total) * 100}%` }} /></div>
            </li>
          ))}
          {total === 0 && <li>現在、閲覧中のブラウザはありません。</li>}
        </ul>
      )}
    </section>
  );
}

function HistoricalReport({ data }: { data: AnalyticsSummary }) {
  const stats = [
    { label: "DAU", value: data.dau, description: "今日の利用者" },
    { label: "WAU", value: data.wau, description: "直近7日の利用者" },
    { label: "MAU", value: data.mau, description: "直近30日の利用者" },
    { label: "PV", value: data.pv, description: "選択期間のページ閲覧数" },
    { label: "UU", value: data.uu, description: "選択期間の利用者数" },
  ];
  const funnelBase = data.funnel[0]?.count ?? 0;
  return (
    <>
      <p className="analyticsRange">{data.from} 〜 {data.to}（当日を含む）</p>
      <section className="adminStats analyticsStats" aria-label="主要指標">
        {stats.map((stat) => <article key={stat.label}><span>{stat.label}</span><strong>{number(stat.value)}</strong><p>{stat.description}</p></article>)}
      </section>
      <section className="adminPanel" aria-labelledby="analytics-trend">
        <h2 id="analytics-trend">日別のアクセス推移</h2>
        <div className="analyticsChart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.daily} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e1e9f2" />
              <XAxis dataKey="date" tickFormatter={(value: string) => value.slice(5).replace("-", "/")} minTickGap={24} />
              <YAxis allowDecimals={false} width={44} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="pv" name="PV" stroke="#1578fd" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="uu" name="UU" stroke="#168b70" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <details><summary>日別データ</summary>
          <table className="adminTable"><thead><tr><th>日付</th><th>PV</th><th>UU</th></tr></thead>
            <tbody>{data.daily.map((row) => <tr key={row.date}><td>{row.date}</td><td>{number(row.pv)}</td><td>{number(row.uu)}</td></tr>)}</tbody>
          </table>
        </details>
      </section>
      <div className="analyticsGrid">
        <section className="adminPanel">
          <h2>リテンション</h2>
          <p>期間内の新規ブラウザのうち、初回閲覧から指定日数後に再訪した割合。集計日が終了した対象のみ。</p>
          <ul className="analyticsBarList">
            {data.retention.map((row) => (
              <li key={row.day}>
                <div><span>D{row.day}（{row.day}日後）</span><strong>{row.rate === null ? "—" : `${row.rate}%`}</strong></div>
                <div className="analyticsBarTrack"><span style={{ width: `${row.rate ?? 0}%` }} /></div>
                <small>{number(row.returned)} / {number(row.eligible)} 人 {row.eligible === 0 && "（対象なし）"}</small>
              </li>
            ))}
          </ul>
        </section>
        <section className="adminPanel">
          <h2>卒業要件チェックの利用ファネル</h2>
          <p>期間内に開始し、順に進んだ判定セッションの数。</p>
          <ul className="analyticsBarList">
            {data.funnel.map((row) => {
              const percent = funnelBase ? Math.round(row.count / funnelBase * 1000) / 10 : 0;
              return <li key={row.event}>
                <div><span>{eventLabels[row.event]}</span><strong>{number(row.count)} 回</strong></div>
                <div className="analyticsBarTrack"><span style={{ width: `${percent}%` }} /></div>
                <small>{funnelBase ? `${percent}%` : "対象なし"}</small>
              </li>;
            })}
          </ul>
        </section>
      </div>
      <div className="analyticsGrid">
        <section className="adminPanel analyticsTablePanel">
          <h2>ページ別アクセス</h2>
          <table className="adminTable"><thead><tr><th>ページ</th><th>PV</th><th>UU</th></tr></thead>
            <tbody>{data.pages.map((row) => <tr key={row.page}><td>{pages[row.page]}</td><td>{number(row.pv)}</td><td>{number(row.uu)}</td></tr>)}</tbody>
          </table>
          {data.pages.length === 0 && <p>対象期間のデータはまだありません。</p>}
        </section>
        <section className="adminPanel analyticsTablePanel">
          <h2>カスタムイベント</h2>
          <table className="adminTable"><thead><tr><th>操作</th><th>イベント数</th></tr></thead>
            <tbody>{data.events.map((row) => <tr key={row.event}><td>{eventLabels[row.event]}</td><td>{number(row.count)}</td></tr>)}</tbody>
          </table>
          {data.events.length === 0 && <p>対象期間のイベントはまだありません。</p>}
        </section>
      </div>
    </>
  );
}

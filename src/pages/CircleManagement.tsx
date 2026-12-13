import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../components/auth/authContextValue";
import StaffLoginForm from "../components/auth/StaffLoginForm";
import { useUniversity } from "../components/university/universityContextValue";
import { circleAccountEmail } from "../lib/circleAccount.mjs";
import { supabase } from "../lib/supabase";
import { listAssignedCircles } from "../services/circleManagementService";
import "../styles/circle/CircleManagement.css";

const publicationLabels = { draft: "下書き", published: "公開済み", archived: "アーカイブ" };
type AssignedCircles = Awaited<ReturnType<typeof listAssignedCircles>>;

export default function CircleManagement() {
  const { user, loading: authLoading } = useAuth();
  const { university, path } = useUniversity();
  const userId = user?.id;
  const universityId = university?.id;
  const isCircleAccount = user?.app_metadata.account_type === "circle";
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; circles?: AssignedCircles }>();
  const key = !authLoading && userId && universityId ? `${universityId}/${userId}/${retry}` : undefined;
  const current = key && result?.key === key ? result : undefined;

  useEffect(() => {
    if (!key || !universityId || !userId) return;
    const controller = new AbortController();
    void listAssignedCircles(universityId, userId, controller.signal).then(
      (circles) => { if (!controller.signal.aborted) setResult({ key, circles }); },
      () => { if (!controller.signal.aborted) setResult({ key }); },
    );
    return () => controller.abort();
  }, [key, universityId, userId]);

  async function logout() {
    setBusy(true);
    setAuthError("");
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      setResult(undefined);
    } catch {
      setAuthError("ログアウトできませんでした。もう一度お試しください。");
    } finally {
      setBusy(false);
    }
  }

  const checking = authLoading || Boolean(key && !current);
  const loadFailed = current !== undefined && current.circles === undefined;
  const circles = current?.circles ?? [];
  const assignedCircle = circles.length === 1 ? circles[0] : undefined;
  const showLogin = !checking && !isCircleAccount && circles.length === 0 && !loadFailed;

  return (
    <main className="staffPortal circleManagement">
      <header>
        <p>TsukuHub サークル管理者用</p>
        <h1>{assignedCircle?.name ?? "サークル管理"}</h1>
        {user && <button type="button" disabled={busy} onClick={() => void logout()}>ログアウト</button>}
      </header>

      {authError && <p className="staffError" role="alert">{authError}</p>}
      {checking && <p role="status">担当サークルを確認中です。</p>}
      {loadFailed && <section>
        <p role="alert">担当サークルを取得できませんでした。</p>
        <button type="button" onClick={() => setRetry((value) => value + 1)}>再読み込み</button>
      </section>}

      {showLogin && <>
        <p>サークル情報を編集するには、サークル管理者用アカウントでログインしてください。</p>
        <StaffLoginForm accountEmail={circleAccountEmail} disabled={busy} onAttempt={() => setAuthError("")} />
      </>}

      {!checking && !loadFailed && (circles.length > 0 || isCircleAccount) && <section>
        <h2>{assignedCircle ? "サークル情報" : "担当サークル"}</h2>
        {circles.length === 0 ? <p>この大学で編集権限のあるサークルが見つかりません。運営に担当サークルを確認してください。</p> : <>
          <p id="circle-edit-availability">編集画面は準備中です。</p>
          {assignedCircle ? <CircleManagementEntry circle={assignedCircle} showName={false} /> : (
            <ul className="circleManagementList">
              {circles.map((circle) => <li key={circle.id}><CircleManagementEntry circle={circle} showName /></li>)}
            </ul>
          )}
        </>}
      </section>}
      <Link to={path("/circles/search")} className="circleManagementBack">サークル検索へ戻る</Link>
    </main>
  );
}

function CircleManagementEntry({ circle, showName }: { circle: AssignedCircles[number]; showName: boolean }) {
  return <>
    {showName && <h3>{circle.name}</h3>}
    <p>{publicationLabels[circle.status]} · {circle.role === "owner" ? "管理者" : "編集者"}</p>
    <button className="staffPrimary" type="button" disabled aria-describedby="circle-edit-availability">編集画面へ</button>
  </>;
}

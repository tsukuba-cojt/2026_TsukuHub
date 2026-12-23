import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import StaffLoginForm from "../components/auth/StaffLoginForm";
import { useUniversity } from "../components/university/universityContextValue";
import {
  getStoredCircleSession,
  listAssignedCircles,
  signInCircleManagement,
  signOutCircleManagement,
  storeCircleSession,
} from "../services/circleManagementService";
import { CIRCLE_BOARD_POST_PATH, resolveCircleManagementRedirect } from "../lib/circleManagementRedirect";
import "../styles/circle/CircleManagement.css";

const publicationLabels = { draft: "下書き", published: "公開済み", archived: "アーカイブ" };
type AssignedCircles = NonNullable<Awaited<ReturnType<typeof listAssignedCircles>>>;

export default function CircleManagement() {
  const { university, loading: universityLoading, path } = useUniversity();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // ログイン後の戻り先（許可したアプリ内のパスだけ。それ以外は担当サークルの画面にとどまる）
  const redirect = resolveCircleManagementRedirect(searchParams.get("redirect"));
  const universitySlug = university?.slug;
  const [token, setToken] = useState(getStoredCircleSession);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; circles?: AssignedCircles }>();
  const key = token && universitySlug ? `${universitySlug}/${token}/${retry}` : undefined;
  const current = key && result?.key === key ? result : undefined;

  useEffect(() => {
    if (!key || !universitySlug || !token) return;
    const controller = new AbortController();
    void listAssignedCircles(universitySlug, token, controller.signal).then(
      (circles) => {
        if (controller.signal.aborted) return;
        if (circles === null) {
          storeCircleSession(null);
          setToken(null);
          setAuthError("セッションの有効期限が切れました。もう一度ログインしてください。");
        } else {
          setResult({ key, circles });
        }
      },
      () => { if (!controller.signal.aborted) setResult({ key }); },
    );
    return () => controller.abort();
  }, [key, universitySlug, token]);

  async function login(accountName: string, password: string) {
    if (!universitySlug) return;
    const newToken = await signInCircleManagement(universitySlug, accountName, password);
    storeCircleSession(newToken);
    setToken(newToken);
    if (redirect) navigate(path(redirect), { replace: true });
  }

  async function logout() {
    if (!token) return;
    setBusy(true);
    setAuthError("");
    try {
      await signOutCircleManagement(token);
      storeCircleSession(null);
      setToken(null);
      setResult(undefined);
    } catch {
      setAuthError("ログアウトできませんでした。もう一度お試しください。");
    } finally {
      setBusy(false);
    }
  }

  const checking = universityLoading || Boolean(key && !current);
  const loadFailed = current !== undefined && current.circles === undefined;
  const circles = current?.circles ?? [];
  const assignedCircle = circles.length === 1 ? circles[0] : undefined;
  const showLogin = !checking && !token && Boolean(universitySlug);

  return (
    <main className="staffPortal circleManagement">
      <header>
        <p>TsukuHub サークル管理者用</p>
        <h1>{assignedCircle?.name ?? "サークル管理"}</h1>
        {token && <button type="button" disabled={busy || checking} onClick={() => void logout()}>ログアウト</button>}
      </header>

      {authError && <p className="staffError" role="alert">{authError}</p>}
      {state?.circleSaved === true && <p role="status">サークル情報を保存しました。</p>}
      {state?.sessionExpired === true && !token && !authError && (
        <p className="staffError" role="alert">セッションの有効期限が切れました。もう一度ログインしてください。</p>
      )}
      {checking && <p role="status">担当サークルを確認中です。</p>}
      {loadFailed && <section>
        <p role="alert">担当サークルを取得できませんでした。</p>
        <button type="button" onClick={() => setRetry((value) => value + 1)}>再読み込み</button>
      </section>}

      {showLogin && <>
        <p>サークル情報を編集するには、サークル専用アカウントでログインしてください。</p>
        <StaffLoginForm onLogin={login} disabled={busy} onAttempt={() => setAuthError("")} />
      </>}

      {!checking && !loadFailed && token && universitySlug && <section>
        <h2>{assignedCircle ? "サークル情報" : "担当サークル"}</h2>
        {circles.length === 0 ? <p>この大学で編集権限のあるサークルが見つかりません。運営に担当サークルを確認してください。</p> : <>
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
  const { path } = useUniversity();
  return <>
    {showName && <h3>{circle.name}</h3>}
    <p>{publicationLabels[circle.status]} · {circle.role === "owner" ? "管理者" : "編集者"}</p>
    <Link className="circleManagementEdit" to={path(`/circles/${circle.id}/edit`)}>編集画面へ</Link>
    <Link className="circleManagementEdit" to={path(CIRCLE_BOARD_POST_PATH)}>掲示板に投稿</Link>
  </>;
}

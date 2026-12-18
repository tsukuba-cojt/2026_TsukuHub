import { BookOpen, ClipboardList, HandHeart, Plus } from "lucide-react";
import { useReducer, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { useUniversity } from "../../components/university/universityContextValue";
import Globalnav from "../../components/utility/Globalnav";
import Footer from "../../components/utility/Footer";
import { initialDemo, reduceDemo, SHARING_PATH } from "./sharingDemo";
import "../../styles/class/Class.css";
import "../../styles/class/ClassTop.css";
import "../../styles/life/Sharing.css";

export default function SharingLayout() {
  const { path } = useUniversity();
  const root = path(SHARING_PATH);
  return <SharingDemo key={root} root={root} homePath={path()} lifePath={path("/life")} />;
}

function SharingDemo({ root, homePath, lifePath }: { root: string; homePath: string; lifePath: string }) {
  const [state, dispatch] = useReducer(reduceDemo, initialDemo);
  const [actorId, setActorId] = useState("aoi");
  const actor = state.students.find(({ id }) => id === actorId) ?? state.students[0];
  const activityCount = state.requests.filter((request) =>
    request.status === "pending" &&
    state.listings.some((listing) => listing.id === request.listingId && listing.ownerId === actor.id),
  ).length;

  return (
    <div className="classPage">
      <Globalnav />
      <main className="classPageLayout sharing">
        <nav className="classBreadcrumb" aria-label="パンくずリスト">
          <Link to={homePath} className="classBreadcrumbLink">ホーム</Link>{" > "}
          <Link to={lifePath} className="classBreadcrumbLink">生活・便利情報</Link>{" > "}
          <span aria-current="page">教科書ゆずり合い</span>
        </nav>
        <header className="sharingHero">
          <div>
            <h1><HandHeart aria-hidden="true" />教科書ゆずり合い</h1>
            <p>使い終えた教科書を、同じ大学の学生へ。</p>
          </div>
          <Link className="sharingButton sharingPrimary" to={`${root}/new`}><Plus aria-hidden="true" />出品する</Link>
        </header>
        <div className="sharingDemo">
          <p><strong>プレビュー</strong> サンプルデータで操作できます。画面を離れると入力内容はリセットされます。</p>
          <label>操作する学生
            <select value={actor.id} onChange={(event) => setActorId(event.target.value)}>
              {state.students.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
        <nav className="sharingNav" aria-label="教科書ゆずり合いのメニュー">
          <NavLink to={root} end><BookOpen aria-hidden="true" />教科書を探す</NavLink>
          <NavLink to={`${root}/activity`}><ClipboardList aria-hidden="true" />出品・申請{activityCount > 0 && <span className="sharingCount" aria-label={`未対応 ${activityCount}件`}>{activityCount}</span>}</NavLink>
        </nav>
        <Outlet key={actor.id} context={{ root, state, actor, dispatch }} />
      </main>
      <Footer />
    </div>
  );
}

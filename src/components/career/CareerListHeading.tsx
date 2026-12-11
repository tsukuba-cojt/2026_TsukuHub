import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { useUniversity } from "../university/universityContextValue";
import "../../styles/class/Class.css";

type CareerListHeadingProps = {
  icon: LucideIcon;
  /** パンくず末尾の名前（careerMenuItems の label と同じ） */
  crumb: string;
  title: string;
  children: ReactNode;
};

// キャリアの一覧ページ（基礎知識・長期インターン・卒業生の体験記）のパンくず＋見出し。
// 見た目は講義検索・みんなの時間割・卒業要件チェックと同じ（Class.css の .classBreadcrumb / .classPage*）。
export default function CareerListHeading({
  icon: Icon,
  crumb,
  title,
  children,
}: CareerListHeadingProps) {
  const { path } = useUniversity();
  return (
    <>
      <p className="classBreadcrumb">
        <Link to={path()} className="classBreadcrumbLink">
          ホーム
        </Link>{" "}
        &gt;{" "}
        <Link to={path("/career")} className="classBreadcrumbLink">
          キャリア・インターン
        </Link>{" "}
        &gt; {crumb}
      </p>

      <div className="classPageHeading">
        <h1 className="classPageTitle">
          <Icon aria-hidden="true" />
          {title}
        </h1>
        <p className="classPageLead">{children}</p>
      </div>
    </>
  );
}

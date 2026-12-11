import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useUniversity } from "../university/universityContextValue";
import { COMING_SOON_NOTICE } from "../../data/comingSoon";
import "../../styles/utility/ComingSoon.css";
import "../../styles/class/ClassTop.css";
import "../../styles/circle/CircleTop.css";

// サークル・課外活動の3機能カード（LifeCategoryGrid と同じ構造・スタイル）。
// アイコンは灰色の丸（.circleTopIconPlaceholder）で仮置きしている。
// 2・3枚目は仮のカードで遷移先がないため、常に「準備中」表示にする。
// （/circles/<id> はサークル詳細のルートに当たるので、仮のパスは置かない）
type Category = {
  title: string;
  description: string;
  to?: string;
  ctaLabel?: string;
};

const categories: Category[] = [
  {
    title: "サークル検索",
    description: "ジャンルやキーワードからサークル・団体を探す",
    to: "/circles/search",
    ctaLabel: "サークルを探す",
  },
  {
    title: "新歓情報（仮）",
    description: "新歓イベントや説明会の情報をチェック",
  },
  {
    title: "イベント情報（仮）",
    description: "学園祭や大会など、課外活動のイベントを確認",
  },
];

export default function CircleCategoryGrid() {
  const { path } = useUniversity();
  return (
    <section className="circleCategories" aria-label="サークル・課外活動のメニュー">
      <div className="classTopFeatures">
        {categories.map((item) => {
          const comingSoon = !item.to;
          return (
            <article
              className={`classTopFeatureCard isGreen${comingSoon ? " isComingSoon" : ""}`}
              key={item.title}
            >
              <span className="classTopFeatureIcon circleTopIconPlaceholder" aria-hidden="true" />
              <h2 className="classTopFeatureTitle">{item.title}</h2>
              <p className="classTopFeatureDesc">{item.description}</p>
              {!item.to ? (
                <span className="classTopFeatureBtn isComingSoon" role="link" aria-disabled="true" tabIndex={0}>
                  準備中
                  <span className="comingSoonTip" role="tooltip">{COMING_SOON_NOTICE}</span>
                </span>
              ) : (
                <Link className="classTopFeatureBtn" to={path(item.to)}>
                  {item.ctaLabel}
                  <ChevronRight aria-hidden="true" />
                </Link>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

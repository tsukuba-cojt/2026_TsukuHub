import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useUniversity } from "../university/universityContextValue";
import { circleMenuItems } from "../utility/circleMenuItems";
import { COMING_SOON_NOTICE } from "../../data/comingSoon";
import "../../styles/utility/ComingSoon.css";
import "../../styles/class/ClassTop.css";
import "../../styles/circle/CircleTop.css";

// サークル・課外活動の3機能カード（LifeCategoryGrid と同じ構造・スタイル）。
// 項目・遷移先は GlobalNav のドロップダウンと共有の circleMenuItems を再利用。
// アイコン未定の項目は灰色の丸（.circleTopIconPlaceholder）で仮置きしている。
export default function CircleCategoryGrid() {
  const { path } = useUniversity();
  return (
    <section className="circleCategories" aria-label="サークル・課外活動のメニュー">
      <div className="classTopFeatures">
        {circleMenuItems.map((item) => (
          <article
            className={`classTopFeatureCard ${item.colorClass}${item.path ? "" : " isComingSoon"}`}
            key={item.label}
          >
            {item.icon ? (
              <span className="classTopFeatureIcon">
                <item.icon aria-hidden="true" />
              </span>
            ) : (
              <span className="classTopFeatureIcon circleTopIconPlaceholder" aria-hidden="true" />
            )}
            <h2 className="classTopFeatureTitle">{item.label}</h2>
            <p className="classTopFeatureDesc">{item.description}</p>
            {item.path ? (
              <Link className="classTopFeatureBtn" to={path(item.path)}>
                {item.ctaLabel}
                <ChevronRight aria-hidden="true" />
              </Link>
            ) : (
              <span className="classTopFeatureBtn isComingSoon" role="link" aria-disabled="true" tabIndex={0}>
                準備中
                <span className="comingSoonTip" role="tooltip">{COMING_SOON_NOTICE}</span>
              </span>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

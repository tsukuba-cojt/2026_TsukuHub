import { UsersRound } from "lucide-react";
import "../../styles/class/ClassTop.css";
import "../../styles/circle/CircleTop.css";

// サークル・課外活動トップページのヒーローセクション（LifeTopHero と同じ構造）
function CircleTopHero() {
  return (
    <section className="classTopHero circleTopHero">
      <div className="classTopHeroText">
        <h1 className="classTopHeroTitle">
          <UsersRound aria-hidden="true" />
          サークル・課外活動
        </h1>
        <p className="classTopHeroDesc">
          気になる活動や団体が見つかる。
          <br />
          新歓やイベントのお知らせもチェックしてみよう。
        </p>
      </div>
    </section>
  );
}

export default CircleTopHero;

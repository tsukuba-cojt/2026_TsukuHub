import Globalnav from "../components/utility/Globalnav";
import Footer from "../components/utility/Footer";
import CircleTopHero from "../components/circle/CircleTopHero";
import CircleCategoryGrid from "../components/circle/CircleCategoryGrid";
import CircleBoardSection from "../components/circle/CircleBoardSection";
import "../styles/class/Class.css";
import "../styles/class/ClassTop.css";
import "../styles/circle/CircleTop.css";

// サークル・課外活動トップページ（/circles）。
// 構成は生活・便利情報トップ（Life.tsx）／講義・履修トップ（ClassTop.tsx）と同じ。
function CircleTop() {
  return (
    <div className="classPage">
      <Globalnav />
      <main className="classPageLayout">
        <CircleTopHero />
        <CircleCategoryGrid />
        <CircleBoardSection />
      </main>
      <Footer />
    </div>
  );
}

export default CircleTop;

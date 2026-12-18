import { ArrowDown, ArrowUpRight, Bike, CalendarDays, ClipboardList, House, MapPin, TrainFront } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useUniversity } from "../components/university/universityContextValue";
import Footer from "../components/utility/Footer";
import Globalnav from "../components/utility/Globalnav";
import { generalAreas, housingTimeline, officialHousingLinks, tsukubaAreas, type AreaFocus, type HousingTrack } from "../data/housing";
import "../styles/class/Class.css";
import "../styles/class/ClassTop.css";
import "../styles/life/LifeInfo.css";
import "../styles/life/Housing.css";

const areaOptions: { value: AreaFocus | "all"; label: string }[] = [
  { value: "all", label: "すべて" },
  { value: "campus", label: "大学の近く" },
  { value: "transit", label: "駅・バス重視" },
];

const trackOptions: { value: HousingTrack; label: string }[] = [
  { value: "rental", label: "民間賃貸" },
  { value: "dorm", label: "学生宿舎" },
];

export default function LifeHousing() {
  const { university, path } = useUniversity();
  const isTsukuba = university?.slug === "tsukuba";
  const [focus, setFocus] = useState<AreaFocus | "all">("all");
  const [track, setTrack] = useState<HousingTrack>("rental");
  const areas = (isTsukuba ? tsukubaAreas : generalAreas).filter((area) => focus === "all" || area.focus.includes(focus));
  const references = isTsukuba
    ? [officialHousingLinks.dormGuide, officialHousingLinks.campusAccess, officialHousingLinks.movingGuide, officialHousingLinks.rentalGuide]
    : [officialHousingLinks.rentalGuide];

  return (
    <div className="classPage">
      <Globalnav />
      <main className="classPageLayout housingPage">
        <nav className="classBreadcrumb" aria-label="パンくずリスト">
          <Link to={path()} className="classBreadcrumbLink">ホーム</Link>{" > "}
          <Link to={path("/life")} className="classBreadcrumbLink">生活・便利情報</Link>{" > "}
          <span aria-current="page">住まい情報</span>
        </nav>

        <header className="classTopHero lifeInfoHero housingHero">
          <div className="classTopHeroText">
            <h1 className="classTopHeroTitle lifeInfoTitle"><House aria-hidden="true" /><span>住まい情報</span></h1>
            <p className="classTopHeroDesc lifeInfoDesc">{isTsukuba ? "筑波での部屋探し。通うキャンパスと暮らし方から、住む場所を考えてみましょう。" : "通学しやすいエリアの選び方と、入居までの準備を確認できます。"}</p>
          </div>
          <nav className="housingJumpLinks" aria-label="ページ内メニュー">
            <a className="classTopFeatureBtn" href="#housing-areas"><MapPin aria-hidden="true" />エリアを比べる<ArrowDown aria-hidden="true" /></a>
            <a className="classTopFeatureBtn" href="#housing-schedule"><CalendarDays aria-hidden="true" />部屋探しの流れ<ArrowDown aria-hidden="true" /></a>
          </nav>
        </header>

        <section id="housing-areas" className="housingSection" aria-labelledby="housing-area-heading">
          <div className="housingSectionHead">
            <h2 id="housing-area-heading">エリアの特徴</h2>
            <p>{isTsukuba ? "第一〜第三エリア、医学エリア、春日エリアなど、普段通う建物を先に確認しましょう。" : "授業を受ける建物や、普段使う交通手段に合わせて候補を比べてみましょう。"}</p>
          </div>
          <div className="lifeInfoFilterBar lifeInfoFilterChips housingChoices" role="group" aria-label="エリアの絞り込み">
            {areaOptions.map((option) => (
              <button className="lifeInfoFilterChip" type="button" key={option.value} aria-pressed={focus === option.value} onClick={() => setFocus(option.value)}>{option.label}</button>
            ))}
          </div>
          <ul className="housingAreaGrid">
            {areas.map((area) => {
              const Icon = area.focus.includes("campus") ? Bike : TrainFront;
              return (
                <li className="housingAreaCard" key={area.name}>
                  <div className="housingAreaTitle"><span><Icon aria-hidden="true" /></span><h3>{area.name}</h3></div>
                  <p>{area.description}</p>
                  <div className="housingAreaCheck"><strong>内見前に確認</strong><p>{area.check}</p></div>
                  {area.guide && <a className="housingGuideLink" href={area.guide.url}>{area.guide.label}<ArrowUpRight aria-hidden="true" /></a>}
                </li>
              );
            })}
          </ul>
        </section>

        <section id="housing-schedule" className="housingSection" aria-labelledby="housing-schedule-heading">
          <div className="housingSectionHead">
            <h2 id="housing-schedule-heading">部屋探しのスケジュール</h2>
            <p>探し始めから入居後までの流れです。募集・契約の日程は、大学や物件の案内で確認してください。</p>
          </div>
          <div className="lifeInfoFilterBar lifeInfoFilterChips housingChoices" role="group" aria-label="住まいの種類">
            {trackOptions.map((option) => (
              <button className="lifeInfoFilterChip" type="button" key={option.value} aria-pressed={track === option.value} onClick={() => setTrack(option.value)}>{option.label}</button>
            ))}
          </div>
          <div className="housingSchedulePanel">
            <ol className="housingTimeline">
              {housingTimeline[track].map((step, index) => (
                <li key={step.title}>
                  <span className="housingStepNumber" aria-hidden="true">{index + 1}</span>
                  <div><p className="housingStepTime">{step.when}</p><h3>{step.title}</h3><p>{isTsukuba ? step.tsukubaBody ?? step.body : step.body}</p></div>
                </li>
              ))}
            </ol>
            {track === "dorm" && isTsukuba && (
              <a className="housingGuideLink" href={officialHousingLinks.newStudentDormGuide.url}>筑波大学の新入生向け入居案内を見る<ArrowUpRight aria-hidden="true" /></a>
            )}
          </div>
        </section>

        <section className="housingResources" aria-labelledby="housing-resources-heading">
          <div className="housingAreaTitle"><span><ClipboardList aria-hidden="true" /></span><h2 id="housing-resources-heading">公式案内</h2></div>
          <ul>
            {references.map((guide) => (
              <li key={guide.url}><a className="housingGuideLink" href={guide.url}>{guide.label}<ArrowUpRight aria-hidden="true" /></a></li>
            ))}
          </ul>
        </section>
      </main>
      <Footer />
    </div>
  );
}

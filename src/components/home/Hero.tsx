import "../../styles/home/Hero.css";
import { useUniversity } from "../university/universityContextValue";

function Hero() {
  const { university } = useUniversity();

  return (
    <section className="hero">
      <div className="heroInner">
        <div className="heroContent">
          <h1 className="heroTitle">
            {university?.short_name}生の「
            <span className="heroTitleAccent">知りたい</span>
            」が、
            <br />
            ここに全部ある。
          </h1>

          <p className="heroDescription">
            授業、サークル、就活、生活情報まで、
            <br />
            {university?.short_name}生に必要な情報をまとめて見つけよう。
          </p>
        </div>
      </div>
    </section>
  );
}

export default Hero;

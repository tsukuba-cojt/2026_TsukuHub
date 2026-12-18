import logoBlue from "../../assets/utility/header_footer/logo-blue.svg";

export default function LandingLoading() {
  const isNative = document.documentElement.classList.contains("platform-native");

  if (!isNative) {
    return <div className="landingLoading" role="status">Loading...</div>;
  }

  return (
    <div className="landingLoading native-landing-loading" role="status" aria-live="polite">
      <div className="native-loading-content">
        <img src={logoBlue} alt="TsukuHub" />
        <span className="native-loading-spinner" aria-hidden="true" />
        <span>読み込み中</span>
      </div>
    </div>
  );
}

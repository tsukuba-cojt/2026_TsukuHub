import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { nativeScrollPositionKey, nativeTabNavigationKey } from "../../lib/nativeNavigation";

// ページ遷移（pathname の変化）時に必ずページ最上部から表示するためのコンポーネント。
// hash（ページ内アンカー）だけの変化では発火しないため、アンカー遷移は妨げない。
function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    const isNative = document.documentElement.classList.contains("platform-native");
    if (!isNative) {
      window.scrollTo(0, 0);
      return;
    }

    let restorePath: string | null = null;
    let restoreY = 0;
    try {
      restorePath = sessionStorage.getItem(nativeTabNavigationKey);
      sessionStorage.removeItem(nativeTabNavigationKey);
      if (restorePath === pathname) {
        restoreY = Number(sessionStorage.getItem(nativeScrollPositionKey(pathname)) ?? 0);
      }
    } catch {
      restorePath = null;
    }

    const frame = window.requestAnimationFrame(() => {
      window.scrollTo(0, restorePath === pathname && Number.isFinite(restoreY) ? restoreY : 0);
    });
    const saveScroll = () => {
      try {
        sessionStorage.setItem(nativeScrollPositionKey(pathname), String(window.scrollY));
      } catch {
        // Scrolling remains available if WebKit storage is unavailable.
      }
    };
    window.addEventListener("scroll", saveScroll, { passive: true });

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", saveScroll);
    };
  }, [pathname]);

  return null;
}

export default ScrollToTop;

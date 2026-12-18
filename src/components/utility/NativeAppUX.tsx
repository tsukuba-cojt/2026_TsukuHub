import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Keyboard } from "@capacitor/keyboard";
import { BriefcaseBusiness, BookOpen, House, UsersRound, Utensils, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useUniversity } from "../university/universityContextValue";
import { resolveTenantPath } from "../../lib/tenantNavigation";
import { nativeScrollPositionKey, nativeTabNavigationKey } from "../../lib/nativeNavigation";

const isNative = Capacitor.isNativePlatform();

const tabItems = [
  { label: "ホーム", path: "/", matches: ["/"], Icon: House },
  { label: "授業", path: "/class/top", matches: ["/class", "/class/"], Icon: BookOpen },
  { label: "サークル", path: "/circles/search", matches: ["/circles/"], Icon: UsersRound },
  { label: "生活", path: "/life", matches: ["/life", "/life/"], Icon: Utensils },
  { label: "キャリア", path: "/career", matches: ["/career", "/career/"], Icon: BriefcaseBusiness },
];

export function NativeTabBar() {
  const { path, university } = useUniversity();
  const location = useLocation();

  if (!isNative) return null;

  const relativePath = university
    ? resolveTenantPath(location.pathname, university.slug).relativePath
    : "/";

  return (
    <nav className="native-tab-bar" aria-label="メインナビゲーション">
      {tabItems.map(({ label, path: target, matches, Icon }) => {
        const targetPath = path(target);
        const active = matches.some((prefix) => {
          if (prefix === "/") return relativePath === "/";
          const basePath = prefix.replace(/\/$/, "");
          return relativePath === basePath || relativePath.startsWith(`${basePath}/`);
        });

        return (
          <Link
            aria-current={active ? "page" : undefined}
            aria-label={label}
            className={`native-tab${active ? " is-active" : ""}`}
            key={target}
            onClick={() => {
              if (!isNative) return;
              try {
                sessionStorage.setItem(nativeScrollPositionKey(location.pathname), String(window.scrollY));
                if (targetPath === location.pathname) {
                  sessionStorage.removeItem(nativeTabNavigationKey);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  return;
                }
                sessionStorage.setItem(nativeTabNavigationKey, targetPath);
              } catch {
                // Navigation still works if WebKit storage is unavailable.
              }
            }}
            to={targetPath}
            viewTransition
          >
            <Icon aria-hidden="true" className="native-tab-icon" strokeWidth={active ? 2.4 : 1.9} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function NativeAppRuntime() {
  const [connection, setConnection] = useState<"offline" | "online" | null>(null);

  useEffect(() => {
    if (!isNative) return;

    let mounted = true;
    let onlineTimer: ReturnType<typeof setTimeout> | undefined;
    let keyboardListeners: Array<{ remove: () => Promise<void> }> = [];

    const showOffline = () => {
      if (onlineTimer) clearTimeout(onlineTimer);
      setConnection("offline");
    };
    const showOnline = () => {
      setConnection("online");
      onlineTimer = setTimeout(() => setConnection(null), 3200);
    };
    const keyboardWillShow = () => document.documentElement.classList.add("keyboard-open");
    const keyboardDidShow = () => {
      const activeElement = document.activeElement;
      if (
        activeElement instanceof HTMLElement &&
        activeElement.matches("input, textarea, select, [contenteditable='true']")
      ) {
        activeElement.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };
    const keyboardDidHide = () => document.documentElement.classList.remove("keyboard-open");

    window.addEventListener("offline", showOffline);
    window.addEventListener("online", showOnline);
    if (!navigator.onLine) showOffline();

    void Promise.all([
      Keyboard.addListener("keyboardWillShow", keyboardWillShow),
      Keyboard.addListener("keyboardDidShow", keyboardDidShow),
      Keyboard.addListener("keyboardDidHide", keyboardDidHide),
    ]).then((listeners) => {
      if (mounted) keyboardListeners = listeners;
      else listeners.forEach((listener) => void listener.remove());
    }).catch(() => {
      // Native keyboard resizing still works if event listeners are unavailable.
    });

    return () => {
      mounted = false;
      if (onlineTimer) clearTimeout(onlineTimer);
      window.removeEventListener("offline", showOffline);
      window.removeEventListener("online", showOnline);
      document.documentElement.classList.remove("keyboard-open");
      keyboardListeners.forEach((listener) => void listener.remove());
    };
  }, []);

  if (!isNative || !connection) return null;

  return (
    <div
      className={`native-connection-notice${connection === "online" ? " is-online" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span>{connection === "offline" ? "インターネットに接続できません。接続を確認してください。" : "インターネット接続が復帰しました。"}</span>
      <button
        type="button"
        aria-label="通知を閉じる"
        onClick={() => setConnection(null)}
      >
        <X aria-hidden="true" size={18} />
      </button>
    </div>
  );
}

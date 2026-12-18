import { Capacitor } from "@capacitor/core";

// Email links must also work outside the app's local WebView.
export function publicOrigin() {
  return Capacitor.isNativePlatform() ? "https://tsukuhub.com" : window.location.origin;
}

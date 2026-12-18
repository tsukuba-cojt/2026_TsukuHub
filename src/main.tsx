import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import "./index.css";
import "./styles/native.css";
import App from "./App.tsx";

if (Capacitor.isNativePlatform()) {
  const root = document.documentElement;
  root.classList.add("platform-native", `platform-${Capacitor.getPlatform()}`);
  root.style.colorScheme = "light";
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import ViewportPreview from "./components/dev/ViewportPreview";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    {import.meta.env.DEV && window.self === window.top && <ViewportPreview />}
  </StrictMode>
);

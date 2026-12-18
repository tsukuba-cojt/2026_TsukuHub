import { defineConfig, loadEnv, type ResolvedConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import { generateCourseAssets } from "./scripts/courseAssets";

export default defineConfig(({ mode }) => {
  const ios = mode === "ios";
  if (ios) {
    const env = loadEnv(mode, process.cwd());
    if (!env.VITE_SUPABASE_URL?.startsWith("https://") || !env.VITE_SUPABASE_PUBLISHABLE_KEY) {
      throw new Error("iOS ビルドには Supabase の HTTPS URL と公開キーが必要です");
    }
  }
  return {
    build: ios ? { outDir: "dist/ios" } : undefined,
    plugins: [
      react(),
      ...(process.env.VITEST ? [] : [
        {
          name: "course-page-assets",
          async configResolved(config: ResolvedConfig) {
            await generateCourseAssets(config.publicDir);
          },
        },
        ...(ios ? [] : [cloudflare()]),
      ]),
    ],
  };
});

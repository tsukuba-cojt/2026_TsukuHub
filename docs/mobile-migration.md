# TsukuHub の Web・iOS・Android 共通設計

2026-12-18 更新 ｜ Web 調査時点 `1f15f2d` ｜ [iOS 公開準備](ios-release.md)

**tsukuhub.com を継続し、同じ React アプリを iOS にも提供する。** 本番では同じ Supabase プロジェクトの Auth・DB・Storage・Edge Functions を利用する。アカウント移行、別 DB、Microsoft OAuth は今回の対象外。セッションは端末ごとに独立する。大学・権限・機能フラグによる差を除き、管理者、企業、学食スタッフを含む全ルートが対象。Android は後続。

## 1. 現状と調査範囲

| 場所 | 役割 |
|---|---|
| `package.json`、`package-lock.json`、`tsconfig*.json` | npm、React 19、TypeScript 6、Vite 8、React Router 7、Supabase JS 2、Vitest 4、ESLint 10。地図は Leaflet / React Leaflet、CSV は Papa Parse |
| `index.html` → `src/main.tsx` → `src/App.tsx` | createRoot、StrictMode、BrowserRouter。ルートから筑波大学へ転送。大学別 URL と管理・企業・学食スタッフ用 URL が共存 |
| `src/pages`、`components`、`styles`、`index.css` | 画面、認証・大学・機能別の表示制御、共通 UI と CSS |
| `src/features`、`lib`、`services`、`types`、`data` | 卒業判定・時間割、検索・認証補助、Supabase とカタログへのアクセス、型・定義データ |
| `src/assets`、`public`、ルートの `assets` | バンドル対象の画像、静的配信用の JSON・画像、素材。ルートの素材は自動同梱を前提にしない |
| `src/script`、`scripts/courseAssets.ts` | 年度別データの同期などの運用処理と、ビルド時の科目別分割・一覧生成 |
| `vite.config.ts`、`wrangler.jsonc`、`src/seo` | Cloudflare Vite プラグイン、Worker による公開ページ HTML・サイトマップ配信、クライアント側のメタ情報と科目共通処理 |
| `supabase/` | migrations、RLS、Storage ポリシー、seed、imports、SQL テスト、応募通知 Edge Function |
| `README.md`、`docs/`、`supabase/README.md` | 運用手順、要求仕様、データモデル、卒業判定テスト、認証設定 |

Capacitor 8.7.1 と iOS プロジェクトを追加。Android は未導入。`Microsoft/Windows/PowerShell/ModuleAnalysisCache` は OAuth 実装ではない。

**12月16日の導入前検証結果**　Git 管理対象の一時コピーで既存の node_modules を使用。通常ビルドは public 以下に書き込むため元ツリーでは実行していない。

- Node.js 20.20.2 で `npm run build` 成功。環境変数なしでもコンパイルは通るが、`src/lib/supabase.ts` が起動時に例外を投げる。ダミーの公開設定で Vite を再ビルドし、`dist/client/index.html` と別の Worker 出力 `dist/2026_tsukuhub` を確認した。
- Node 20 では Supabase 初期化時にネイティブ WebSocket がなく `circleService.test.ts` の読み込みに失敗。`volta run --node 22.20.0 npm test` で **75 ファイル、586 件すべて成功**。既定の Node は変更していない。
- Xcode 27.3 を確認。[Capacitor 8 の要件](https://capacitorjs.com/docs/v8/getting-started/environment-setup) は Node 22 以上、Xcode 26 以上。8 系を採用候補にし、手元にある Node 22.20.0 を開発・CI の基準にする。
- 静的調査と Web ビルド・単体テストまで。実機、署名、実際の Supabase Dashboard・DB・メールテンプレート、外部サービスとの疎通は未確認。

## 2. 再利用の境界とビルド

| 判断 | 対象と対応 |
|---|---|
| 原則共用 | 授業検索、時間割、卒業判定の計算・型・テスト、各サービスのクエリ、大学ごとの機能フラグ、既存 DB・RLS・Storage・通知処理。権限は引き続きサーバーで判定する |
| 共用して一部修正 | 学生向け React 画面・CSS、AuthContext、大学選択、ルート、画像・CSV 入力。復帰 URL、外部ブラウザ、秘密情報の保存、アプリ復帰を小さな共通インターフェースに集め、Web は従来動作を維持する |
| Web・運用側に残す | Worker、SEO 用 HTML、サイトマップ、データ同期・アカウント発行。管理・企業・スタッフ用の React 画面は共通利用する |

1. Web は `npm run build` と既存の Worker 配信を維持。iOS は Node 22 で `npm run ios:sync` を実行する。Vite の ios モードだけ Cloudflare プラグインを除き、科目分割処理は共用。`dist/ios` を Capacitor がコピーする。リモートサイトの常時読み込みは行わない。
2. JSON は当面、年度替わり・訂正時に Web と同じスナップショットから再ビルド・再配布する。公開前に 2023〜2026 年度の検索・詳細と卒業判定結果を比較する。Web 更新だけではインストール済みのデータは変わらない。アプリの自動更新やバックグラウンド実行を前提にしない。
3. 旧版にも訂正を届ける必要があれば HTTPS で版情報だけ起動・復帰時に確認する。差分がある年度の一覧、詳細、卒業判定データをまとめて取得し、形式・チェックサムを検証後に一括切替。失敗時は直前の完全な版か同梱版を使う。現在は未実装。配信側のアクセス制限、CORS、キャッシュ、アプリ内の年度定数も見直す。

4. ビルド前に `VITE_SUPABASE_URL` と `VITE_SUPABASE_PUBLISHABLE_KEY` を検査。配布物は読めるため service_role、Entra の秘密鍵、運用スクリプト用の秘密情報は入れない。実機のオリジンで API・Storage・画像取得を確認する。

## 3. Supabase 認証

### 現行ログインを維持する

- `pages/Login.tsx` は signInWithPassword、`pages/Signup.tsx` は signUp に university_slug、氏名、学年、所属等を渡す。`components/auth/AuthContext.tsx` のセッション監視と大学チェックは共用する。Safari と WebView のログイン状態は別に扱う。
- `Signup.tsx`、`PasswordRecovery.tsx`、`company/CompanyLogin.tsx` は `src/lib/publicOrigin.ts` でリンク生成元を共通化した。Web は現在のオリジン、アプリは https://tsukuhub.com を使う。メール確認と再設定はブラウザで完了し、アプリで再ログインする。下記の Universal Links は将来案。
- アプリ内完結に進む際は iOS Universal Links を専用パスに限定し、Associated Domains と公開ドメインの apple-app-site-association を設定。Worker が JSON を HTML に置き換えないことを確認する。未インストール時の Web 導線を残す。[Capacitor App](https://capacitorjs.com/docs/v8/apis/app) の getLaunchUrl と appUrlOpen を一つの処理に集約し、許可したホスト・パス・大学を検証、ルーター準備後に一度だけ処理する。
- `components/auth/Confirm.tsx` はクエリの token_hash を verifyOtp で処理する。値がない場合や検証失敗時の待機を解消し、再送・ログイン導線を用意する。復旧メールは `supabase/README.md` の例ではフラグメントに token_hash がある。クエリとフラグメントを混同せず、`PasswordRecovery.tsx` の一時クライアントと通常セッションの分離を守る。消費後は URL から認証情報を除去し、ログにも残さない。
- 通常クライアントの保存先は SDK 既定。端末では Keychain、Android では Keystore で保護した保存先を SDK の storage として検討する。復帰時の更新、失効・ログアウト、再起動を確認。`lib/tenantSession.ts` の localStorage は大学選択の補助に限り、所属の証明には使わない。

## 4. モバイルで優先して検証する箇所

| 優先度 | 根拠と想定リスク | 対策・合格条件 |
|---|---|---|
| 高 | `App.tsx` の BrowserRouter、`lib/pageBack.ts` の履歴・referrer、`InternalLinkGuard.tsx` の同一オリジン判定 | 深い URL からの起動、再読み込み、戻る、大学切替を確認。履歴がなければ大学トップへ。公開 Web の内部リンクは許可したものだけアプリ内に変換。HashRouter への一律変更は復旧用フラグメントと競合する |
| 高 | `index.html` の viewport、`Header.css`、`GraduationCheck.css` 等の fixed・100vh | ノッチ、小画面、横向き、キーボード表示で送信・閉じる操作を確認。必要に応じ viewport-fit、safe-area-inset、dvh を組み合わせ、ネイティブ余白との二重適用を避ける |
| 高 | ダミー公開設定で dist/client は約 108 MiB、JS 約 1.34 MB。public/data の courses 約 41 MiB、course-pages 約 45 MiB。端末への配布サイズとは異なる | 年度切替時のメモリ・起動時間を測る。授業一覧と詳細の両方が JSON を使うため片方を即削除しない。必要なら年度別取得・版管理・画面分割を導入。更新を同梱だけに頼ると訂正にも再配布が必要 |
| 高 | `courseCatalog.ts` は欠損時に空配列を返す場合がある。大学情報等は Supabase に依存 | /data の MIME と既知の科目数を確認。機内モード・圏外復帰で空データと通信失敗を区別し、再試行を提供。応募やレビューの二重送信を防止 |
| 中 | `CsvDropzone.tsx`、`GraduationCheckDetailView.tsx` のファイル選択と window.open | Files / iCloud から成績 CSV を選択し、日本語・キャンセル・再選択と Web との判定一致を確認。内部遷移と外部ブラウザを分ける |
| 中 | `CafeteriaReviewForm.tsx`、`CircleEdit.tsx` の画像、スタッフ用 `MenuCamera.tsx` の getUserMedia | HEIC、大容量、権限拒否、復帰時の再選択を検証。採用する API に合わせ用途説明を追加。スタッフ用カメラは利用操作時に権限を求める |
| 中 | `ClassReviewForm.tsx`、`CircleReviewForm.tsx` の下書きは React の一時状態のみ、Leaflet の地図 | アプリ終了時には下書きが失われる点、利用者切替時の分離、回転・復帰後の地図サイズとタイル通信を確認 |

## 5. 実装順と完了条件

1. iOS で共通画面を起動し、ゲスト閲覧・ログイン・時間割を先に確認する。
2. 同じ検証環境を使い、Web で保存した時間割がアプリの再取得で反映され、アプリ側の編集が Web に戻ることを確認。投稿・画像・応募についても権限別に検証する。常時リアルタイム同期は仮定しない。
3. [公開チェックリスト](ios-release.md) で全ロールの同等性、審査要件、署名を確認してから TestFlight と審査へ進む。DB 変更では旧版互換性を維持する。
4. Android でも同じシナリオを検証し、戻る操作、ファイル権限、WebView の差に対応する。

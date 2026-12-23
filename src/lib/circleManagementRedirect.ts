// サークル管理画面（/circles/manage）のログイン後の戻り先。
// オープンリダイレクトを防ぐため、大学スラッグを除いたアプリ内のパスで、許可したルートのときだけ受け付ける。

export const CIRCLE_BOARD_POST_PATH = "/circles/board/new";

const ALLOWED_REDIRECT_PATHS: ReadonlySet<string> = new Set([CIRCLE_BOARD_POST_PATH]);

export function resolveCircleManagementRedirect(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  // "/" で始まり、"//"（プロトコル相対 URL）・バックスラッシュ・スキーム（":"）・制御文字を含まないものだけ
  if (!value.startsWith("/") || value.includes("//") || /[\\:\s]/.test(value)) return null;
  // クエリやハッシュは付けさせない（許可リストとの完全一致にする）
  return ALLOWED_REDIRECT_PATHS.has(value) ? value : null;
}

// 戻り先付きのログイン画面のパス（大学スラッグを除いた形。path() に渡す）
export function circleManagementLoginPath(redirect: string) {
  return `/circles/manage?redirect=${encodeURIComponent(redirect)}`;
}

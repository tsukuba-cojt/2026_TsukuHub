import { describe, expect, it } from "vitest";
import {
  CIRCLE_BOARD_POST_PATH,
  circleManagementLoginPath,
  resolveCircleManagementRedirect,
} from "./circleManagementRedirect";

describe("resolveCircleManagementRedirect", () => {
  it("許可したアプリ内のパスだけ受け付ける", () => {
    expect(resolveCircleManagementRedirect("/circles/board/new")).toBe(CIRCLE_BOARD_POST_PATH);
  });

  it.each([
    null,
    undefined,
    "",
    "circles/board/new",
    "//evil.example.com",
    "/\\evil.example.com",
    "https://evil.example.com/circles/board/new",
    "javascript:alert(1)",
    "/circles/board/new?x=1",
    "/circles/board/new#top",
    "/circles/board//new",
    "/circles/abc/edit",
    "/admin",
    "/circles/board/new ",
  ])("それ以外は拒否する: %s", (value) => {
    expect(resolveCircleManagementRedirect(value)).toBeNull();
  });

  it("ログイン画面のパスに戻り先をエンコードして付ける", () => {
    expect(circleManagementLoginPath(CIRCLE_BOARD_POST_PATH)).toBe("/circles/manage?redirect=%2Fcircles%2Fboard%2Fnew");
  });
});

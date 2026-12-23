import { describe, expect, it } from "vitest";
import {
  buildBoardPost,
  createInitialValues,
  formatScheduleSlot,
  isRequiredFilled,
  toScheduleSlots,
  validateBoardPost,
  type BoardPostFormValues,
} from "./boardPostFormState";

const filled = (overrides: Partial<BoardPostFormValues> = {}): BoardPostFormValues => ({
  ...createInitialValues("筑波大学演劇部"),
  genre: "live",
  title: "冬季公演",
  schedules: [{ id: "r1", date: "2026-12-19", startTime: "", endTime: "" }],
  place: "春日講堂",
  ...overrides,
});

describe("validateBoardPost", () => {
  it("必須項目がそろっていればエラーなし", () => {
    expect(validateBoardPost(filled())).toEqual({});
    expect(isRequiredFilled(filled())).toBe(true);
  });

  it("日付が空の行と、終了時刻が開始時刻より前の行をエラーにする", () => {
    const errors = validateBoardPost(filled({
      schedules: [
        { id: "a", date: "", startTime: "", endTime: "" },
        { id: "b", date: "2026-12-20", startTime: "18:00", endTime: "17:00" },
      ],
    }));
    expect(Object.keys(errors.scheduleRows ?? {})).toEqual(["a", "b"]);
  });

  it("お知らせは日時 0 件・場所なしでも投稿できる", () => {
    const values = filled({ genre: "notice", schedules: [], place: "" });
    expect(validateBoardPost(values)).toEqual({});
    expect(isRequiredFilled(values)).toBe(true);
  });

  it("お知らせ以外は日時 0 件・場所なしをエラーにする", () => {
    const errors = validateBoardPost(filled({ schedules: [], place: "" }));
    expect(errors.schedules).toBeDefined();
    expect(errors.place).toBeDefined();
  });

  it("URL の形式をチェックする", () => {
    const errors = validateBoardPost(filled({
      relatedUrls: [
        { id: "u1", url: "https://example.com/form" },
        { id: "u2", url: "example.com" },
        { id: "u3", url: "" },
      ],
    }));
    expect(Object.keys(errors.relatedUrlRows ?? {})).toEqual(["u2"]);
    expect(validateBoardPost(filled({ online: true, onlineUrl: "zoom" })).place).toBeDefined();
  });
});

describe("日程の保存形式", () => {
  it("日付順（同じ日は開始時刻順）に並べ替える", () => {
    const slots = toScheduleSlots([
      { id: "1", date: "2026-12-20", startTime: "", endTime: "" },
      { id: "2", date: "2026-12-19", startTime: "18:00", endTime: "" },
      { id: "3", date: "2026-12-19", startTime: "13:00", endTime: "15:00" },
    ]);
    expect(slots.map((s) => `${s.date} ${s.startTime ?? ""}`)).toEqual([
      "2026-12-19 13:00",
      "2026-12-19 18:00",
      "2026-12-20 ",
    ]);
  });

  it("掲示板の既存データと同じ書き方で表示する", () => {
    expect(formatScheduleSlot({ date: "2026-12-19" })).toBe("12/19（土）");
    expect(formatScheduleSlot({ date: "2027-04-10", startTime: "18:00" })).toBe("4/10（土）18:00〜");
  });
});

describe("buildBoardPost", () => {
  it("関連リンクは空の行を除いて配列で保存する", () => {
    const post = buildBoardPost(
      { ...filled({ relatedUrls: [{ id: "a", url: " https://a.example " }, { id: "b", url: "" }] }), genre: "live" },
      { id: "x", imageUrl: null },
    );
    expect(post.relatedUrls).toEqual(["https://a.example"]);
  });

  it("お知らせで日時・場所が空なら schedule / place を省略する", () => {
    const post = buildBoardPost(
      { ...filled({ genre: "notice", schedules: [], place: "" }), genre: "notice" },
      { id: "x", imageUrl: null, now: new Date(2026, 11, 23) },
    );
    expect(post.schedule).toBeUndefined();
    expect(post.place).toBeUndefined();
    expect(post.postedAt).toBe("2026-12-23");
  });

  it("申込締切は新歓・メンバー募集のときだけ保存する", () => {
    const base = filled({ applicationDeadline: "2027-04-01" });
    expect(buildBoardPost({ ...base, genre: "live" }, { id: "x", imageUrl: null }).applicationDeadline).toBeUndefined();
    expect(buildBoardPost({ ...base, genre: "shinkan" }, { id: "x", imageUrl: null }).applicationDeadline).toBe("2027-04-01");
  });
});

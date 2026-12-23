import { beforeEach, describe, expect, it } from "vitest";
import { formatScheduleSlot } from "../circleBoardPosts";
import {
  buildPreviewPost,
  clearBoardPostDraft,
  createInitialValues,
  isRequiredFilled,
  loadBoardPostDraft,
  saveBoardPostDraft,
  toCreatePayload,
  toScheduleSlots,
  validateBoardPost,
  type BoardPostFormValues,
} from "./boardPostFormState";

const filled = (overrides: Partial<BoardPostFormValues> = {}): BoardPostFormValues => ({
  ...createInitialValues(),
  genre: "live",
  title: "冬季公演",
  schedules: [{ id: "r1", date: "2026-12-19", startTime: "", endTime: "" }],
  place: "春日講堂",
  ...overrides,
});

describe("validateBoardPost", () => {
  it("必須項目がそろっていればエラーなし（団体名は入力させない）", () => {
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

  it("URL の形式をチェックする（javascript: などは不可）", () => {
    const errors = validateBoardPost(filled({
      relatedUrls: [
        { id: "u1", url: "https://example.com/form" },
        { id: "u2", url: "example.com" },
        { id: "u3", url: "" },
        { id: "u4", url: "javascript:alert(1)" },
      ],
    }));
    expect(Object.keys(errors.relatedUrlRows ?? {})).toEqual(["u2", "u4"]);
    expect(validateBoardPost(filled({ online: true, onlineUrl: "zoom" })).place).toBeDefined();
  });
});

describe("日程", () => {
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

  it("掲示板の書き方で表示する", () => {
    expect(formatScheduleSlot({ date: "2026-12-19" })).toBe("12/19（土）");
    expect(formatScheduleSlot({ date: "2027-04-10", startTime: "18:00" })).toBe("4/10（土）18:00〜");
  });
});

describe("toCreatePayload", () => {
  it("団体名・circle_id を含めず、空の項目は送らない", () => {
    const payload = toCreatePayload({
      ...filled({ relatedUrls: [{ id: "a", url: " https://a.example " }, { id: "b", url: "" }] }),
      genre: "live",
    });
    expect(payload).toEqual({
      category: "live",
      title: "冬季公演",
      schedules: [{ date: "2026-12-19" }],
      place: "春日講堂",
      relatedUrls: ["https://a.example"],
    });
    expect(payload).not.toHaveProperty("organizationName");
    expect(payload).not.toHaveProperty("circleId");
  });

  it("オンラインのときは場所ではなく URL を送る", () => {
    const payload = toCreatePayload({ ...filled({ online: true, onlineUrl: "https://meet.example/x" }), genre: "live" });
    expect(payload.place).toBeUndefined();
    expect(payload.onlineUrl).toBe("https://meet.example/x");
  });

  it("申込締切は新歓・メンバー募集のときだけ送る", () => {
    const base = filled({ applicationDeadline: "2027-04-01" });
    expect(toCreatePayload({ ...base, genre: "live" }).applicationDeadline).toBeUndefined();
    expect(toCreatePayload({ ...base, genre: "shinkan" }).applicationDeadline).toBe("2027-04-01");
  });
});

describe("buildPreviewPost", () => {
  it("団体名はセッションの担当サークル名、画像はプレースホルダー", () => {
    const post = buildPreviewPost(
      { ...filled({ genre: "notice", schedules: [], place: "" }), genre: "notice" },
      { organizationName: "筑波大学演劇部", now: new Date(2026, 11, 23) },
    );
    expect(post.organizationName).toBe("筑波大学演劇部");
    expect(post.schedule).toBeUndefined();
    expect(post.place).toBeUndefined();
    expect(post.imageUrl).toBeNull();
    expect(post.postedAt).toBe("2026-12-23");
  });
});

describe("入力内容の一時保存", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    globalThis.sessionStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    } as Storage;
  });

  it("保存して読み出せ、消したら null になる", () => {
    const values = filled({ detail: "詳細", relatedUrls: [{ id: "x", url: "https://a.example" }] });
    saveBoardPostDraft(values);
    const restored = loadBoardPostDraft();
    expect(restored?.title).toBe("冬季公演");
    expect(restored?.detail).toBe("詳細");
    expect(restored?.schedules.map((row) => row.date)).toEqual(["2026-12-19"]);
    expect(restored?.relatedUrls.map((row) => row.url)).toEqual(["https://a.example"]);
    clearBoardPostDraft();
    expect(loadBoardPostDraft()).toBeNull();
  });

  it("壊れた内容は null", () => {
    store.set("tsukuhub-circle-board-post-draft", "{not json");
    expect(loadBoardPostDraft()).toBeNull();
  });
});

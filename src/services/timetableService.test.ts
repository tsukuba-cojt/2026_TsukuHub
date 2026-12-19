import { beforeEach, describe, expect, test, vi } from "vitest";
import { checkGraduation } from "../features/graduationCheck/tests/legacyEngine";
import type { TimetableHistory } from "../types/timetable";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  getCatalogCoursesByCodes: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));
vi.mock("./courseCatalog", () => ({
  getCatalogCoursesByCodes: mocks.getCatalogCoursesByCodes,
}));

import {
  buildTimetableHistoriesFromGraduationReport,
  contributeGuestTimetables,
  saveGraduationTimetables,
  saveTimetableHistories,
} from "./timetableService";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCatalogCoursesByCodes.mockResolvedValue(new Map());
});

describe("graduation check timetable persistence", () => {
  test("CSVの全年度を個別に保存し、途中で失敗しても後続の年度を保存する", async () => {
    const years = [2026, 2025, 2024, 2023];
    const failedYear = 2025;
    const report = checkGraduation(
      years.map((year) => ({
        id: `TEST${year}`, name: "年度確認科目", unit: 1, grade: "A" as const, year,
      })),
      "coins-ss-26",
    );
    const histories = await buildTimetableHistoriesFromGraduationReport({
      report, department: "情報科学類", major: "主専攻", admissionYear: 2023,
      sharePublic: false, universityId: "university-1",
    });
    for (const year of years) {
      const error = year === failedYear ? new Error("保存失敗") : null;
      mocks.rpc.mockResolvedValueOnce({ error });
    }

    const results = await saveGraduationTimetables(histories, "university-1");

    expect(results).toEqual(years.map((academicYear) => ({
      academicYear,
      status: academicYear === failedYear ? "failed" : "contributed",
    })));
    expect(mocks.rpc.mock.calls.map(([, args]) => args.submissions.map(
      (submission: { academic_year: number }) => submission.academic_year,
    ))).toEqual(years.map((year) => [year]));
    const submissionIds = mocks.rpc.mock.calls.map(([, args]) => args.target_submission_id);
    expect(new Set(submissionIds).size).toBe(1);
    expect(submissionIds[0]).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
  });

  test.each([false, true])("ゲストの成績と時間割を保存する（時間割掲載 %s）", async (sharePublic) => {
    const histories = await buildTimetableHistoriesFromGraduationReport({
      report: checkGraduation([
        { id: "TEST023", name: "科目1", unit: 1, grade: "F", year: 2023 },
        { id: "TEST024", name: "科目2", unit: 2, grade: "A+", year: 2024, transcriptCourseCategory: "C0" },
      ], "coins-ss-26"),
      department: "情報科学類", major: "主専攻", admissionYear: 2023,
      sharePublic, universityId: "university-1",
    });
    await expect(contributeGuestTimetables([{ ...histories[0], ownerId: "user-1" }], "university-1")).rejects.toThrow();
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({ error: null });
    const submissionId = "1b004822-63bf-4f60-9522-78f065881ba2";
    await contributeGuestTimetables(histories, "university-1", submissionId);
    expect(mocks.rpc).toHaveBeenCalledWith("contribute_guest_timetables", {
      target_university: "university-1",
      publish_timetable: sharePublic,
      target_submission_id: submissionId,
      submissions: [
        expect.objectContaining({
          courses: [expect.objectContaining({ grade: "A+", transcript_course_category: "C0", module_key: "other" })],
        }),
        expect.objectContaining({
          courses: [expect.objectContaining({ grade: "F", transcript_course_category: null, module_key: "other" })],
        }),
      ],
    });
    expect(mocks.from).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({ error: new Error("保存失敗") });
    await expect(contributeGuestTimetables(histories, "university-1")).rejects.toThrow("保存失敗");
  });
  test("所属コースを時間割履歴の表示へ残し、主専攻は独立して保存する", async () => {
    const report = checkGraduation([{ id: "EC31011", name: "作物学", unit: 1, grade: "A", year: 2026 }],
      "bioresources-26", { courseKey: "agrobiology" });
    const histories = await buildTimetableHistoriesFromGraduationReport({ report, department: "生物資源学類",
      major: "生物資源科学主専攻", admissionYear: 2026, sharePublic: false, universityId: "university-1" });
    expect(histories[0]).toMatchObject({ major: "生物資源科学主専攻", trackLabel: "生物資源科学主専攻・農林生物学コース" });
  });
  test("成績CSVの開講年度ごとに時間割履歴を生成する", async () => {
    const report = checkGraduation(
      [
        { id: "TEST023", name: "2023年度科目", unit: 1, grade: "A", year: 2023 },
        { id: "TEST026", name: "2026年度科目", unit: 2, grade: "B", year: 2026 },
      ],
      "coins-ss-26",
    );

    const histories = await buildTimetableHistoriesFromGraduationReport({
      report,
      department: "情報科学類",
      major: "ソフトウェアサイエンス主専攻",
      admissionYear: 2023,
      sharePublic: false,
      ownerId: "user-1",
      universityId: "university-1",
    });

    expect(mocks.getCatalogCoursesByCodes).toHaveBeenCalledWith(
      "university-1",
      ["TEST023"],
      2023,
    );
    expect(mocks.getCatalogCoursesByCodes).toHaveBeenCalledWith(
      "university-1",
      ["TEST026"],
      2026,
    );
    expect(histories.map((history) => history.academicYear)).toEqual([
      2026, 2023,
    ]);
  });

  test("判定後の年度別履歴と科目を既存のSupabaseテーブルへ保存する", async () => {
    const upsert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { id: "history-1" },
          error: null,
        }),
      }),
    });
    const deleteRows = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    const insert = vi.fn().mockResolvedValue({ error: null });
    mocks.from.mockImplementation((table: string) =>
      table === "timetable_histories"
        ? { upsert }
        : { delete: deleteRows, insert },
    );
    const history: TimetableHistory = {
      id: "local-1",
      ownerId: "user-1",
      displayName: "ソフトウェアサイエンス 1年次",
      department: "情報科学類",
      major: "ソフトウェアサイエンス主専攻",
      admissionYear: 2023,
      academicYear: 2023,
      studentYearLabel: "1年次",
      trackLabel: "ソフトウェアサイエンス主専攻",
      earnedUnits: 2,
      sharePublic: false,
      courses: [
        {
          id: "course-1",
          courseCode: "TEST023",
          courseName: "年度確認科目",
          credits: 2,
          grade: "A",
          transcriptCourseCategory: "B",
          academicYear: 2023,
          semester: "春A",
          schedule: "月1",
          category: "related",
          modules: ["springA"],
          slots: [{ day: "月", period: 1 }],
        },
      ],
    };

    await expect(
      saveTimetableHistories([history], "user-1", "university-1"),
    ).resolves.toEqual(["history-1"]);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        admission_year: 2023,
        academic_year: 2023,
      }),
      expect.any(Object),
    );
    expect(insert).toHaveBeenCalledWith([
      expect.objectContaining({
        history_id: "history-1",
        course_code: "TEST023",
        transcript_course_category: "B",
        category: "related",
        academic_year: 2023,
      }),
    ]);
  });
});

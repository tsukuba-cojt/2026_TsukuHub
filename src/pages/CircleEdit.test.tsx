import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { UniversityContext } from "../components/university/universityContextValue";
import { mockCircles } from "../components/circle/mockCircles";
import { CircleEditFormView } from "./CircleEdit";

vi.mock("../components/utility/Globalnav", () => ({ default: () => null }));
vi.mock("../components/utility/Footer", () => ({ default: () => null }));

const original = structuredClone(mockCircles[0]);
afterEach(() => { mockCircles[0] = structuredClone(original); });

function renderEditor() {
  return renderToStaticMarkup(
    <UniversityContext.Provider value={{ university: null, loading: false, error: null, path: (value = "/") => `/tsukuba${value}`, isFeatureEnabled: () => true }}>
      <MemoryRouter initialEntries={["/tsukuba/circles/c1/edit"]}>
        <Routes><Route path="/:universitySlug/circles/:circleId/edit" element={
          <CircleEditFormView circle={mockCircles[0]} memberCount={null} version={1} ratios={[]} onSave={vi.fn()} />
        } /></Routes>
      </MemoryRouter>
    </UniversityContext.Provider>,
  );
}

describe("サークル編集画面の雰囲気入力", () => {
  it("編集URLで雰囲気のタグ・説明欄と既存の値を表示する", () => {
    const html = renderEditor();
    expect(html).toContain('id="circleEditAtmosphereTags"');
    expect(html).toContain('id="circleEditAtmosphereDescription"');
    expect(html).toContain(original.detail.atmosphereDescription);
    expect(html).toContain(`#${original.detail.atmosphereTags[0]}`);
  });

  it("雰囲気が未入力でも編集用の入力欄を表示する", () => {
    mockCircles[0].detail.atmosphereTags = [];
    mockCircles[0].detail.atmosphereDescription = "";
    const html = renderEditor();
    expect(html).toContain('id="circleEditAtmosphereTags"');
    expect(html).toContain('id="circleEditAtmosphereDescription"');
  });
});

describe("サークルのジャケット画像", () => {
  it("未設定でもデフォルト画像をプレビューできる", () => {
    mockCircles[0].image = undefined;
    const html = renderEditor();
    expect(html).toContain('src="/images/circle-default-jacket.webp"');
    expect(html).toContain("デフォルトのジャケット画像");
    expect(html).not.toContain("デフォルト画像に戻す");
  });

  it("設定済みの画像をデフォルト表示に戻せる導線を表示する", () => {
    mockCircles[0].image = "https://example.com/circle-jacket.png";
    const html = renderEditor();
    expect(html).toContain('src="https://example.com/circle-jacket.png"');
    expect(html).toContain("デフォルト画像に戻す");
  });
});

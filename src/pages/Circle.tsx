import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useUniversity } from "../components/university/universityContextValue";
import Globalnav from "../components/utility/Globalnav";
import Footer from "../components/utility/Footer";
import CircleSearchPanel from "../components/circle/CircleSearchPanel";
import CircleCard from "../components/circle/CircleCard";
import ClassPagination from "../components/class/ClassPagination";
import { useCircleList } from "../components/circle/useCircleData";
import { LISTING_PAGE_SIZE } from "../lib/listingSearch";
import { CIRCLE_BATCH_SIZE, type CircleFilters, type CircleSort } from "../services/circleService";
import { trackSearchInteraction } from "../features/analytics/collector";
import "../styles/class/Class.css";
import "../styles/class/ClassSortBar.css";
import "../styles/circle/Circle.css";

function Circle() {
  const { path } = useUniversity();
  const [filters, setFilters] = useState<CircleFilters>({ name: "", category: "", activity: "", tags: [] });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [sort, setSort] = useState<CircleSort>("members");
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (filters === appliedFilters) return;
    const timer = window.setTimeout(() => setAppliedFilters(filters), 250);
    return () => window.clearTimeout(timer);
  }, [filters, appliedFilters]);

  const pageOffset = (page - 1) * LISTING_PAGE_SIZE;
  const batchOffset = Math.floor(pageOffset / CIRCLE_BATCH_SIZE) * CIRCLE_BATCH_SIZE;
  const { data, previousData, message } = useCircleList(appliedFilters, sort, batchOffset);
  const total = data?.total ?? previousData?.total;
  const totalPages = Math.max(1, Math.ceil((total ?? 0) / LISTING_PAGE_SIZE));
  const startInBatch = pageOffset - batchOffset;
  const pageItems = data?.items.slice(startInBatch, startInBatch + LISTING_PAGE_SIZE) ?? [];
  const tags = new Map<string, number>();
  for (const circle of (data ?? previousData)?.items ?? []) {
    for (const tag of circle.tags) tags.set(tag, (tags.get(tag) ?? 0) + 1);
  }
  const popularTags = [...tags].sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b, "ja"))
    .slice(0, 8).map(([tag]) => tag);
  const tagOptions = [...new Set([...filters.tags, ...popularTags])];
  const searching = filters !== appliedFilters;

  if (data && page > totalPages) setPage(totalPages);

  return (
    <div className="classPage">
      <Globalnav />
      <main className="classPageLayout">
        <div className="circlePageHeading">
          <p className="classBreadcrumb">
            <Link to={path()} className="classBreadcrumbLink">ホーム</Link>{" "}
            &gt;{" "}
            <Link to={path("/circles")} className="classBreadcrumbLink">サークル・課外活動</Link>{" "}
            &gt; サークル検索
          </p>
          <Link to={path("/circles/manage")} className="circleManagementLink">サークル管理者</Link>
        </div>

        <CircleSearchPanel filters={filters} tags={tagOptions} onChange={(next) => {
          trackSearchInteraction("circle_search_used");
          setFilters(next);
          setPage(1);
        }} />
        <div className="classSortBar circleSortBar">
          <p>{!searching && total !== undefined && <>検索結果 <span className="circleNumber">{total}</span>件</>}</p>
          <label>
            <span>並び替え</span>
            <select value={sort} onChange={(e) => { setSort(e.target.value as CircleSort); setPage(1); }}>
              <option value="members">人数順</option>
              <option value="name">名前順</option>
            </select>
          </label>
        </div>
        {(searching || message) && <p className="classStatus" role="status">
          {searching ? "サークル情報を読み込み中です。" : message}
        </p>}
        {!searching && !message && (
          pageItems.length > 0 ? <div className="circleCardList">
            {pageItems.map((circle) => <CircleCard circle={circle} key={circle.id} />)}
          </div> : <p className="classStatus">表示できるサークルがありません。</p>
        )}
        {!searching && totalPages > 1 && <ClassPagination currentPage={Math.min(page, totalPages)} totalPages={totalPages} onChangePage={setPage} />}
      </main>
      <Footer />
    </div>
  );
}

export default Circle;

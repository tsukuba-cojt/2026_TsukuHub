import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Megaphone } from "lucide-react";
import CircleSubPage from "../components/circle/CircleSubPage";
import ListingPagination from "../components/career/ListingPagination";
import ListingResultBar from "../components/career/ListingResultBar";
import { getCircleNotices, mockCircles, type Circle } from "../components/circle/mockCircles";
import { useUniversity } from "../components/university/universityContextValue";
import { getCircleById } from "../services/circleService";
import { paginateItems } from "../lib/listingSearch";

type NoticeSortKey = "newest" | "oldest";

const sortOptions: { key: NoticeSortKey; label: string }[] = [
  { key: "newest", label: "新着順" },
  { key: "oldest", label: "古い順" },
];

function CircleNoticeList() {
  const { university } = useUniversity();
  const { circleId } = useParams<{ circleId: string }>();
  const mockCircle = mockCircles.find((item) => item.id === circleId);
  const isDatabaseId = Boolean(circleId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(circleId));
  const [circle, setCircle] = useState<Circle | undefined>(mockCircle);
  const [circleLoading, setCircleLoading] = useState(isDatabaseId);
  const [circleLoadError, setCircleLoadError] = useState<string | null>(null);
  const [sort, setSort] = useState<NoticeSortKey>("newest");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!isDatabaseId || !circleId) {
      setCircle(mockCircle);
      setCircleLoading(false);
      setCircleLoadError(null);
      return;
    }
    if (!university?.id) return;

    let cancelled = false;
    setCircleLoading(true);
    setCircleLoadError(null);
    void getCircleById(circleId, university.id)
      .then(({ circle: savedCircle }) => {
        if (!cancelled) setCircle(savedCircle);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setCircle(undefined);
          setCircleLoadError(error instanceof Error ? error.message : "サークル情報を読み込めませんでした。");
        }
      })
      .finally(() => {
        if (!cancelled) setCircleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [circleId, isDatabaseId, mockCircle, university?.id]);

  const notices = useMemo(() => {
    const items = circle ? getCircleNotices(circle) : [];
    return sort === "newest" ? items : [...items].reverse();
  }, [circle, sort]);
  const paged = useMemo(() => paginateItems(notices, page), [notices, page]);

  return (
    <CircleSubPage circle={circle} circleId={circleId} label="お知らせ一覧" loading={circleLoading} message={circleLoadError}>
      {circleLoadError && <p className="reviewFormError" role="alert">{circleLoadError}</p>}
      <section className="sidebarCard circleDetailCard circleSubPageCard">
        <div className="circleDetailCardHead">
          <h1>
            <Megaphone aria-hidden="true" />
            サークルからのお知らせ
          </h1>
        </div>

        <ListingResultBar
          start={paged.start}
          end={paged.end}
          total={paged.total}
          filtering={false}
          sort={sort}
          sortOptions={sortOptions}
          onSort={(key) => {
            setSort(key);
            setPage(1);
          }}
        />

        {paged.items.length === 0 ? (
          <div className="careerInlineState">まだお知らせはありません。</div>
        ) : (
          <ul className="circleDetailNotices circleSubPageNotices">
            {paged.items.map((notice) => (
              <li key={`${notice.date}-${notice.title}`}>
                <time className="circleNumber">{notice.date}</time>
                <div>
                  <strong>{notice.title}</strong>
                  <p>{notice.body}</p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <ListingPagination page={page} pageCount={paged.pageCount} onPageChange={setPage} />
      </section>
    </CircleSubPage>
  );
}

export default CircleNoticeList;

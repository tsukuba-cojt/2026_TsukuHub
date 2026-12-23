import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Megaphone, SquarePen } from "lucide-react";
import CircleBoardPostCard from "./CircleBoardPostCard";
import {
  circleBoardCategories,
  type CircleBoardCategory,
  type CircleBoardPost,
} from "./circleBoardPosts";
import { useUniversity } from "../university/universityContextValue";
import { listCircleBoardPosts } from "../../services/circleBoardService";
import { getStoredCircleSession } from "../../services/circleManagementService";
import { CIRCLE_BOARD_POST_PATH, circleManagementLoginPath } from "../../lib/circleManagementRedirect";
import "../../styles/utility/ComingSoon.css";
import "../../styles/class/ClassGuide.css";
import "../../styles/circle/CircleBoard.css";

type FilterValue = "all" | CircleBoardCategory;
type SortOrder = "newest" | "oldest";

const filterOptions: { value: FilterValue; label: string }[] = [
  { value: "all", label: "すべて" },
  ...circleBoardCategories,
];

// サークル・課外活動トップの「サークル掲示板」セクション。
// 枠と見出しはキャリアトップの基礎知識セクションと同じ classGuidePanel を使う。
export default function CircleBoardSection() {
  const navigate = useNavigate();
  const { university, path } = useUniversity();
  const universityId = university?.id;
  // 取得結果は大学ごとに持ち、別の大学に切り替わったら読み込み中に戻す
  const [loaded, setLoaded] = useState<{ universityId: string; posts?: CircleBoardPost[] }>();
  const [filter, setFilter] = useState<FilterValue>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  // TODO: ブックマーク機能ができたら保存処理につなぐ（現状はローカル state のみ）
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!universityId) return;
    const controller = new AbortController();
    listCircleBoardPosts(universityId, controller.signal).then(
      (posts) => { if (!controller.signal.aborted) setLoaded({ universityId, posts }); },
      () => { if (!controller.signal.aborted) setLoaded({ universityId }); },
    );
    return () => controller.abort();
  }, [universityId]);

  const current = loaded && loaded.universityId === universityId ? loaded : undefined;
  const allPosts = current?.posts;
  const loading = !current;
  const loadFailed = current !== undefined && current.posts === undefined;

  // DB からは新しい順（created_at の降順）で届くので、古い順は逆にするだけ
  const posts = useMemo(() => {
    const source = allPosts ?? [];
    const filtered = filter === "all" ? source : source.filter((post) => post.category === filter);
    return sortOrder === "newest" ? filtered : [...filtered].reverse();
  }, [allPosts, filter, sortOrder]);

  // 投稿ボタンは常に表示する。サークル管理者のセッションがあれば投稿ページへ、なければ戻り先付きでログインへ
  //（セッションが期限切れかどうかは投稿ページで確かめる）
  const handlePostClick = () => {
    navigate(path(getStoredCircleSession() ? CIRCLE_BOARD_POST_PATH : circleManagementLoginPath(CIRCLE_BOARD_POST_PATH)));
  };

  const toggleBookmark = (id: string) => {
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="classTopGuides circleBoard">
      <section className="classGuidePanel circleBoardPanel" aria-labelledby="circleBoardTitle">
        <div className="classGuidePanelHead">
          <h2 className="classGuidePanelTitle" id="circleBoardTitle">
            <Megaphone aria-hidden="true" />
            サークル掲示板
          </h2>
          <button
            type="button"
            className="circleBoardPostBtn"
            aria-label="掲示板に投稿する"
            onClick={handlePostClick}
          >
            <span className="comingSoonTip circleBoardPostLabel" aria-hidden="true">投稿する</span>
            <span className="circleBoardPostIcon">
              <SquarePen aria-hidden="true" />
            </span>
          </button>
        </div>


        <div className="circleBoardFilters" role="group" aria-label="カテゴリで絞り込む">
          {filterOptions.map((option) => (
            <button
              type="button"
              key={option.value}
              className={`circleBoardChip${filter === option.value ? " isSelected" : ""}`}
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="circleBoardSort">
          <label>
            <select
              aria-label="並び替え"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value as SortOrder)}
            >
              <option value="newest">最新順</option>
              <option value="oldest">古い順</option>
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
        </div>

        <div className="circleBoardList">
          {loading ? (
            <p className="circleBoardEmpty" role="status">投稿を読み込んでいます…</p>
          ) : loadFailed ? (
            <p className="circleBoardEmpty" role="alert">投稿を読み込めませんでした。時間をおいて再度お試しください。</p>
          ) : posts.length > 0 ? (
            <div className="circleBoardGrid">
              {posts.map((post) => (
                <CircleBoardPostCard
                  key={post.id}
                  post={post}
                  bookmarked={bookmarkedIds.has(post.id)}
                  onToggleBookmark={toggleBookmark}
                />
              ))}
            </div>
          ) : (
            <p className="circleBoardEmpty">
              {allPosts && allPosts.length === 0 ? "まだ投稿はありません。" : "該当する投稿はまだありません。"}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

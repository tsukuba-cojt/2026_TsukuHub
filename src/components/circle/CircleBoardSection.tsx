import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Megaphone, SquarePen } from "lucide-react";
import CircleBoardPostCard from "./CircleBoardPostCard";
import {
  circleBoardCategories,
  mockCircleBoardPosts,
  type CircleBoardCategory,
} from "./mockCircleBoardPosts";
import { useUniversity } from "../university/universityContextValue";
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
  const { path } = useUniversity();
  const [filter, setFilter] = useState<FilterValue>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  // TODO: ブックマーク機能ができたら保存処理につなぐ（現状はローカル state のみ）
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => new Set());

  const posts = useMemo(() => {
    const filtered = filter === "all"
      ? mockCircleBoardPosts
      : mockCircleBoardPosts.filter((post) => post.category === filter);
    const direction = sortOrder === "newest" ? -1 : 1;
    return [...filtered].sort((a, b) => direction * a.postedAt.localeCompare(b.postedAt));
  }, [filter, sortOrder]);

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
            onClick={() => navigate(path("/circles/board/new"))}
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
          {posts.length > 0 ? (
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
            <p className="circleBoardEmpty">該当する投稿はまだありません。</p>
          )}
        </div>
      </section>
    </div>
  );
}

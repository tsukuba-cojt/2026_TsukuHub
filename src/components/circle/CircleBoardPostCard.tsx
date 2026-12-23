import { Bookmark, CalendarDays, MapPin } from "lucide-react";
import { AVATAR_COLORS } from "../../lib/userProfile";
import { circleBoardCategoryLabel, type CircleBoardPost } from "./mockCircleBoardPosts";

type CircleBoardPostCardProps = {
  post: CircleBoardPost;
  bookmarked: boolean;
  onToggleBookmark: (id: string) => void;
};

// "2026-12-14" → "12/14"
function formatPostedDate(isoDate: string) {
  const [, month, day] = isoDate.split("-");
  return `${Number(month)}/${Number(day)}`;
}

// サークル掲示板の投稿カード（サムネイル＋カテゴリ・タイトル・日程・場所・主催団体）
export default function CircleBoardPostCard({ post, bookmarked, onToggleBookmark }: CircleBoardPostCardProps) {
  const avatar = AVATAR_COLORS[post.organizationColor] ?? AVATAR_COLORS.gray;

  return (
    <article className="circleBoardCard">
      <div className="circleBoardThumb">
        {post.imageUrl ? <img src={post.imageUrl} alt="" /> : null}
      </div>
      <div className="circleBoardCardBody">
        <span className={`circleBoardBadge is-${post.category}`}>
          {circleBoardCategoryLabel[post.category]}
        </span>
        <h3 className="circleBoardCardTitle">{post.title}</h3>
        {/* お知らせは日時・場所なしで投稿できるため、空の項目は出さない */}
        {(post.schedule || post.place) && (
          <p className="circleBoardCardMeta">
            {post.schedule && (
              <span>
                <CalendarDays aria-hidden="true" />
                {post.schedule}
              </span>
            )}
            {post.place && (
              <span>
                <MapPin aria-hidden="true" />
                {post.place}
              </span>
            )}
          </p>
        )}
        <p className="circleBoardCardOrg">
          <span className="circleBoardCardOrgAvatar" style={{ background: avatar.background }} aria-hidden="true" />
          {post.organizationName}
        </p>
      </div>
      <button
        type="button"
        className={`circleBoardBookmark${bookmarked ? " isActive" : ""}`}
        aria-pressed={bookmarked}
        aria-label={bookmarked ? "ブックマークを解除" : "ブックマークする"}
        onClick={() => onToggleBookmark(post.id)}
      >
        <Bookmark aria-hidden="true" />
      </button>
      <time className="circleBoardCardDate" dateTime={post.postedAt}>
        {formatPostedDate(post.postedAt)} 投稿
      </time>
    </article>
  );
}

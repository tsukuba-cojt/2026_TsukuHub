import { Link } from "react-router-dom";
import { Calendar, ChevronRight, User } from "lucide-react";
import { useUniversity } from "../university/universityContextValue";
import { circleCategoryClass, type CircleListItem } from "./circleDisplay";
import CircleJacket from "./CircleJacket";
import "../../styles/circle/CircleCard.css";

type CircleCardProps = {
  circle: CircleListItem;
};

function CircleCard({ circle }: CircleCardProps) {
  const { path } = useUniversity();
  const [membersPrefix, membersCount, membersSuffix] = circle.members.split(/(\d+)/);

  return (
    <Link to={path(`/circles/${circle.id}`)} className="circleCardLink">
      <article className="circleCard">
        <div className="circleCardBody">
          <div className="circleCardImage">
            <CircleJacket src={circle.image} loading="lazy" />
          </div>
          <div className="circleCardMain">
            <span className={`circleCategoryBadge ${circleCategoryClass[circle.category]}`}>
              {circle.category}
            </span>
            {circle.isDraft && <span className="circleCategoryBadge">下書き</span>}
            <h2>{circle.name}</h2>
            <p className="circleCardDescription">{circle.description}</p>
            <div className="circleCardTags">
              {circle.tags.map((tag) => (
                <span className="circleCardTag" key={tag}>
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="circleCardChips">
          <span>
            <Calendar aria-hidden="true" />
            {circle.frequency}
          </span>
          <span>
            <User aria-hidden="true" />
            {membersPrefix}
            <span className="circleNumber">{membersCount}</span>
            {membersSuffix}
          </span>
        </div>

        <ChevronRight className="circleCardChevron" aria-hidden="true" />
      </article>
    </Link>
  );
}

export default CircleCard;

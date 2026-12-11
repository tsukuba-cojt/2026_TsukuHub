import { Search, SlidersHorizontal, X } from "lucide-react";
import type { CircleFilters } from "../../services/circleService";
import peopleIcon from "../../assets/home/CategoryCard/People.svg";
import "../../styles/class/ClassSearchPanel.css";
import "../../styles/circle/CircleSearchPanel.css";

const categories = [
  ["culture", "文化系"], ["sports", "体育系"], ["academic", "学術系"],
  ["volunteer", "ボランティア系"], ["uncategorized", "未分類"],
];

function CircleSearchPanel({ filters, tags, onChange }: {
  filters: CircleFilters; tags: string[]; onChange: (filters: CircleFilters) => void;
}) {

  return (
    <section className="classSearchPanel circleSearchPanel">
      <div className="classSearchHeading">
        <img src={peopleIcon} alt="" className="classSearchHeadingIcon" />
        <div>
          <h1>サークル検索</h1>
          <p>キーワード・条件から興味のあるサークルを検索</p>
        </div>
      </div>

      <form className="circleSearchForm" onSubmit={(e) => e.preventDefault()}>
        <label className="classField circleFieldText">
          <span>サークル名で検索</span>
          <div className="classInputShell">
            <input placeholder="例：バレー" value={filters.name} onChange={(e) => onChange({ ...filters, name: e.target.value })} />
            <Search aria-hidden="true" />
          </div>
        </label>

        <label className="classField circleFieldSelect">
          <span>カテゴリ</span>
          <select value={filters.category} onChange={(e) => onChange({ ...filters, category: e.target.value as CircleFilters["category"] })}>
            <option value="">すべて</option>
            {categories.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="classField circleFieldSelect">
          <span>活動日</span>
          <input placeholder="例：水曜" value={filters.activity} onChange={(e) => onChange({ ...filters, activity: e.target.value })} />
        </label>

        <button className="classClearButton circleClearButton" type="button" onClick={() => onChange({ name: "", category: "", activity: "", tags: [] })}>
          <SlidersHorizontal aria-hidden="true" />
          フィルターをクリア
        </button>
      </form>

      {tags.length > 0 && <div className="circleTagBar">
        <span className="circleTagBarLabel">特徴タグ</span>
        <div className="circleTagList">
          {tags.map((tag) => {
            const selected = filters.tags.includes(tag);
            return (
              <button
                type="button"
                className={`circleTagChip${selected ? " isSelected" : ""}`}
                key={tag}
                aria-pressed={selected}
                onClick={() => onChange({ ...filters, tags: selected ? filters.tags.filter((item) => item !== tag) : [...filters.tags, tag] })}
              >
                {tag}
                {selected && <X aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="circleTagClear"
          disabled={filters.tags.length === 0}
          onClick={() => onChange({ ...filters, tags: [] })}
        >
          タグをクリア
          <X aria-hidden="true" />
        </button>
      </div>}
    </section>
  );
}

export default CircleSearchPanel;

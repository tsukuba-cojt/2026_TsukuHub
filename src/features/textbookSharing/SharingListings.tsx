import { ArrowLeft, BookOpen, ChevronRight } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GENDER_LABELS } from "../../lib/userProfile";
import SharingContactForm from "./SharingContactForm";
import SharingCourseField from "./SharingCourseField";
import SharingPhotoField, { SharingPhoto } from "./SharingPhotoField";
import SharingSetup from "./SharingSetup";
import { conditions, getSharingSetupStep, listingLabels, type DemoStudent, type Listing, type ListingDraft } from "./sharingDemo";
import { useSharing } from "./sharingContext";

export function StudentAttributes({ student }: { student: DemoStudent }) {
  return <span>{student.major} · {student.year}年{student.gender && student.gender !== "unspecified" && ` · ${GENDER_LABELS[student.gender]}`}</span>;
}

export function ListingStatus({ status }: { status: Listing["status"] }) {
  return <span className={`sharingBadge sharingBadge-${status}`}>{listingLabels[status]}</span>;
}

export function ListingTitle({ title, as: Heading }: { title: string; as: "h2" | "h3" }) {
  return (
    <Heading className="sharingListingTitle">
      <span className="sharingIcon" aria-hidden="true"><BookOpen /></span>
      <span>{title}</span>
    </Heading>
  );
}

export function SharingBrowse() {
  const { root, state, actor } = useSharing();
  const [query, setQuery] = useState("");
  const [year, setYear] = useState("");
  const [gender, setGender] = useState("");
  const years = [...new Set(state.students.map((student) => student.year))].sort((a, b) => a - b);
  const needle = query.trim().normalize("NFKC").toLowerCase();
  const results = state.listings.flatMap((listing) => {
    const student = state.students.find(({ id }) => id === listing.ownerId);
    if (!student || listing.status === "closed" ||
      (year && String(student.year) !== year) || (gender && student.gender !== gender) ||
      !listing.title.normalize("NFKC").toLowerCase().includes(needle)) return [];
    return [{ listing, student }];
  });

  return (
    <section aria-labelledby="sharing-browse-heading">
      <h2 id="sharing-browse-heading">教科書を探す</h2>
      <div className="sharingPanel sharingFilters">
        <label>教科書名<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="例：統計学入門" /></label>
        <label>出品者の学年<select value={year} onChange={(event) => setYear(event.target.value)}>
          <option value="">すべて</option>
          {years.map((value) => <option key={value} value={value}>{value}年</option>)}
        </select></label>
        <label>出品者の性別<select value={gender} onChange={(event) => setGender(event.target.value)}>
          <option value="">すべて</option>
          <option value="female">女性</option>
          <option value="male">男性</option>
          <option value="other">その他</option>
        </select></label>
      </div>
      <p className="sharingMuted" role="status">{results.length}件の出品</p>
      {results.length === 0 ? (
        <div className="sharingPanel sharingEmpty">
          <p>条件に合う教科書はありません。</p>
          <button className="sharingButton" type="button" onClick={() => { setQuery(""); setYear(""); setGender(""); }}>絞り込みを解除</button>
        </div>
      ) : (
        <ul className="sharingGrid">
          {results.map(({ listing, student }) => (
            <li key={listing.id}>
              <Link className="sharingBook" to={`${root}/${listing.id}`}>
                <div className="sharingBookTop">
                  <ListingTitle as="h3" title={listing.title} />
                  <ListingStatus status={listing.status} />
                </div>
                {listing.photo && <SharingPhoto file={listing.photo} alt="" className="sharingPhoto sharingBookPhoto" />}
                {(listing.courseLink?.title || listing.course) && <p>{listing.courseLink?.title || listing.course}</p>}
                <p>状態：{listing.condition}</p>
                <div className="sharingBookBottom">
                  <div><strong>{student.id === actor.id ? "自分の出品" : student.name}</strong><StudentAttributes student={student} /></div>
                  <ChevronRight aria-hidden="true" />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SharingNew() {
  const { root, actor, dispatch } = useSharing();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<ListingDraft>({ title: "", course: "", condition: conditions[0], note: "" });
  const setupStep = getSharingSetupStep(actor);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title || setupStep) return;
    const id = crypto.randomUUID();
    dispatch({ type: "listing/create", id, ownerId: actor.id, draft: { ...draft, title, course: draft.course.trim(), note: draft.note.trim() } });
    navigate(`${root}/${id}`);
  }

  return (
    <section className="sharingPanel sharingNarrow">
      <Link className="sharingBack" to={root}><ArrowLeft aria-hidden="true" />一覧へ戻る</Link>
      <h2>教科書を出品する</h2>
      {setupStep ? <SharingSetup step={setupStep} /> : (
        <>
          <form className="sharingForm" onSubmit={submit}>
            <label>教科書名<input required maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
            <SharingCourseField
              name={draft.course}
              course={draft.courseLink}
              onNameChange={(course) => setDraft((current) => ({ ...current, course }))}
              onCourseChange={(courseLink) => setDraft((current) => ({ ...current, courseLink }))}
            />
            <label>状態<select value={draft.condition} onChange={(event) => setDraft({ ...draft, condition: event.target.value as ListingDraft["condition"] })}>
              {conditions.map((condition) => <option key={condition}>{condition}</option>)}
            </select></label>
            <label>メモ（任意）<textarea rows={4} maxLength={500} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /></label>
            <SharingPhotoField photo={draft.photo ?? null} onChange={(photo) => setDraft((current) => ({ ...current, photo }))} />
            <button className="sharingButton sharingPrimary" disabled={!draft.title.trim()}>出品する</button>
          </form>
          <details className="sharingContactSettings">
            <summary>連絡先を変更する</summary>
            <SharingContactForm editing />
          </details>
        </>
      )}
    </section>
  );
}

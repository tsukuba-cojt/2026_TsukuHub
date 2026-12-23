import { ArrowLeft, Copy, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useUniversity } from "../../components/university/universityContextValue";
import { ListingStatus, ListingTitle, StudentAttributes } from "./SharingListings";
import { SharingPhoto } from "./SharingPhotoField";
import SharingSetup from "./SharingSetup";
import { useSharing } from "./sharingContext";
import { getSharingSetupStep, hasContact, requestLabels, type DemoStudent } from "./sharingDemo";

function ContactDetails({ student }: { student: DemoStudent }) {
  const [message, setMessage] = useState("");
  const contacts = [
    { label: "LINE", value: student.contacts.line },
    { label: "Instagram", value: student.contacts.instagram },
  ].filter(({ value }) => value);

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(`${label} IDをコピーしました。`);
    } catch {
      setMessage("コピーできませんでした。表示されているIDを選択してコピーしてください。");
    }
  }

  return (
    <section className="sharingPanel sharingContactResult" aria-labelledby="sharing-contact-heading">
      <h3 id="sharing-contact-heading">成立しました</h3>
      <p>{student.name}さんの連絡先</p>
      {contacts.length ? (
        <dl>
          {contacts.map(({ label, value }) => (
            <div key={label} className="sharingContactRow">
              <div><dt>{label}</dt><dd>{value}</dd></div>
              <button className="sharingButton" type="button" aria-label={`${label} IDをコピー`} onClick={() => void copy(label, value)}><Copy aria-hidden="true" />コピー</button>
            </div>
          ))}
        </dl>
      ) : <p>相手の連絡先が未設定です。</p>}
      <p className="sharingFeedback" role="status">{message}</p>
    </section>
  );
}

export default function SharingDetail() {
  const { listingId } = useParams();
  const { root, actor, state, dispatch } = useSharing();
  const { path } = useUniversity();
  const [notice, setNotice] = useState("");
  const listing = state.listings.find(({ id }) => id === listingId);
  const owner = state.students.find(({ id }) => id === listing?.ownerId);
  const back = <Link className="sharingBack" to={root}><ArrowLeft aria-hidden="true" />一覧へ戻る</Link>;
  if (!listing || !owner) return <section className="sharingPanel">{back}<h2>出品が見つかりません</h2></section>;

  const isOwner = owner.id === actor.id;
  const requests = state.requests.filter((request) => request.listingId === listing.id);
  const ownRequest = requests.find((request) => request.applicantId === actor.id);
  const accepted = requests.find((request) => request.status === "accepted");
  const partner = isOwner
    ? state.students.find(({ id }) => id === accepted?.applicantId)
    : ownRequest?.status === "accepted" ? owner : undefined;
  const pendingCount = requests.filter((request) => request.status === "pending").length;
  const canApply = !isOwner && listing.status === "open" && (!ownRequest || ownRequest.status === "cancelled");
  const setupStep = getSharingSetupStep(actor);

  return (
    <div className="sharingNarrow sharingStack">
      <section className="sharingPanel">
        {back}
        <div className="sharingDetailHeading">
          <ListingTitle as="h2" title={listing.title} />
          <ListingStatus status={listing.status} />
        </div>
        {listing.photo && <SharingPhoto file={listing.photo} alt={`${listing.title}の写真`} className="sharingPhoto sharingDetailPhoto" />}
        <dl className="sharingFacts">
          {listing.courseLink ? (
            <div>
              <dt>関連する授業</dt>
              <dd>
                <Link className="sharingCourseLink" to={path(`/class/${encodeURIComponent(listing.courseLink.code)}?year=${listing.courseLink.year}`)}
                  target="_blank" rel="noopener" aria-label={`${listing.courseLink.title}（新しいタブで開く）`}>
                  {listing.courseLink.title}<ExternalLink aria-hidden="true" />
                </Link>
                <br /><small>{listing.courseLink.code} · {listing.courseLink.year}年度</small>
              </dd>
            </div>
          ) : listing.course && <div><dt>関連する授業</dt><dd>{listing.course}</dd></div>}
          <div><dt>状態</dt><dd>{listing.condition}</dd></div>
          <div><dt>出品者</dt><dd>{owner.name}{isOwner && "（自分）"}<br /><StudentAttributes student={owner} /></dd></div>
          <div><dt>申請中</dt><dd>{pendingCount}人</dd></div>
        </dl>
        {listing.note && <p className="sharingNote">{listing.note}</p>}
        {ownRequest && ownRequest.status !== "accepted" && <p>あなたの申請：{requestLabels[ownRequest.status]}</p>}
        {canApply && (setupStep ? <SharingSetup step={setupStep} /> : (
          <div className="sharingStack">
            <p className="sharingMuted">成立すると、登録した連絡先が相手に表示されます。</p>
            <button className="sharingButton sharingPrimary" type="button" onClick={() => {
              dispatch({ type: "request/apply", listingId: listing.id, actorId: actor.id });
              setNotice("申請を送りました。");
            }}>もらいたい</button>
          </div>
        ))}
        {ownRequest?.status === "pending" && (
          <button className="sharingButton" type="button" onClick={() => {
            dispatch({ type: "request/cancel", listingId: listing.id, actorId: actor.id });
            setNotice("申請を取り消しました。");
          }}>申請を取り消す</button>
        )}
        <p className="sharingFeedback" role="status">{notice}</p>
      </section>

      {partner && <ContactDetails student={partner} />}

      {isOwner && (
        <section className="sharingPanel" aria-labelledby="sharing-inbox-heading">
          <h3 id="sharing-inbox-heading">届いた申請</h3>
          {pendingCount > 0 && (
            <div className="sharingStack">
              <p className="sharingMuted">1件を承認すると、連絡先が相互に表示され、ほかの申請はキャンセルされます。</p>
              {setupStep && <SharingSetup step={setupStep} />}
            </div>
          )}
          {requests.length === 0 ? <p>まだ申請はありません。</p> : (
            <ul className="sharingRows">
              {requests.map(({ applicantId, status }) => {
                const student = state.students.find(({ id }) => id === applicantId);
                if (!student) return null;
                return (
                  <li key={applicantId}>
                    <div><strong>{student.name}</strong><br /><StudentAttributes student={student} /></div>
                    {status === "pending" ? (
                      <div className="sharingActions">
                        <button className="sharingButton" type="button" aria-label={`${student.name}さんの申請を見送る`} onClick={() => dispatch({ type: "request/reject", listingId: listing.id, actorId: actor.id, applicantId })}>見送る</button>
                        <button className="sharingButton sharingPrimary" type="button" aria-label={`${student.name}さんの申請を承認`} disabled={setupStep !== null || !hasContact(student.contacts)} onClick={() => dispatch({ type: "request/accept", listingId: listing.id, actorId: actor.id, applicantId })}>承認する</button>
                        {!hasContact(student.contacts) && <small>申請者の連絡先が未設定です</small>}
                      </div>
                    ) : <span>{requestLabels[status]}</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {listing.status === "open" && (
            <button className="sharingButton" type="button" onClick={() => {
              if (!window.confirm("募集を終了しますか？ 申請中のものはキャンセルされます。")) return;
              dispatch({ type: "listing/close", listingId: listing.id, actorId: actor.id });
              setNotice("募集を終了しました。");
            }}>募集を終了する</button>
          )}
        </section>
      )}
    </div>
  );
}

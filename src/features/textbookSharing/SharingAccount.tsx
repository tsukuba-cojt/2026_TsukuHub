import { Link } from "react-router-dom";
import { ListingStatus } from "./SharingListings";
import { useSharing } from "./sharingContext";
import { requestLabels } from "./sharingDemo";

export function SharingActivity() {
  const { root, actor, state } = useSharing();
  const owned = state.listings.filter((listing) => listing.ownerId === actor.id);
  const sent = state.requests.filter((request) => request.applicantId === actor.id);

  return (
    <div className="sharingStack">
      <section className="sharingPanel">
        <h2>自分の出品</h2>
        {owned.length === 0 ? <p>まだ出品はありません。</p> : (
          <ul className="sharingRows">
            {owned.map((listing) => {
              const pending = state.requests.filter((request) => request.listingId === listing.id && request.status === "pending").length;
              return (
                <li key={listing.id}>
                  <div><Link to={`${root}/${listing.id}`}>{listing.title}</Link><p>申請中 {pending}件</p></div>
                  <ListingStatus status={listing.status} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="sharingPanel">
        <h2>送った申請</h2>
        {sent.length === 0 ? <p>まだ申請はありません。</p> : (
          <ul className="sharingRows">
            {sent.map((request) => {
              const listing = state.listings.find(({ id }) => id === request.listingId);
              return listing && (
                <li key={listing.id}>
                  <Link to={`${root}/${listing.id}`}>{listing.title}</Link>
                  <span>{requestLabels[request.status]}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}


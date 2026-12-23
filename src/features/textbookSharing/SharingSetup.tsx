import { useId, useState, type FormEvent } from "react";
import SharingContactForm from "./SharingContactForm";
import SharingGenderForm from "./SharingGenderForm";
import { useSharing } from "./sharingContext";
import type { getSharingSetupStep } from "./sharingDemo";

export default function SharingSetup({ step }: { step: NonNullable<ReturnType<typeof getSharingSetupStep>> }) {
  if (step === "gender") return <SharingGenderForm />;
  if (step === "contact") return <SharingContactForm />;
  return <SharingAgreementForm />;
}

function SharingAgreementForm() {
  const { actor, dispatch } = useSharing();
  const headingId = useId();
  const termsId = useId();
  const [checked, setChecked] = useState(false);

  function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checked) dispatch({ type: "agreement/accept", actorId: actor.id });
  }

  return (
    <form className="sharingForm sharingSetupForm" onSubmit={accept} aria-labelledby={headingId}>
      <h3 id={headingId}>教科書ゆずり合いの同意事項</h3>
      <ul id={termsId} className="sharingAgreementTerms">
        <li>価格の相談や交渉が必要な場合は、申請が承認された後にLINEで当事者同士が行ってください。</li>
        <li>対面で会うかどうかや受け渡しの方法は、当事者同士で決めてください。対面でのやり取りや受け渡しに伴うトラブルについて、法令上運営に責任がある場合を除き、TsukuHub運営は責任を負いません。</li>
      </ul>
      <label className="sharingAgreementCheck">
        <input type="checkbox" required checked={checked} onChange={(event) => setChecked(event.target.checked)} aria-describedby={termsId} />
        上記の内容を確認し、同意します
      </label>
      <button className="sharingButton sharingPrimary" disabled={!checked}>同意して続ける</button>
    </form>
  );
}

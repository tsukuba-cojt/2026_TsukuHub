import { useState, type FormEvent } from "react";
import { GENDER_KEYS, GENDER_LABELS, type Gender } from "../../lib/userProfile";
import { useSharing } from "./sharingContext";

export default function SharingGenderForm() {
  const { actor, dispatch } = useSharing();
  const [gender, setGender] = useState<Gender | "">("");

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (gender) dispatch({ type: "gender/save", actorId: actor.id, gender });
  }

  return (
    <form className="sharingForm sharingSetupForm" onSubmit={save} aria-labelledby="sharing-gender-heading">
      <h3 id="sharing-gender-heading">性別を登録してください</h3>
      <p id="sharing-gender-note">
        選択した性別は、譲り合いの出品情報と、出品者が確認する申請情報に表示されます。「回答しない」を選ぶと表示されません。
      </p>
      <div className="sharingGenderField">
        <label htmlFor="sharing-gender">性別</label>
        <select id="sharing-gender" required value={gender} aria-describedby="sharing-gender-note" onChange={(event) => {
          setGender(GENDER_KEYS.find((key) => key === event.target.value) ?? "");
        }}>
          <option value="" disabled>選択してください</option>
          {GENDER_KEYS.map((key) => <option value={key} key={key}>{GENDER_LABELS[key]}</option>)}
        </select>
      </div>
      <button className="sharingButton sharingPrimary" disabled={!gender}>登録して続ける</button>
    </form>
  );
}

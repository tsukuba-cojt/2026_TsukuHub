import { useId, useState, type FormEvent } from "react";
import { useSharing } from "./sharingContext";
import { hasContact } from "./sharingDemo";

export default function SharingContactForm({ editing = false }: { editing?: boolean }) {
  const { actor, dispatch } = useSharing();
  const headingId = useId();
  const [line, setLine] = useState(actor.contacts.line);
  const [instagram, setInstagram] = useState(actor.contacts.instagram);
  const [saved, setSaved] = useState(false);
  const contacts = { line: line.trim(), instagram: instagram.trim() };
  const canSave = hasContact(contacts) &&
    (contacts.line !== actor.contacts.line || contacts.instagram !== actor.contacts.instagram);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    dispatch({ type: "contacts/save", actorId: actor.id, contacts });
    if (editing) setSaved(true);
  }

  return (
    <form className="sharingForm sharingSetupForm" onSubmit={save} aria-labelledby={headingId}>
      <h3 id={headingId}>{editing ? "連絡先の変更" : "連絡先を登録してください"}</h3>
      <p>LINEかInstagramのIDを1つ以上入力してください。成立した相手に表示されます。</p>
      <p className="sharingMuted">プレビューでは架空のIDを入力してください。</p>
      <label>LINE ID<input value={line} maxLength={80} autoComplete="off" onChange={(event) => { setLine(event.target.value); setSaved(false); }} /></label>
      <label>Instagram ID<input value={instagram} maxLength={80} autoComplete="off" onChange={(event) => { setInstagram(event.target.value); setSaved(false); }} /></label>
      <button className="sharingButton sharingPrimary" disabled={!canSave}>{editing ? "変更を保存する" : "登録して続ける"}</button>
      {editing && <p className="sharingFeedback" role="status">{saved && "連絡先を保存しました。"}</p>}
    </form>
  );
}

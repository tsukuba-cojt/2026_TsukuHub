import { useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";
import "../../styles/utility/StaffPortal.css";

type Props = {
  accountEmail: (accountName: string) => string;
  disabled?: boolean;
  onAttempt?: () => void;
};

export default function StaffLoginForm({ accountEmail, disabled, onAttempt }: Props) {
  const [accountName, setAccountName] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || submitting) return;
    setSubmitting(true);
    setError("");
    onAttempt?.();
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: accountEmail(accountName), password });
      if (error) throw error;
      setPassword("");
    } catch {
      setError("アカウント名またはパスワードが正しくありません。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={(event) => void login(event)}>
      <h2>スタッフログイン</h2>
      {error && <p className="staffError" role="alert">{error}</p>}
      <fieldset disabled={disabled || submitting}>
        <label>アカウント名
          <input required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={accountName} onChange={(event) => setAccountName(event.target.value)} />
        </label>
        <label>パスワード
          <input type="password" required autoComplete="current-password"
            value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <button className="staffPrimary" type="submit">{submitting ? "ログイン中…" : "ログイン"}</button>
      </fieldset>
    </form>
  );
}

export type ReviewModerationIssue = {
  kind: "contact" | "link" | "abuse";
  message: string;
};

const prohibitedExpressions = [
  /(?:死ね|しね|消えろ|くたばれ|ぶっ殺す|殺してやる|殺すぞ)/u,
  /(?:お前|あなた)(?:は)?(?:馬鹿|ばか|バカ|クズ|くそ)/u,
  /\b(?:kill yourself|go die|fuck you)\b/iu,
];

/** Basic client-side safeguards for the class-review text field. */
export function getReviewModerationIssue(comment: string): ReviewModerationIssue | null {
  const normalized = comment.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/gu, "");

  if (/\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/iu.test(normalized)) {
    return { kind: "contact", message: "メールアドレスは口コミに書けません。個人情報を削除してください。" };
  }

  if (/(?:https?:\/\/|www\.)/iu.test(normalized)) {
    return { kind: "link", message: "口コミには外部サイトのURLを掲載できません。URLを削除してください。" };
  }

  if (/(?:\+81[\s().-]*|0)(?:\d[\s().-]*){9,10}(?![\s().-]*\d)/u.test(normalized)) {
    return { kind: "contact", message: "電話番号は口コミに書けません。個人情報を削除してください。" };
  }

  if (prohibitedExpressions.some((expression) => expression.test(normalized))) {
    return { kind: "abuse", message: "脅迫や個人への攻撃にあたる表現は投稿できません。授業内容への感想に書き直してください。" };
  }

  return null;
}

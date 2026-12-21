const courseCodePattern = /(?<![0-9A-Z])[0-9A-Z]{7}(?![0-9A-Z])/g;
// プログラミング入門A・Bの「と同一年度に履修」は別科目間の履修時期の指定。
const sameCoursePhrasePattern = /([^。\n]{0,160})と同一(?!年度)/g;

export const extractSameCourseCodes = (courseCode, remarks, ids) => {
  const matches = new Set();
  for (const phrase of remarks.matchAll(sameCoursePhrasePattern)) {
    for (const rawCode of phrase[1].match(courseCodePattern) ?? []) {
      const code = rawCode.trim().toUpperCase();
      if (code !== courseCode && ids.has(code)) matches.add(code);
    }
  }
  return matches;
};

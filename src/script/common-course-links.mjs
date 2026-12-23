// 履修要覧 III、各学類別表第1、年度別KdB。根拠は audits/common-course-supplementary-evidence.md。
const english = new Map([
  ["31H", "EnglishReadingSkillsI"], ["31J", "EnglishPresentationSkillsI"],
  ["31K", "EnglishReadingSkillsII"], ["31L", "EnglishPresentationSkillsII"],
]);
const englishInformation = ["6190101", "6490102", "6590102"];
const informationTitles = ["情報リテラシー(講義)", "情報リテラシー(演習)", "データサイエンス"];

function informationMember({ id, title, units }) {
  const international = englishInformation.indexOf(id);
  const index = international >= 0 ? international
    : [/^61[0-2]/, /^64[0-2]/, /^65[0-3]/].findIndex(pattern => pattern.test(id));
  if (index < 0 || units !== [1, 1, 2][index]) return;
  if (international < 0 && title !== informationTitles[index]) return;
  return index;
}

// 第2外国語は基礎AI・BI・AII、4単位枠だけ文化A。英語のmemberは0〜3。
function introductory({ id, title, units }, minimum) {
  if (!/^3[2-7]/.test(id) || units !== 1) return;
  const basic = /^基礎(.+語)(AI|BI|AII)$/.exec(title);
  if (basic) return { language: basic[1], member: 4 + ["AI", "BI", "AII"].indexOf(basic[2]) };
  const applied = /^(.+語)圏の言語と文化A$/.exec(title);
  if (minimum === 8 && applied) return { language: applied[1], member: 7 };
}

// 旧・新番号は入学年ではなく開講年で区別。専門日本語1単位は独立の必修欄。
function japanExpert(id, offering) {
  if (offering === 2023) return /^3920[1-7][12]2$/.test(id);
  return /^3920[1-7]32$|^3920[24-7]42$|^3910[3-6]22$/.test(id);
}

export function commonCourseLinks(reg, offering, grouped, electives) {
  const interdisciplinary = reg.major === "生命環境学際主専攻";
  const englishProgram = interdisciplinary || reg.major === "国際医療科学主専攻";
  const japaneseArt = reg.major === "日本芸術主専攻";
  const slots = new Map(grouped.map(entry => [entry.name, entry]));
  const language = slots.get("必修英語") ?? slots.get("英語") ?? slots.get("外国語");
  const required = (entry, extra = {}) => ({ slot: entry.i, label: entry.name, choices: [], ...extra });
  return c => {
    const { id, title, units, remarks } = c;
    // 2026年度の講義・演習は備考から校名が消えた。担当欄とSPEC-08の指定番号も参照。
    if (/マレーシア|Malaysia/i.test(remarks) ||
        (offering >= 2024 && offering <= 2026 && ["6128011", "6428012", "6528012"].includes(id))) return "excluded";
    if (id === "5301011") return "excluded";
    if (id === "5108091" && !["medicine", "nursing"].includes(reg.audit)) return "excluded";
    if (id.startsWith("6")) {
      if (englishInformation.includes(id) && !englishProgram) return "excluded";
      const member = informationMember(c);
      if (member !== undefined && slots.has("情報")) return required(slots.get("情報"), { member });
    }
    if (id.startsWith("5") && slots.has("国語") && units === 1) {
      const slot = slots.get("国語");
      if (id.startsWith("510") && title === "国語I") return required(slot, { member: 0 });
      if (slot.units === 2 && id.startsWith("520") && title === "国語II") return required(slot, { member: 1 });
    }
    if (id.startsWith("2") && slots.has("体育")) {
      const slot = slots.get("体育");
      // 基礎・応用の既存の超過配分は呼出元で処理する。
      if (slot.units === 3 && id.startsWith("23") && title.startsWith("発展体育")) return required(slot);
    }
    if (interdisciplinary && id.startsWith("4")) return required(slots.get("芸術"), { choices: electives(c, "*芸術") });
    if (!id.startsWith("3")) return;
    if (interdisciplinary && id.startsWith("3910")) return "ambiguous";
    if (interdisciplinary && /^3990\d{2}2$/.test(id) && units === 2) {
      return required(slots.get("日本語") ?? language);
    }
    if (japaneseArt) {
      if (id === "3920832") return required(slots.get("日本芸術専門日本語"));
      if (/^39208[124]2$|^39(?:01|02|11)/.test(id)) return "excluded";
      if (japanExpert(id, offering)) {
        const advanced = id.startsWith("391") || id[5] === (offering === 2023 ? "2" : "4");
        return required(slots.get("日本語"), {
          plan: (offering === 2023 ? "旧" : "新") + (advanced ? "上級" : "中上級"),
          member: Number(id[4]) + (id.startsWith("391") ? 10 : 0),
          choices: electives(c, "*日本語"),
        });
      }
    }
    if (!language || interdisciplinary) return;
    const humanIntroductory = language.units === 7 && ["education", "psychology", "disability"].includes(reg.audit) &&
      /^3[2-7]/.test(id);
    if (humanIntroductory) {
      // SOC-05。必修構成以外の対象初修外国語は、必修と同じ言語でも選択へ。
      // 2023の一部は英語備考と日本語備考で受講対象が一致しない。
      if (/For (?:G30|English Programs?) students/i.test(remarks)) return "ambiguous";
      const choices = electives(c, "*外国語");
      const match = introductory(c, language.units);
      if (match) return required(language, { ...match, choices, languageCount: 1 });
      if (choices.length) return { choices };
      return "ambiguous";
    }
    const code = id.slice(0, 3);
    if (english.get(code) === title && units === 1) {
      return required(language, { member: [...english.keys()].indexOf(code),
        ...(reg.audit === "humanities" ? { language: "英語", languageCount: 2, choices: electives(c, "*外国語") } : {}) });
    }
    if (language.units < 7) return;
    const match = introductory(c, language.units);
    if (match) {
      const choices = electives(c, "*外国語");
      if (!choices.length) return "ambiguous";
      return required(language, { ...match, choices, languageCount: reg.audit === "humanities" ? 2 : 1 });
    }
  };
}

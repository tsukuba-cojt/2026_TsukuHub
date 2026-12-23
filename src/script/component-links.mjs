// 年度別 KdB と入学年度の別表第1で確認した構成。科目名は生成時の照合だけに使う。
export function componentLinks(reg, year, def, classify) {
  const labels = def.compulsory.map(x => x.split("//")[0].split("::")[0]);
  const { audit, major } = reg;
  const evidence = reg.year + ".pdf p." + reg.page + " / KdB " + year;
  const required = (label, extra = {}) => {
    const slot = labels.indexOf(label);
    if (slot >= 0) return { slot, label, choices: [], evidence, ...extra };
    return "ambiguous";
  };
  const domestic = major !== "生命環境学際主専攻" && major !== "国際医療科学主専攻" &&
    major !== "日本芸術主専攻" && audit !== "physical-education";
  return c => {
    const { id, title, units, semester, remarks } = c;
    const link = classify(c);
    if (link === "excluded") return link;
    const term = semester?.startsWith("春") ? 0 : semester?.startsWith("秋") ? 1 : undefined;
    if (units === 1) {
      if (audit === "bioresources" && major !== "生命環境学際主専攻" && term !== undefined) {
        if (/^EC13[1-5][12]2$/.test(id) && title === "専門語学(英語)I")
          return required("生物資源専門語学I", { member: term, notice: "指定クラスを確認してください。" });
        if (/^EC14[1-4][12]2$/.test(id) && title === "専門語学(英語)II") {
          const track = def.studentCourseOptions?.find(t => t.codes.includes("EC3" + id[4]));
          if (track && remarks.includes(track.label)) return required("生物資源専門語学II",
            { member: term, designatedTrack: track.key, notice: track.label + "対象です。" });
        }
      }
      if (audit === "biology" && /^EB12[1-4]22$/.test(id) && title === "専門語学(英語)AII")
        return required(title, { member: 0, notice: "生物学類の指定クラスを確認してください。" });
      if (audit === "physical-education" && /^W86[23]/.test(id) && title === "体育・スポーツ専門英語基礎演習")
        return required("体育専門英語基礎演習", { member: 0 });
      if (audit === "esys" && remarks.includes("必修")) {
        if (/^FG181[01]2$/.test(id) && title === "専門英語A") return required("工学専門英語A", { member: 0 });
        if (/^FG[2-5]02[23]2$/.test(id) && /^専門英語(B|演習)$/.test(title)) {
          if (reg.year === "2023") return required("工学" + title, { member: 0,
            notice: "所属主専攻に対応する登録番号を確認してください。" });
          const ies = major.startsWith("知的");
          if (!id.startsWith(ies ? "FG20" : "FG40")) return "excluded";
          return required((ies ? "知的" : "エネメカ") + title);
        }
      }
      if (audit === "applied-science" && /^FF[2-5]00[567]1$/.test(id) && /^専門英語[123]$/.test(title)) {
        const digit = ["応用物理主専攻", "電子・量子工学主専攻", "物性工学主専攻", "物質・分子工学主専攻"].indexOf(major);
        if (digit >= 0 && id[2] !== String(2 + digit) && remarks.includes("主専攻必修")) return "excluded";
      }
      if (audit === "nursing" && id === "HC20142" && /2021年度以前入学/.test(remarks)) return "excluded";
      if (audit === "klis" && /^GE50[78][123]2$/.test(id) && remarks.includes("主専攻生対象") &&
          !remarks.includes(major)) return "excluded";
    }
    if (units === 1 && /^(1109502|1111302)$/.test(id) && title === "ファーストイヤーセミナー" &&
        remarks.includes("秋学期入学者対象") && labels.includes(title))
      return required(title, { condition: "autumn", admissionOnly: true, designatedSeminar: true,
        notice: "秋入学初年度の所属先で指定されたセミナー番号を確認してください。" });
    if (units === 1 && id === "1228551" && /Medical Science English Program/i.test(remarks))
      return major === "国際医療科学主専攻" ? required("学問への誘い") : "excluded";
    if (units === 1 && /^12282[12]1$/.test(id) && title === "学問への誘い" && remarks.includes("編入"))
      return audit === (id === "1228211" ? "medicine" : "nursing")
        ? required(title, { condition: "transfer", notice: "対象の編入学年を確認してください。" }) : "excluded";
    if (domestic && units === 1 && /^(1130(0[1-9]|1[0-9]|20)2|1228(3|4)[0-9]1)$/.test(id) &&
        ["ファーストイヤーセミナー", "学問への誘い"].includes(title) && /総学|総合学域/.test(remarks))
      return required(title, { condition: "transition", notice: "総合学域群からの移行と対象クラスを確認してください。" });
    if (/^(2161403|22613[4-9]3)$/.test(id)) {
      if (!labels.includes("体育") || units !== 0.5 || term === undefined) return "ambiguous";
      return required("体育", { member: (id.startsWith("21") ? 0 : 2) + term, condition: "englishPe",
        notice: "英語開講体育は履修許可者のみ対象です。" });
    }
    if (id === "2505373" && !labels.includes("体育")) return "ambiguous";
    if (id === "2505373" && units === 0.5 && /秋.*入学/.test(remarks) && labels.includes("体育"))
      return required("体育", { member: 0, condition: "autumn", admissionOnly: true,
        notice: "秋入学初年度の必修集中実技です。秋の通年実技と合わせて履修します。" });
    if (audit === "bioresources" && major === "生命環境学際主専攻" && Number(reg.year) >= 2025 &&
        typeof link === "object" && link.label === "日本語") link.nativeAlternative = true;
    if (audit === "bioresources" && major === "生命環境学際主専攻" && Number(reg.year) >= 2025 &&
        /^3[1-7]/.test(id) && units === 1 && /^(English(Reading|Presentation)SkillsI{1,2}|基礎.+語(AI|BI|AII)|.+語圏の言語と文化A)$/.test(title)) {
      const member = id.startsWith("31") ? "HJKL".indexOf(id[2]) :
        [/AI$/, /BI$/, /AII$/, /文化A$/].findIndex(pattern => pattern.test(title));
      if (member < 0) return link;
      const alt = required("日本語", { member, substituteLanguage: id.slice(0, 2),
        notice: "日本語母語話者の第1外国語を確認してください。" });
      if (typeof alt !== "string") return { ...alt, choices: typeof link === "string" ? [] : link.choices };
    }
    if (typeof link === "string") {
      if (link === "ambiguous" && ((/^AC53/.test(id) && audit !== "comparative-culture" && remarks.includes("比較文化学類生に限る")) ||
          (/^FG/.test(id) && audit !== "esys" && remarks.includes("工学システム学類生に限る")))) return "excluded";
      return link;
    }
    if (link.plan && year >= 2024 && /履修できない/.test(remarks)) {
      const previous = remarks.match(/3920[1-7][12]2/)?.[0];
      if (previous) link.previous = previous;
    }
    if (link.slot !== undefined && link.choices.length) link.overflowOnly = true;
    if (link.label === "体育") {
      if (units === 0.5 && term !== undefined) link.member = (Number(id[1]) - 1) * 2 + term;
      if (id.startsWith("23")) {
        if (units === 1) link.activity = "full";
        else if (units === 0.5 && semester && !/^(春|秋)AB$/.test(semester) && /集中実技/.test(remarks)) link.activity = "intensive";
        else if (link.member !== undefined) link.activity = "annual";
        else return "ambiguous";
      }
    }
    if (id === "5108091") link.condition = "transition";

    if (audit === "biology" && Number(reg.year) >= 2024 && link.choices.some(x => x.index === 3))
      link.creditLanguage = id.slice(0, 2);
    if (audit === "comparative-culture") {
      if (link.label === "比較文化第一専門外国語" && /^専門英語I-[AB]$/.test(title))
        link.member = title.endsWith("A") ? 0 : 1;
      if (/^AC67/.test(id) && units === 1 && link.choices.some(x => x.index === 0)) {
        if (term === undefined) return "ambiguous";
        link.member = term;
      }
      if (/^AC53/.test(id)) link.notice = "専門英語Ⅰ-A・Ⅰ-Bの既修・履修条件を確認してください。";
    }
    if (audit === "coins" && major === "ソフトウェアサイエンス主専攻" && /^GB199[45]8$/.test(id))
      link.notice = "卒業研究開始時点の実験A・B等の履修条件を、開始時の成績と履修細則で確認してください。";
    return { ...link, evidence };
  };
}

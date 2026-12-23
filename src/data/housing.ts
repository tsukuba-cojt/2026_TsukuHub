type GuideLink = { label: string; url: string };
export type AreaFocus = "campus" | "transit";
type HousingArea = {
  name: string;
  focus: AreaFocus[];
  description: string;
  check: string;
  guide?: GuideLink;
};

const campusMap: GuideLink = { label: "筑波キャンパスマップ", url: "https://www.tsukuba.ac.jp/access/tsukuba-campus/" };
const dormGuide: GuideLink = { label: "学生宿舎・アパート情報", url: "https://www.tsukuba.ac.jp/campuslife/support-healthlife/" };
const newStudentDormGuide: GuideLink = { label: "新入生の学生宿舎入居案内", url: "https://www.tsukuba.ac.jp/campuslife/support-healthlife/newcommer/index.html" };
const campusAccess: GuideLink = { label: "筑波キャンパスの交通アクセス", url: "https://www.tsukuba.ac.jp/access/tsukuba-access/index.html" };
const movingGuide: GuideLink = { label: "つくば市の引っ越し手続き", url: "https://www.city.tsukuba.lg.jp/konnatokiha/hikkoshi/index.html" };
const rentalGuide: GuideLink = { label: "民間賃貸住宅の案内", url: "https://www.mlit.go.jp/jutakukentiku/house/jutakukentiku_house_tk3_000016.html" };

export const tsukubaAreas: HousingArea[] = [
  {
    name: "天久保・平砂／追越周辺",
    focus: ["campus"],
    description: "平砂・追越の学生宿舎があるエリアです。第一〜第三エリアや医学エリアに通うなら、物件からよく使う入口までの道を見比べてみましょう。",
    check: "講義棟への道、自転車置き場、雨の日に使えるバス停",
    guide: campusMap,
  },
  {
    name: "天王台・一の矢周辺",
    focus: ["campus"],
    description: "筑波キャンパスの北側で、一の矢学生宿舎があります。北地区や中地区に通う場合は、普段使う建物を起点に探しやすいエリアです。",
    check: "買い物先までの道、遅い時間の帰宅経路、バス停までの距離",
    guide: campusMap,
  },
  {
    name: "春日エリア周辺",
    focus: ["campus", "transit"],
    description: "筑波キャンパス春日エリアとつくば駅を徒歩で行き来できます。春日で授業が多い人はもちろん、駅もよく使う人の候補になります。",
    check: "春日以外の講義棟へ通う日がある場合の移動手段",
    guide: { label: "春日エリアへのアクセス", url: "https://inf.tsukuba.ac.jp/access/" },
  },
  {
    name: "吾妻・つくば駅周辺",
    focus: ["transit"],
    description: "TXつくば駅に隣接するつくばセンターから、筑波キャンパス方面のバスが出ています。電車とバスをよく使う人が比較しやすいエリアです。",
    check: "朝の乗車時間帯、帰宅時のバス、駅と物件の間の道",
    guide: campusAccess,
  },
];

export const generalAreas: HousingArea[] = [
  {
    name: "キャンパス周辺",
    focus: ["campus"],
    description: "徒歩や自転車で通いたいなら、普段使う講義棟を起点に探すと通学経路を比べやすくなります。",
    check: "使う門から教室までの距離、駐輪場、買い物先までの道",
  },
  {
    name: "駅・バス停の周辺",
    focus: ["transit"],
    description: "電車やバスを使うなら、朝の授業に間に合う便と、遅い時間に帰るときの便を両方確認しましょう。",
    check: "乗り換えと待ち時間、雨の日の経路、交通費",
  },
];

type TimelineStep = { when: string; title: string; body: string; tsukubaBody?: string };
export type HousingTrack = "rental" | "dorm";
export const housingTimeline: Record<HousingTrack, TimelineStep[]> = {
  rental: [
    { when: "探し始め", title: "通学先と予算を決める", body: "通うキャンパスを確認し、毎月の家賃・管理費と、引っ越しや家具にかけられる金額を分けて考えましょう。" },
    { when: "候補が見つかったら", title: "内見して条件を比べる", body: "駅や教室までの経路に加え、騒音や日当たり、収納、通信環境を確認します。オンライン内見の場合は、周辺の様子も確認しましょう。" },
    { when: "申込みから契約まで", title: "費用と契約条件を確認する", body: "初期費用の明細、入居できる日、更新・退去時の条件を確認します。合格発表前に予約する場合は、取消しの条件も聞いておきましょう。" },
    { when: "入居前後", title: "引っ越しと生活の準備をする", body: "鍵の受け取り日を確認して、電気・ガス・水道やネットを手配します。入居時の傷や汚れは写真などに残し、必要な住所変更を行います。" },
  ],
  dorm: [
    { when: "募集案内が出たら", title: "対象者と申込期限を確認する", body: "大学の入居案内で、自分の入学区分に合う募集を確認します。部屋の設備や費用、入居できる期間も見ておきましょう。" },
    {
      when: "期限まで",
      title: "必要な手続きを確認して申し込む",
      body: "部屋のタイプや選べる条件を確認し、大学の案内に沿って申し込みます。",
      tsukubaBody: "筑波大学の新入生は、合格後に入学手続き書類で案内されるWebサイトから申し込みます。申込時に宿舎地区の指定はできません。在学生は学内の募集案内を確認してください。",
    },
    { when: "入居が決まったら", title: "入居日と持ち物を確認する", body: "通知を確認して、入居日、鍵の受け取り方、荷物を送れる時期を把握します。設備案内を見て、必要な家具や寝具を準備しましょう。" },
    { when: "入居前後", title: "宿舎の使い方を確認する", body: "洗濯室などの共用設備、ごみの出し方、管理窓口を確認します。入居に伴って必要な住所変更も進めましょう。" },
  ],
};

export const officialHousingLinks = {
  campusMap,
  campusAccess,
  movingGuide,
  dormGuide,
  newStudentDormGuide,
  rentalGuide,
};

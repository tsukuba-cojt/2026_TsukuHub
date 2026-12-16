import { HeartHandshake, type LucideIcon } from "lucide-react";

// 「サークル・課外活動」の3機能の共有定義。
// GlobalNav のドロップダウンとサークルトップページ（/circles）の
// 機能カード（CircleCategoryGrid.tsx）の両方から参照する。
// icon が未定の項目は省略しており、表示側で灰色の丸を仮置きする。
// path がない項目は仮のカードで、常に「準備中」表示になる。
// （/circles/<id> はサークル詳細のルートに当たるので、仮のパスは置かない）
export type CircleMenuItem = {
  icon?: LucideIcon;
  label: string;
  linkLabel: string; // ドロップダウン用
  ctaLabel: string; // トップページのカードボタン用
  description: string;
  path?: string;
  colorClass: string;
};

export const circleMenuItems: CircleMenuItem[] = [
  {
    icon: HeartHandshake,
    label: "サークル検索",
    linkLabel: "サークルを探す",
    ctaLabel: "サークルを探す",
    description: "ジャンルやキーワードからサークル・団体を探す",
    path: "/circles/search",
    colorClass: "isGreen",
  },
  {
    label: "新歓情報（仮）",
    linkLabel: "新歓情報を見る",
    ctaLabel: "新歓情報を見る",
    description: "新歓イベントや説明会の情報をチェック",
    colorClass: "isGreen",
  },
  {
    label: "イベント情報（仮）",
    linkLabel: "イベント情報を見る",
    ctaLabel: "イベント情報を見る",
    description: "学園祭や大会など、課外活動のイベントを確認",
    colorClass: "isGreen",
  },
];

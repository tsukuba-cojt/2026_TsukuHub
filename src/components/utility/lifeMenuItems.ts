import { CookingPot, HandHeart, House } from "lucide-react";

// 「生活・便利情報」のグローバルナビ用ドロップダウンの項目。
// 色・遷移先は /life ハブページの機能カード（LifeCategoryGrid.tsx）と揃えている。
export const lifeMenuItems = [
  {
    icon: CookingPot,
    label: "学食情報",
    linkLabel: "学食情報を見る",
    path: "/life/cafeteria",
    colorClass: "isYellow",
  },
  {
    icon: House,
    label: "住まい情報",
    linkLabel: "住まい情報を見る",
    path: "/life/housing",
    colorClass: "isGreen",
  },
  {
    icon: HandHeart,
    label: "教科書ゆずり合い",
    linkLabel: "譲り合いを見る",
    path: "/life/sharing",
    colorClass: "isPink",
  },
];

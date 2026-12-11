export type CircleCategory = "文化系" | "体育系" | "学術系" | "ボランティア系";

export type CircleTag = string;

export type CircleNotice = {
  date: string;
  title: string;
  body: string;
};

export type CircleGradeMembers = {
  grade: 1 | 2 | 3 | 4 | 5 | 6;
  program?: "undergraduate" | "graduate";
  count: number;
};

export type CircleFacultyRatio = {
  name: string;
  percent: number;
  program?: "undergraduate" | "graduate";
};

export type CircleExternalLink = {
  label: string;
  text: string;
  url: string;
};

export type CircleReview = {
  date: string;
  rating: number;
  grade: string;
  department: string;
  comment: string;
};

export type CircleDetail = {
  activityDays: string;
  activityTime: string;
  activityPlace: string;
  notices: CircleNotice[];
  gradeMembers: CircleGradeMembers[];
  facultyRatios: CircleFacultyRatio[];
  atmosphereTags: string[];
  atmosphereDescription: string;
  links: CircleExternalLink[];
  additionalInfo?: string;
  reviews: CircleReview[];
};

export type CircleOrganizationType = "公認" | "非公認";

export type Circle = {
  id: string;
  name: string;
  category: CircleCategory | "未分類";
  organizationType: CircleOrganizationType | "不明";
  description: string;
  tags: CircleTag[];
  frequency: string;
  members: string;
  fee: string;
  image?: string;
  detail: CircleDetail;
};

export type CircleListItem = Pick<Circle, "id" | "name" | "category" | "description" | "tags" | "frequency" | "members" | "image"> & {
  memberCount: number | null;
  isDraft: boolean;
};

export const circleCategories: CircleCategory[] = ["文化系", "体育系", "学術系", "ボランティア系"];

export const circleCategoryClass: Record<Circle["category"], string> = {
  未分類: "",
  文化系: "isCulture",
  体育系: "isSports",
  学術系: "isAcademic",
  ボランティア系: "isVolunteer",
};

export const circleTags: CircleTag[] = ["初心者歓迎", "経験者優遇", "兼サー可能", "少人数"];


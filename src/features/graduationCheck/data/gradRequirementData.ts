// 生成・旧版監査用。ブラウザでは番号表の合成前の要件定義のみを使用する。
import type { GradRequirementTable } from "../types";
import { gradRequirementData as definitions } from "./requirementDefinitions";
import verifiedCompulsoryIds from "./compulsoryIds.json";

export const gradRequirementData: GradRequirementTable = { ...definitions };

for (const [key, verified] of Object.entries(verifiedCompulsoryIds)) {
  const id = key as keyof GradRequirementTable;
  const requirement = gradRequirementData[id];
  gradRequirementData[id] = {
    ...requirement,
    courses: {
      ...requirement.courses,
      ...verified,
      compulsoryCourseIds: {
        ...verified.compulsoryCourseIds,
        ...requirement.courses.compulsoryCourseIds,
      },
    },
  };
}

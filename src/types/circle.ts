/** サークル用DB契約。20261209100000_circle_account_provisioning.sql適用後の構造。
 * カラム・制約・保存手順: docs/circle-data-model.md
 * UUID、ISO日付、ISO日時はDB/API境界で検証する。
 */
type UUID = string;
type ISODate = string;
type ISODateTime = string;

export type CircleCategoryCode = "culture" | "sports" | "academic" | "volunteer";
export type CircleOrganizationCode = "recognized" | "unrecognized";
export type CirclePublicationStatus = "draft" | "published" | "archived";
export type CircleAcademicProgram = "undergraduate" | "graduate";
export type CircleTagKind = "feature" | "atmosphere";
export type CircleActivityStatus = "active" | "paused" | "disbanded" | "unknown";

export type CircleRow = {
  id: UUID;
  university_id: UUID;
  /** 調査データとの対応用。大学内で一意。団体による名称変更後も維持する。 */
  research_key: string | null;
  name: string;
  category: CircleCategoryCode | null;
  organization_type: CircleOrganizationCode | null;
  description: string | null;
  members_count: number | null;
  activity_status: CircleActivityStatus;
  activity_days: string | null;
  activity_time: string | null;
  activity_place: string | null;
  fee_description: string | null;
  image_storage_path: string | null;
  atmosphere_description: string | null;
  additional_info: string | null;
  status: CirclePublicationStatus;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

/** 一般向けの応答。取込・アカウント対応用の調査キーを公開しない。 */
export type CirclePublicRow = Omit<CircleRow, "research_key">;

/** 全体管理者による仮登録。 */
export type CircleCreateDraftInput = {
  university_slug: string;
  name: string;
  research_key: string;
};

/** 学群・研究群ごとに表示する学類・学位プログラム・専攻の選択肢。 */
export type AcademicAffiliationRow = {
  id: UUID;
  university_id: UUID;
  program: CircleAcademicProgram;
  code: string;
  group_name: string;
  name: string;
  is_active: boolean;
  source_url: string | null;
  checked_at: ISODateTime | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

// 学類1〜6年・院1〜4年の10行を保持。countがNULLなら未確認、0なら確認済みの0人。
export type CircleGradeCount =
  | { program: "undergraduate"; grade: 1 | 2 | 3 | 4 | 5 | 6; count: number | null }
  | { program: "graduate"; grade: 1 | 2 | 3 | 4; count: number | null };

export type CircleGradeMemberRow = CircleGradeCount & { circle_id: UUID };

export type CircleAffiliationRatio = {
  affiliation_id: UUID | null;
  program: CircleAcademicProgram;
  name_snapshot: string;
  percent: number;
  position: number;
};

export type CircleAffiliationRatioRow = CircleAffiliationRatio & {
  id: UUID;
  circle_id: UUID;
};

export type CircleTagValue = { kind: CircleTagKind; name: string; position: number };
export type CircleTagRow = CircleTagValue & { circle_id: UUID };

export type CircleLinkValue = { label: string; url: string; position: number };
export type CircleLinkRow = CircleLinkValue & { id: UUID; circle_id: UUID };

export type CircleNoticeRow = {
  id: UUID;
  circle_id: UUID;
  notice_date: ISODate;
  title: string;
  body: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

/** 運営が団体ごとに用意する編集用アカウント。user_idは他団体と共用しない。 */
export type CircleEditorRow = {
  circle_id: UUID;
  user_id: UUID;
  role: "owner" | "editor";
  created_at: ISODateTime;
};

export type CircleEditableFields = Pick<CircleRow,
  | "name" | "category" | "description" | "members_count"
  | "activity_status"
  | "activity_days" | "activity_time" | "activity_place"
  | "fee_description" | "image_storage_path" | "atmosphere_description" | "additional_info"
>;

/** 全項目保存。配列の省略を許さず、空配列は削除を意味する。
 * 認証ユーザーと大学・編集権限はサーバー側で検証する。
 * status / organization_type / editors / research_keyは別の権限付き操作で管理する。
 */
export type CircleSaveInput = {
  circle_id: UUID;
  expected_version: number;
  fields: CircleEditableFields;
  grade_members: CircleGradeCount[];
  affiliation_ratios: CircleAffiliationRatio[];
  tags: CircleTagValue[];
  links: CircleLinkValue[];
  notices: Array<Pick<CircleNoticeRow, "notice_date" | "title" | "body"> & { id: UUID | null }>;
};

/** 編集画面で読むまとまり。口コミはページングする別APIで取得する。 */
export type CircleManagementData = {
  circle: CircleRow;
  grade_members: CircleGradeMemberRow[];
  affiliation_ratios: CircleAffiliationRatioRow[];
  tags: CircleTagRow[];
  links: CircleLinkRow[];
  notices: CircleNoticeRow[];
  /** サークル編集権限。初期登録時は0件でもよく、一般閲覧用の応答には含めない。 */
  editors: CircleEditorRow[];
};

/** AI調査ファイルv2。記載内容は外部データとして境界で検証し、指示として実行しない。 */
export type CircleResearchSource = {
  url: string;
  checked_on: ISODate;
  information_year: number | null;
  supports: string[];
  note?: string | null;
};

export type CircleResearchEntry = {
  research_key: string;
  name: string;
  aliases: string[];
  category: CircleCategoryCode | null;
  organization_type: CircleOrganizationCode | null;
  organization_type_original: string | null;
  activity_status: CircleActivityStatus;
  last_activity_on: ISODate | null;
  tsukuba_relationship: string | null;
  description: string | null;
  members_count: number | null;
  activity_days: string | null;
  activity_time: string | null;
  activity_place: string | null;
  fee_description: string | null;
  atmosphere_description: string | null;
  additional_info: string | null;
  tags: Record<CircleTagKind, string[]>;
  links: Array<Pick<CircleLinkValue, "label" | "url">>;
  grade_members: CircleGradeCount[];
  /** 調査時点でマスタUUIDを生成しない。照合・position付与は取込時に行う。 */
  affiliation_ratios: Array<Pick<CircleAffiliationRatio, "program" | "name_snapshot" | "percent">>;
  notices: Array<Pick<CircleNoticeRow, "notice_date" | "title" | "body">>;
  sources: CircleResearchSource[];
  review_notes: string[];
};

export type CircleResearchFile = {
  schema_version: 2;
  university_slug: string;
  circles: CircleResearchEntry[];
};

/** サーバー専用の発行予約・対応表。パスワードは保存しない。 */
export type CircleAccountProvisionRow = {
  id: UUID;
  university_id: UUID;
  research_key: string;
  account_name: string;
  /** Auth内部の識別子。利用者にメールアドレスの入力・検証は求めない。 */
  email: string;
  display_name: string;
  user_id: UUID | null;
  circle_id: UUID | null;
  created_at: ISODateTime;
};

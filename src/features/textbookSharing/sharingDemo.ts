import type { Gender } from "../../lib/userProfile";

export const SHARING_PATH = "/life/sharing";

export const conditions = ["きれい", "使用感あり", "書き込みあり"] as const;
export const listingLabels = { open: "募集中", matched: "成立済み", closed: "募集終了" };
export const requestLabels = { pending: "申請中", accepted: "成立", rejected: "見送り", cancelled: "キャンセル" };

export type Contacts = { line: string; instagram: string };
export type SharingCourseLink = { title: string; code: string; year: number };
export type DemoStudent = {
  id: string;
  name: string;
  major: string;
  year: number;
  gender: Gender | null;
  contacts: Contacts;
  agreedToSharingTerms: boolean;
};
export type ListingDraft = {
  title: string;
  course: string;
  courseLink?: SharingCourseLink;
  condition: (typeof conditions)[number];
  note: string;
  photo?: File | null;
};
export type Listing = ListingDraft & {
  id: string;
  ownerId: string;
  status: keyof typeof listingLabels;
};
export type BookRequest = {
  listingId: string;
  applicantId: string;
  status: keyof typeof requestLabels;
};
export type DemoState = { students: DemoStudent[]; listings: Listing[]; requests: BookRequest[] };

export const initialDemo: DemoState = {
  students: [
    { id: "aoi", name: "あおい", major: "情報科学類", year: 3, gender: null, contacts: { line: "", instagram: "" }, agreedToSharingTerms: false },
    { id: "haru", name: "はる", major: "社会学類", year: 2, gender: "female", contacts: { line: "", instagram: "haru_sample" }, agreedToSharingTerms: false },
    { id: "ren", name: "れん", major: "数学類", year: 4, gender: "male", contacts: { line: "ren_sample", instagram: "" }, agreedToSharingTerms: false },
  ],
  listings: [
    { id: "statistics", ownerId: "haru", title: "統計学入門", course: "統計学", condition: "きれい", note: "カバーに少し傷があります。中に書き込みはありません。", status: "open" },
    { id: "linear-algebra", ownerId: "aoi", title: "線形代数の基礎", course: "線形代数", condition: "書き込みあり", note: "章末問題の一部に鉛筆で書き込みがあります。", status: "open" },
    { id: "economics", ownerId: "ren", title: "ミクロ経済学への招待", course: "経済学概論", condition: "使用感あり", note: "角に折れがあります。本文はきれいです。", status: "matched" },
  ],
  requests: [
    { listingId: "linear-algebra", applicantId: "haru", status: "pending" },
    { listingId: "linear-algebra", applicantId: "ren", status: "pending" },
    { listingId: "economics", applicantId: "haru", status: "accepted" },
  ],
};

export function hasContact({ line, instagram }: Contacts) {
  return Boolean(line.trim() || instagram.trim());
}

export function getSharingSetupStep(student: DemoStudent) {
  if (student.gender === null) return "gender";
  if (!hasContact(student.contacts)) return "contact";
  if (!student.agreedToSharingTerms) return "agreement";
  return null;
}

export type DemoAction =
  | { type: "listing/create"; ownerId: string; id: string; draft: ListingDraft }
  | { type: "listing/close"; listingId: string; actorId: string }
  | { type: "contacts/save"; actorId: string; contacts: Contacts }
  | { type: "gender/save"; actorId: string; gender: Gender }
  | { type: "agreement/accept"; actorId: string }
  | { type: "request/apply" | "request/cancel"; listingId: string; actorId: string }
  | { type: "request/accept" | "request/reject"; listingId: string; actorId: string; applicantId: string };

export function reduceDemo(state: DemoState, action: DemoAction): DemoState {
  const isReady = (id: string) => state.students.some((student) => student.id === id && getSharingSetupStep(student) === null);
  const contactReady = (id: string) => state.students.some((student) => student.id === id && hasContact(student.contacts));
  if (action.type === "listing/create") {
    if (!isReady(action.ownerId)) return state;
    return { ...state, listings: [{ ...action.draft, id: action.id, ownerId: action.ownerId, status: "open" }, ...state.listings] };
  }
  if (action.type === "contacts/save") {
    if (!hasContact(action.contacts)) return state;
    return {
      ...state,
      students: state.students.map((student) => student.id === action.actorId ? { ...student, contacts: action.contacts } : student),
    };
  }
  if (action.type === "gender/save") {
    return {
      ...state,
      students: state.students.map((student) =>
        student.id === action.actorId && student.gender === null ? { ...student, gender: action.gender } : student,
      ),
    };
  }
  if (action.type === "agreement/accept") {
    return {
      ...state,
      students: state.students.map((student) =>
        student.id === action.actorId && getSharingSetupStep(student) === "agreement"
          ? { ...student, agreedToSharingTerms: true }
          : student,
      ),
    };
  }

  const listing = state.listings.find(({ id }) => id === action.listingId);
  if (!listing || listing.status !== "open") return state;
  const isOwner = listing.ownerId === action.actorId;
  const applicantId = "applicantId" in action ? action.applicantId : action.actorId;
  const request = state.requests.find((item) => item.listingId === listing.id && item.applicantId === applicantId);

  function updateRequests(status: BookRequest["status"], cancelOthers = false) {
    return state.requests.map((item) => {
      if (item.listingId !== listing?.id || item.status !== "pending") return item;
      if (item.applicantId === applicantId) return { ...item, status };
      return cancelOthers ? { ...item, status: "cancelled" as const } : item;
    });
  }

  switch (action.type) {
    case "request/apply":
      if (isOwner || !isReady(applicantId) || (request && request.status !== "cancelled")) return state;
      return {
        ...state,
        requests: [
          ...state.requests.filter((item) => item !== request),
          { listingId: listing.id, applicantId, status: "pending" },
        ],
      };
    case "request/cancel":
      return !isOwner && request?.status === "pending" ? { ...state, requests: updateRequests("cancelled") } : state;
    case "request/reject":
      return isOwner && request?.status === "pending" ? { ...state, requests: updateRequests("rejected") } : state;
    case "request/accept":
      if (!isOwner || request?.status !== "pending" || !isReady(action.actorId) || !contactReady(applicantId)) return state;
      return {
        ...state,
        listings: state.listings.map((item) => item === listing ? { ...item, status: "matched" } : item),
        requests: updateRequests("accepted", true),
      };
    case "listing/close":
      if (!isOwner) return state;
      return {
        ...state,
        listings: state.listings.map((item) => item === listing ? { ...item, status: "closed" } : item),
        requests: updateRequests("cancelled", true),
      };
    default:
      return state;
  }
}

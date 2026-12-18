import { supabase } from "../lib/supabase";
import type { CircleEditorRow, CircleRow } from "../types/circle";

type AssignedCircleRow = Pick<CircleRow, "id" | "name" | "status"> & {
  circle_editors: Pick<CircleEditorRow, "role">[];
};

export async function listAssignedCircles(universityId: string, userId: string, signal: AbortSignal) {
  const { data, error } = await supabase.from("circles")
    .select("id,name,status,circle_editors!inner(role)")
    .eq("university_id", universityId)
    .eq("circle_editors.user_id", userId)
    .order("name").order("id")
    .abortSignal(signal).returns<AssignedCircleRow[]>();
  if (error) throw error;
  return data.flatMap(({ circle_editors, ...circle }) => {
    const assignment = circle_editors[0];
    return assignment ? [{ ...circle, role: assignment.role }] : [];
  });
}

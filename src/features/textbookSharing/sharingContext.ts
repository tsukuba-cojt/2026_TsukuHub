import type { Dispatch } from "react";
import { useOutletContext } from "react-router-dom";
import type { DemoAction, DemoState, DemoStudent } from "./sharingDemo";

export function useSharing() {
  return useOutletContext<{
    root: string;
    state: DemoState;
    actor: DemoStudent;
    dispatch: Dispatch<DemoAction>;
  }>();
}

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/authContextValue";
import { useUniversity } from "../university/universityContextValue";
import { publicSupabase, supabase } from "../../lib/supabase";
import { getCircle, listCircles, type CircleFilters, type CircleSort } from "../../services/circleService";

function useCircleRequest<T>(load: (signal: AbortSignal) => Promise<T>, scope: string | undefined, offset = 0) {
  type Result = { data?: T; failed?: boolean };
  const [cache, setCache] = useState<{ scope: string; results: Map<number, Result> }>();
  const results = scope && cache?.scope === scope ? cache.results : undefined;
  const current = results?.get(offset);
  useEffect(() => {
    if (!scope || current) return;
    const controller = new AbortController();
    const save = (result: Result) => {
      if (controller.signal.aborted) return;
      setCache((previous) => {
        const next = new Map(previous?.scope === scope ? previous.results : []);
        next.set(offset, result);
        return { scope, results: next };
      });
    };
    load(controller.signal).then(
      (data) => save({ data }),
      () => save({ failed: true }),
    );
    return () => controller.abort();
  }, [scope, offset, load, current]);
  return {
    data: current?.data,
    previousData: results ? [...results.values()].findLast((result) => result.data !== undefined)?.data : undefined,
    failed: current?.failed,
    loading: Boolean(scope && !current),
  };
}

function useCircleAccess() {
  const { user, isAdmin, universityId: profileUniversityId, loading: authLoading } = useAuth();
  const { university, loading: universityLoading } = useUniversity();
  const universityId = university?.id;
  const loading = authLoading || universityLoading;
  const hasUniversitySession = Boolean(user && (isAdmin || profileUniversityId === universityId));
  const client = hasUniversitySession ? supabase : publicSupabase;
  const scope = !loading && universityId
    ? JSON.stringify([universityId, hasUniversitySession ? user?.id : null, isAdmin]) : undefined;
  return { universityId, scope, loading, client };
}

function requestMessage(loading: boolean, failed: boolean | undefined) {
  return loading ? "サークル情報を読み込み中です。"
    : failed ? "サークル情報を取得できませんでした。時間をおいて再度お試しください。"
    : undefined;
}

export function useCircleData(circleId?: string) {
  const { universityId, scope, loading, client } = useCircleAccess();
  const load = useCallback((signal: AbortSignal) => universityId && circleId
    ? getCircle(universityId, circleId, signal, client) : Promise.resolve(undefined), [universityId, circleId, client]);
  const detail = useCircleRequest(load, scope && circleId ? JSON.stringify([scope, circleId]) : undefined);
  return { circle: detail.data, message: requestMessage(loading || detail.loading, detail.failed) };
}

export function useCircleList(filters: CircleFilters, sort: CircleSort, offset: number) {
  const { universityId, scope, loading, client } = useCircleAccess();
  const load = useCallback((signal: AbortSignal) => universityId
    ? listCircles(universityId, filters, sort, offset, signal, client) : Promise.resolve(undefined), [universityId, filters, sort, offset, client]);
  const list = useCircleRequest(load, scope ? JSON.stringify([scope, filters, sort]) : undefined, offset);
  return { ...list, message: requestMessage(loading || list.loading, list.failed) };
}

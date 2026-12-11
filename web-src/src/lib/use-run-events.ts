import { useEffect, useRef, useState } from "react";
import type { RunEventPage } from "@/types";
import { apiJson } from "./api";
import { mergeEventPage } from "./run-detail";

export function useRunEvents(runId: string | null, activity: string | undefined) {
  const [page, setPage] = useState<RunEventPage | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const earlierRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    setPage(null);
    setError("");
    setLoadingEarlier(false);
    return () => {
      earlierRequest.current?.abort();
      earlierRequest.current = null;
    };
  }, [runId]);

  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void apiJson<RunEventPage>(`/api/runs/${encodeURIComponent(runId)}/events`, { signal })
      .then(next => {
        if (!signal.aborted) {
          setPage(prev => mergeEventPage(prev, next, null));
          setError("");
        }
      })
      .catch(err => { if (!signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [runId, activity, retry]);

  async function loadEarlier() {
    const before = page?.nextBefore;
    if (!runId || !before || earlierRequest.current) return;
    const controller = new AbortController();
    earlierRequest.current = controller;
    setLoadingEarlier(true);
    try {
      const query = new URLSearchParams({ before });
      const next = await apiJson<RunEventPage>(`/api/runs/${encodeURIComponent(runId)}/events?${query}`, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setPage(prev => mergeEventPage(prev, next, before));
        setError("");
      }
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message);
    } finally {
      if (!controller.signal.aborted) {
        earlierRequest.current = null;
        setLoadingEarlier(false);
      }
    }
  }

  return { page, error, retry: () => setRetry(n => n + 1), loadEarlier, loadingEarlier };
}

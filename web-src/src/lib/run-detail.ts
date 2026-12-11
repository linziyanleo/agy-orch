import type { RunDetail, RunEventPage, RunSubtab, RunSummary } from "../types.ts";

export function defaultRunTab(status: string): RunSubtab {
  return status === "running" ? "stream" : "overview";
}

export function shouldRefreshRun(detail: RunDetail | null, listed?: RunSummary) {
  return !detail || detail.executionStatus === "running" || !listed ||
    !detail.detailRevision || detail.detailRevision !== listed.detailRevision ||
    detail.matchSource !== listed.matchSource;
}

export function mergeEventPage(current: RunEventPage | null, page: RunEventPage, before: string | null) {
  if (before) {
    if (!current || before !== current.nextBefore) return current;
    if (page.source === current.source && page.endOffset === current.startOffset) {
      return { ...current, startOffset: page.startOffset, nextBefore: page.nextBefore, items: [...page.items, ...current.items] };
    }
    return page; // The server returned the latest page of a replaced or shortened log.
  }
  if (!current || current.source !== page.source || page.endOffset < current.endOffset ||
      page.startOffset > current.endOffset || page.startOffset <= current.startOffset) return page;
  // Keep loaded history only when it meets or overlaps the new tail.
  return { ...page, startOffset: current.startOffset, nextBefore: current.nextBefore,
    items: [...current.items.filter(item => item.offset < page.startOffset), ...page.items] };
}

import React, { useEffect, useState } from "react";
import { activityPage } from "./api";

// Resource includes every parameter that changes the result. Discard responses
// from closed dialogs and prior accounts instead of persisting private records.
export function useQuery(resource, load) {
  const [result, set] = useState(null),
    [retry, again] = useState(0);
  useEffect(() => {
    if (!resource) {
      set(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    load(signal)
      .then((data) => {
        if (!signal.aborted) set({ resource, data });
      })
      .catch(() => {
        if (!signal.aborted) set({ resource, error: true });
      });
    return () => controller.abort();
  }, [resource, retry]);
  if (!resource) return {};
  if (result?.resource !== resource)
    return {
      pending: (
        <p
          role="status"
          className="recordGhost skeleton"
          aria-label="Loading records"
        >
          <i />
          <i />
          <i />
        </p>
      ),
    };
  if (result.error)
    return {
      pending: (
        <button
          type="button"
          onClick={() => {
            set(null);
            again((n) => n + 1);
          }}
        >
          Couldn’t load records. Retry
        </button>
      ),
    };
  return { data: result.data };
}
export function OnDemand({ resource, load, children }) {
  const { pending, data } = useQuery(resource, load);
  return pending || children(data);
}
export function Activity({ events, row }) {
  const [logs, set] = useState([]),
    [end, done] = useState(false),
    [loading, busy] = useState(false),
    [err, error] = useState(false);
  const [page, request] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    busy(true);
    error(false);
    activityPage(logs.length, 50, ctrl.signal)
      .then((next) => {
        if (ctrl.signal.aborted) return;
        set((prev) => prev.concat(next));
        done(next.length < 50);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) error(true);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) busy(false);
      });
    return () => ctrl.abort();
  }, [page]);
  const oldest = end ? -Infinity : (logs.at(-1)?.at ?? Infinity);
  const feed = [...logs, ...events.filter((x) => x.at >= oldest)].sort(
    (a, b) => b.at - a.at,
  );
  return (
    <>
      {feed.map(row)}
      {!end && (
        <button disabled={loading} onClick={() => request((n) => n + 1)}>
          {loading ? (
            <span
              className="activitySpinner"
              role="status"
              aria-label="Loading more activity"
            />
          ) : err ? (
            "Retry"
          ) : (
            "Load more activity"
          )}
        </button>
      )}
    </>
  );
}

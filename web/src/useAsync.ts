import { useEffect, useState } from "react";

export interface AsyncState<T> {
  data?: T;
  error?: string;
  loading: boolean;
}

/**
 * Run `load` whenever `key` changes, cancelling the previous run. Pass `undefined` as the
 * key to run nothing. "Loading" is derived (the last finished key differs from the
 * current one), so no state is set synchronously inside the effect.
 */
export function useAsync<T>(
  key: string | undefined,
  load: (signal: AbortSignal) => Promise<T>,
): AsyncState<T> {
  const [done, setDone] = useState<{ key?: string; data?: T; error?: string }>({});

  useEffect(() => {
    if (key === undefined) return;
    const abort = new AbortController();
    load(abort.signal).then(
      (data) => !abort.signal.aborted && setDone({ key, data }),
      (error: Error) => !abort.signal.aborted && setDone({ key, error: error.message }),
    );
    return () => abort.abort();
    // `load` is intentionally not a dependency: callers re-run by changing `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (key === undefined) return { loading: false };
  if (done.key !== key) return { loading: true };
  return { data: done.data, error: done.error, loading: false };
}

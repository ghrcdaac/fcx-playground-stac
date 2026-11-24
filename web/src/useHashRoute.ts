import { useCallback, useEffect, useState } from "react";

/**
 * The open dataset and flight live in the URL (#/<collection id>/<item id>), so a view can be
 * bookmarked, shared or reloaded, and the browser's Back button steps back one level.
 */
export interface Route {
  collectionId?: string;
  itemId?: string;
}

export function parseHash(hash: string): Route {
  const [collectionId, itemId] = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  return { collectionId: collectionId || undefined, itemId: itemId || undefined };
}

export function formatHash({ collectionId, itemId }: Route): string {
  if (!collectionId) return "#/";
  return `#/${encodeURIComponent(collectionId)}${itemId ? `/${encodeURIComponent(itemId)}` : ""}`;
}

/** The current route, and `navigate` to move to another one (adds a browser history entry). */
export function useHashRoute(): [Route, (route: Route) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onPop = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((next: Route) => {
    const hash = formatHash(next);
    if (hash !== (window.location.hash || "#/")) window.history.pushState(null, "", hash);
    setRoute(next);
  }, []);

  return [route, navigate];
}

// Reading STAC: static catalogs (follow links between JSON files) and STAC APIs (search).

import type { Catalog, Collection, Item, ItemCollection, Link, Loaded } from "./types";

export class StacError extends Error {
  constructor(
    message: string,
    readonly url: string,
  ) {
    super(message);
    this.name = "StacError";
  }
}

export async function fetchJson<T>(url: string, signal?: AbortSignal, timeoutMs = 20_000): Promise<Loaded<T>> {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json, application/geo+json" },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    const reason = timeout.aborted ? "timed out" : "could not be reached (network or CORS)";
    throw new StacError(`Request ${reason}`, url);
  }
  if (!response.ok) throw new StacError(`HTTP ${response.status} ${response.statusText}`.trim(), url);
  const body = (await response.json()) as T;
  return { ...body, selfHref: response.url || url };
}

/** STAC links are often relative to the file that contains them. */
export function resolveHref(href: string, base: string): string {
  return new URL(href, base).href;
}

export function linksByRel(obj: { links: Link[]; selfHref: string }, rel: string): Link[] {
  return obj.links
    .filter((link) => link.rel === rel)
    .map((link) => ({ ...link, href: resolveHref(link.href, obj.selfHref) }));
}

export async function loadCatalog(url: string, signal?: AbortSignal) {
  return fetchJson<Catalog | Collection>(url, signal);
}

/** Collections directly under a static catalog (its "child" links). */
export async function loadCollections(catalog: Loaded<Catalog | Collection>, signal?: AbortSignal) {
  const children = await Promise.all(
    linksByRel(catalog, "child").map((link) => fetchJson<Catalog | Collection>(link.href, signal)),
  );
  return children.filter((c): c is Loaded<Collection> => c.type === "Collection");
}

/** Items of a static collection (its "item" links). */
export async function loadItems(collection: Loaded<Collection>, signal?: AbortSignal) {
  const items = await Promise.all(
    linksByRel(collection, "item").map((link) => fetchJson<Item>(link.href, signal)),
  );
  return items.sort((a, b) => startOf(a).localeCompare(startOf(b)));
}

export interface SearchParams {
  collections?: string[];
  bbox?: [number, number, number, number];
  datetime?: string; // RFC 3339 instant or interval "start/end", ".." for open ends
  limit?: number;
}

/** STAC API item search (GET /search). */
export async function searchItems(apiRoot: string, params: SearchParams, signal?: AbortSignal, timeoutMs = 45_000) {
  const url = new URL(`${apiRoot.replace(/\/$/, "")}/search`);
  if (params.collections?.length) url.searchParams.set("collections", params.collections.join(","));
  if (params.bbox) url.searchParams.set("bbox", params.bbox.map((v) => v.toFixed(4)).join(","));
  if (params.datetime) url.searchParams.set("datetime", params.datetime);
  url.searchParams.set("limit", String(params.limit ?? 50));
  return fetchJson<ItemCollection>(url.href, signal, timeoutMs);
}

export function startOf(item: Item): string {
  return item.properties.start_datetime ?? item.properties.datetime ?? "";
}

export function endOf(item: Item): string {
  return item.properties.end_datetime ?? item.properties.datetime ?? "";
}

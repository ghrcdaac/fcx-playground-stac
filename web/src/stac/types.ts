// The small slice of the STAC spec this viewer reads. Full spec: https://stacspec.org

export interface Link {
  rel: string;
  href: string;
  type?: string;
  title?: string;
}

export interface Asset {
  href: string;
  type?: string;
  title?: string;
  roles?: string[];
  [field: string]: unknown;
}

interface StacObject {
  stac_version: string;
  stac_extensions?: string[];
  id: string;
  links: Link[];
}

export interface Catalog extends StacObject {
  type: "Catalog";
  title?: string;
  description: string;
}

export interface Collection extends StacObject {
  type: "Collection";
  title?: string;
  description: string;
  extent: {
    spatial: { bbox: number[][] };
    temporal: { interval: (string | null)[][] };
  };
  summaries?: Record<string, unknown>;
}

export interface PointcloudStatistic {
  name: string;
  count?: number;
  minimum?: number;
  maximum?: number;
  average?: number;
  stddev?: number;
}

export interface ItemProperties {
  title?: string;
  datetime: string | null;
  start_datetime?: string;
  end_datetime?: string;
  "pc:count"?: number;
  "pc:type"?: string;
  "pc:statistics"?: PointcloudStatistic[];
  [field: string]: unknown;
}

export interface Item extends StacObject {
  type: "Feature";
  geometry: GeoJSON.Geometry | null;
  bbox?: number[];
  properties: ItemProperties;
  assets: Record<string, Asset>;
  collection?: string;
}

export interface ItemCollection {
  type: "FeatureCollection";
  features: Item[];
  links?: Link[];
  numberMatched?: number;
}

/** Any object a STAC URL can return, tagged with the absolute URL it was loaded from. */
export type Loaded<T> = T & { readonly selfHref: string };

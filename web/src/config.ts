// Runtime settings from .env files (see .env.example). Nothing secret belongs here:
// Vite inlines VITE_* values into the public bundle.

const env = import.meta.env;

export const config = {
  ionToken: (env.VITE_CESIUM_ION_TOKEN as string | undefined)?.trim() || undefined,
  defaultCatalog: new URL(
    (env.VITE_DEFAULT_CATALOG as string | undefined) || "./catalog/catalog.json",
    document.baseURI,
  ).href,
  stacApi: (env.VITE_STAC_API as string | undefined) || "https://cmr.earthdata.nasa.gov/stac/GHRC_DAAC",
};

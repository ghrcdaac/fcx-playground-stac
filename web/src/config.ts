// Runtime settings from .env files (see .env.example). Nothing secret belongs here:
// Vite inlines VITE_* values into the public bundle.

const env = import.meta.env;

// Relative paths resolve against the app's folder (BASE_URL), so they work whether or not
// the address ends in a slash (/fcx-playground-stac or /fcx-playground-stac/).
const appFolder = new URL(env.BASE_URL, window.location.origin);

export const config = {
  ionToken: (env.VITE_CESIUM_ION_TOKEN as string | undefined)?.trim() || undefined,
  defaultCatalog: new URL((env.VITE_DEFAULT_CATALOG as string | undefined) || "catalog/catalog.json", appFolder).href,
  stacApi: (env.VITE_STAC_API as string | undefined) || "https://cmr.earthdata.nasa.gov/stac/GHRC_DAAC",
};

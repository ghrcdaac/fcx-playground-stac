// CesiumJS finds its workers and assets through a global CESIUM_BASE_URL.
// This module must be imported before anything that imports "cesium".
declare global {
  interface Window {
    CESIUM_BASE_URL: string;
  }
}

// BASE_URL is the app's folder ("homepage" in package.json), e.g. "/fcx-playground-stac/".
// In development Cesium is served straight from node_modules; a build copies it to "cesium/".
const base = import.meta.env.BASE_URL;
const folder = import.meta.env.DEV ? "node_modules/cesium/Build/Cesium/" : "cesium/";
window.CESIUM_BASE_URL = new URL(`${base}${folder}`, window.location.origin).href;

export {};

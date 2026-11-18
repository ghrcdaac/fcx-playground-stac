// CesiumJS finds its workers and assets through a global CESIUM_BASE_URL.
// This module must be imported before anything that imports "cesium".
declare global {
  interface Window {
    CESIUM_BASE_URL: string;
  }
}

const base = import.meta.env.DEV ? "/node_modules/cesium/Build/Cesium/" : "./cesium/";
window.CESIUM_BASE_URL = new URL(base, document.baseURI).href;

export {};

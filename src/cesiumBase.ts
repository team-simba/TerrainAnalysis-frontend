// Must run before any Cesium module code requests workers/assets.
(window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = "/cesium/";
export {};

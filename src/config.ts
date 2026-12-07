// Backend endpoints. Default: same origin (the Worker serves both the site and the API).
// Override at build time with VITE_API_BASE (e.g. https://my-worker.example.workers.dev).
export const API_BASE = String(import.meta.env.VITE_API_BASE || location.origin).replace(/\/$/, "");
export const WS_BASE = API_BASE.replace(/^http/, "ws");

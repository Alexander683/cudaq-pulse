export const browserRuntime = import.meta.env.VITE_PULSE_RUNTIME === "browser";

export function labRoot() {
  return browserRuntime ? new URL(import.meta.env.BASE_URL, window.location.href).pathname : "/";
}

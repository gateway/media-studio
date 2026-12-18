// Call only after the running installation is verified.
export async function refreshStaleStartupPricing(mode, apiBaseUrl, env, health, request = fetch, warn = console.warn) {
  if (!shouldRefresh(mode, env, health)) return;
  try {
    requireLocalApi(apiBaseUrl);
    const headers = pricingHeaders(env);
    const read = async (suffix, method, timeout) => {
      const response = await request(`${apiBaseUrl}/media/pricing${suffix}`, {
        method, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) throw new Error("Pricing request failed");
      return response.json();
    };
    const snapshot = await read("", "GET", 5000);
    if (snapshotIsFresh(snapshot)) return;
    if (snapshot.is_stale !== true) throw new Error("Pricing freshness unavailable");
    const refreshed = await read("/refresh", "POST", 60000);
    if (!snapshotIsFresh(refreshed)) throw new Error("Pricing refresh failed");
  } catch {
    warn("Warning: Could not confirm fresh pricing. Existing pricing remains active; check /pricing for stale, refresh and coverage warnings or retry Refresh pricing there.");
  }
}

function pricingHeaders(env) {
  const appEnv = (env.MEDIA_STUDIO_APP_ENV || "development").trim().toLowerCase();
  const token = env.MEDIA_STUDIO_CONTROL_API_TOKEN?.trim() ||
    (["development", "dev", "test"].includes(appEnv) ? "media-studio-local-control-token" : "");
  if (!token) throw new Error("Control token unavailable");
  return {
    "x-media-studio-control-token": token,
    "x-media-studio-access-mode": "admin",
  };
}

function shouldRefresh(mode, env, health) {
  if (mode) return mode === "live";
  const configured = (env.MEDIA_PRICING_REFRESH_ON_STARTUP || "true").trim().toLowerCase();
  return ["1", "true", "yes", "on"].includes(configured) &&
    health?.live_submit_enabled === true && health?.kie_api_key_configured === true;
}

function requireLocalApi(apiBaseUrl) {
  const url = new URL(apiBaseUrl);
  if (!["http:", "https:"].includes(url.protocol) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("Pricing reuse requires a loopback API address");
  }
}

function snapshotIsFresh(snapshot) {
  return snapshot.is_stale === false && !snapshot.refresh_error;
}

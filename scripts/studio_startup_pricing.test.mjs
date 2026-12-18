import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { startupModeEnv, startupModeIssue } from "./studio_startup_mode.mjs";
import { refreshStaleStartupPricing } from "./studio_startup_pricing.mjs";

// All requests, processes, environment reads and timers below are doubles.
function pricingProbe(responses, env = {}) {
  const calls = [], warnings = [];
  const request = async (url, options) => {
    calls.push({ url, ...options });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { ok: true, json: async () => next, ...next };
  };
  return { calls, warnings, run: () => refreshStaleStartupPricing(
    "live", "http://127.0.0.1:8000", env, {}, request, warning => warnings.push(warning),
  ) };
}

test("fresh pricing does not fetch provider pricing on repeated live reuse", async () => {
  const probe = pricingProbe([{ is_stale: false }, { is_stale: false }]);
  await probe.run();
  await probe.run();
  assert.deepEqual(probe.calls.map(call => call.method), ["GET", "GET"]);
  assert.deepEqual(probe.warnings, []);
});

test("stale reuse refreshes once with admin auth and does not follow redirects", async () => {
  const probe = pricingProbe([{ is_stale: true }, { is_stale: false }], {
    MEDIA_STUDIO_APP_ENV: "production", MEDIA_STUDIO_CONTROL_API_TOKEN: "test-token",
  });
  await probe.run();
  assert.deepEqual(probe.calls.map(call => [call.url, call.method]), [
    ["http://127.0.0.1:8000/media/pricing", "GET"],
    ["http://127.0.0.1:8000/media/pricing/refresh", "POST"],
  ]);
  for (const call of probe.calls) {
    assert.equal(call.headers["x-media-studio-control-token"], "test-token");
    assert.equal(call.headers["x-media-studio-access-mode"], "admin");
    assert.equal(call.redirect, "error");
    assert.equal(call.cache, "no-store");
    assert.ok(call.signal instanceof AbortSignal);
  }
  assert.deepEqual(probe.warnings, []);
});

for (const [label, responses, count] of [
  ["failed read", [new Error("offline")], 1],
  ["denied read", [{ ok: false }], 1],
  ["unknown freshness", [{}], 1],
  ["failed refresh", [{ is_stale: true }, new Error("offline")], 2],
  ["fallback", [{ is_stale: true }, { is_stale: true, refresh_error: "provider failure" }], 2],
  ["refresh error", [{ is_stale: true }, { is_stale: false, refresh_error: "failure" }], 2],
]) {
  test(`${label} warns without blocking or retrying`, async () => {
    const probe = pricingProbe(responses);
    await probe.run();
    assert.equal(probe.calls.length, count);
    assert.equal(probe.warnings.length, 1);
    assert.match(probe.warnings[0], /Existing pricing remains active.*check \/pricing/);
  });
}

test("missing production token warns without sending a development credential", async () => {
  const probe = pricingProbe([], { MEDIA_STUDIO_APP_ENV: "production" });
  await probe.run();
  assert.equal(probe.calls.length, 0);
  assert.equal(probe.warnings.length, 1);
});

test("explicit live enables stale startup refresh; plain startup preserves opt-outs", () => {
  assert.deepEqual(startupModeEnv(undefined), {});
  for (const mode of ["live", "verification"]) {
    const env = startupModeEnv(mode);
    const live = mode === "live" ? "1" : "0";
    assert.equal(env.MEDIA_PRICING_REFRESH_ON_STARTUP, live);
    assert.equal(env.MEDIA_BACKGROUND_POLL_ENABLED, live);
    assert.equal(env.MEDIA_ENABLE_LIVE_SUBMIT, live);
    assert.equal(env.MEDIA_STARTUP_RECOVERY_ENABLED, "0");
  }
});

async function officialReuse(mode, wrongInstall = false, ordinaryLive = false, refreshSetting) {
  const calls = [];
  const health = {
    install_id: wrongInstall ? "other" : "expected", live_submit_enabled: mode === "live" || ordinaryLive,
    runner_active: mode === "live", kie_api_key_configured: true, queue_enabled: true,
    runner_health: "healthy", heartbeat_age_seconds: 1, heartbeat_max_age_seconds: 18,
  };
  const context = createContext({
    console: { log() {} }, AbortController, setTimeout, clearTimeout,
    fetch: async () => ({ ok: true, json: async () => health }),
    controlApiBaseUrl: () => "http://127.0.0.1:8000", runtimeAccessHost: host => host,
    startupModeIssue,
    refreshStaleStartupPricing: (...args) => refreshStaleStartupPricing(...args,
      async (url, options) => {
        calls.push([url, options]);
        return { ok: true, json: async () => ({ is_stale: false }) };
      }),
  });
  const source = readFileSync(new URL("./run_studio.mjs", import.meta.url), "utf8");
  runInContext(source.slice(source.indexOf("const children ="), source.indexOf("\nmain().catch")), context);
  const reused = await context.reuseStudio({
    apiHost: "127.0.0.1", webHost: "127.0.0.1", env: { MEDIA_STUDIO_INSTALL_ID: "expected", MEDIA_PRICING_REFRESH_ON_STARTUP: refreshSetting },
  }, { startupMode: mode }, "8000", "3000");
  return { reused, calls };
}

test("official launcher checks pricing only after verified live reuse", async () => {
  const live = await officialReuse("live");
  assert.equal(live.reused, true);
  assert.equal(live.calls.length, 1);
  assert.equal(live.calls[0][0], "http://127.0.0.1:8000/media/pricing");
  for (const mode of [undefined, "verification"]) {
    const result = await officialReuse(mode);
    assert.equal(result.reused, true);
    assert.equal(result.calls.length, 0);
  }
  const other = await officialReuse("live", true);
  assert.equal(other.reused, false);
  assert.equal(other.calls.length, 0);
});

test("verification and ordinary reuse without live health do not read pricing", async () => {
  for (const mode of [undefined, "verification"]) {
    let calls = 0;
    await refreshStaleStartupPricing(mode, "http://unused", {}, {}, async () => { calls += 1; });
    assert.equal(calls, 0);
  }
});

test("ordinary live reuse follows the effective opt-out and refreshes only stale data", async () => {
  const live = { live_submit_enabled: true, kie_api_key_configured: true };
  for (const flag of [undefined, "1", "true", "yes", "on", "false", "0", "no", "off"]) {
    const calls = [], warnings = [];
    await refreshStaleStartupPricing(undefined, "http://127.0.0.1:8000",
      { MEDIA_PRICING_REFRESH_ON_STARTUP: flag }, live,
      async (url, options) => {
        calls.push(options.method);
        return { ok: true, json: async () => ({ is_stale: options.method === "GET" }) };
      }, warning => warnings.push(warning));
    assert.deepEqual(calls, ["false", "0", "no", "off"].includes(flag) ? [] : ["GET", "POST"]);
    assert.deepEqual(warnings, []);
  }
});

test("ordinary offline or unverified live health never requests pricing", async () => {
  for (const health of [{}, { live_submit_enabled: false }, { live_submit_enabled: true }]) {
    let calls = 0;
    await refreshStaleStartupPricing(undefined, "http://127.0.0.1:8000", {}, health,
      async () => { calls += 1; });
    assert.equal(calls, 0);
  }
});

test("pricing credentials are never sent to non-loopback hosts or redirects", async () => {
  for (const url of ["https://untrusted.example", "http://127.0.0.1.untrusted.example", "file:///tmp/pricing"]) {
    let calls = 0;
    const warnings = [];
    await refreshStaleStartupPricing("live", url, { MEDIA_STUDIO_CONTROL_API_TOKEN: "private-test" }, {},
      async () => { calls += 1; }, warning => warnings.push(warning));
    assert.equal(calls, 0);
    assert.equal(warnings.length, 1);
    assert.ok(!warnings[0].includes("private-test"));
  }
});

test("ordinary launcher wiring checks verified live pricing and preserves opt-outs", async () => {
  const allowed = await officialReuse(undefined, false, true);
  assert.equal(allowed.reused, true);
  assert.equal(allowed.calls.length, 1);
  for (const flag of ["false", "0"]) {
    const optedOut = await officialReuse(undefined, false, true, flag);
    assert.equal(optedOut.reused, true);
    assert.equal(optedOut.calls.length, 0);
  }
});

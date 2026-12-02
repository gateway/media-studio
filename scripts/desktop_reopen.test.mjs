import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { startupModeEnv, startupModeIssue } from "./studio_startup_mode.mjs";

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  test(`launcher ${signal} stops its owned children and clears PID files`, async () => {
    const handlers = new Map();
    const killed = [];
    const removed = [];
    const exits = [];
    const children = [];
    const paths = {
      apiPidFile: "api.pid", webPidFile: "web.pid", launcherPidFile: "launcher.pid",
      apiLog: "api.log", webLog: "web.log", dataRoot: "data",
    };
    const context = createContext({
      process: {
        platform: "darwin", pid: 100,
        on: (name, handler) => handlers.set(name, handler),
        kill: (pid, name) => killed.push([pid, name]),
        exit: code => exits.push(code),
      },
      console: { log() {}, error() {} },
      path, mediaRoot: "/isolated-studio", AbortController,
      runtimePaths: () => paths, runtimeAccessHost: host => host,
      npmInvocation: args => ({ command: "fake-npm", args }),
      spawn: () => {
        const child = Object.assign(new EventEmitter(), {
          pid: 101 + children.length,
          stdout: new EventEmitter(), stderr: new EventEmitter(),
        });
        children.push(child);
        return child;
      },
      spawnSync: () => ({ status: 1 }),
      createWriteStream: () => ({ write() {}, end() {} }),
      writeFileSync() {}, rmSync: file => removed.push(file),
      fetch: async () => ({ ok: true }),
      setTimeout: () => ({ unref() {} }), clearTimeout() {},
    });
    // Evaluate the real launcher definitions without imports or main: every
    // process, file and network boundary above is a test double.
    const source = readFileSync(new URL("./run_studio.mjs", import.meta.url), "utf8");
    runInContext(source.slice(source.indexOf("const children ="), source.indexOf("\nmain().catch")), context);
    await context.launchStudio({
      env: {}, apiHost: "127.0.0.1", apiPort: "18000",
      webHost: "127.0.0.1", webPort: "13000", controlApiBaseUrl: "http://127.0.0.1:18000",
    }, { production: true }, "session.json", "http://127.0.0.1:18000/health");
    assert.equal(children.length, 2);
    removed.length = 0; // Exclude the normal log reset before startup.
    assert.equal(typeof handlers.get(signal), "function");
    handlers.get(signal)();
    handlers.get(signal)();
    assert.deepEqual(killed, [[101, "SIGTERM"], [102, "SIGTERM"]]);
    assert.deepEqual(removed, [paths.apiPidFile, paths.webPidFile, paths.launcherPidFile]);
    assert.deepEqual(exits, [0]);
  });
}

function reopenArgs(port, mode, forceOtherPort) {
  const args = [
    new URL("./run_studio.mjs", import.meta.url).pathname,
    "--production",
    "--no-open",
  ];
  if (mode) args.push("--startup-mode", mode);
  if (forceOtherPort)
    args.push("--api-port", port === 18089 ? "18090" : "18089");
  return args;
}

async function probeReopen({
  recorded,
  mode,
  forceOtherPort,
  health = {},
  webHealth = health,
}) {
  const data = mkdtempSync(path.join(os.tmpdir(), "studio-reopen-"));
  const server = createServer((req, res) => {
    if (req.url === "/health")
      res.end(JSON.stringify({ install_id: "desktop-test", ...health }));
    else if (req.url === "/api/control/health")
      res.end(JSON.stringify({ install_id: "desktop-test", ...webHealth }));
    else if (req.url === "/icon.svg") res.end("icon");
    else {
      res.statusCode = 404;
      res.end();
    }
  });
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    if (recorded) {
      mkdirSync(path.join(data, "runtime"));
      writeFileSync(
        path.join(data, "runtime/media-studio-session.json"),
        JSON.stringify({
          pid: process.pid,
          installId: "desktop-test",
          apiHost: "127.0.0.1",
          webHost: "127.0.0.1",
          apiPort: port,
          webPort: port,
        }),
      );
    }
    const args = reopenArgs(port, mode, forceOtherPort);
    const child = spawn(process.execPath, args, {
      env: {
        ...process.env,
        MEDIA_STUDIO_DATA_ROOT: data,
        MEDIA_STUDIO_INSTALL_ID: "desktop-test",
        KIE_ROOT: path.join(data, "never-exists"), // Prevents the test process from starting any real service.
        MEDIA_STUDIO_API_HOST: "127.0.0.1",
        MEDIA_STUDIO_WEB_HOST: "127.0.0.1",
        MEDIA_STUDIO_API_PORT: recorded ? "18089" : String(port),
        MEDIA_STUDIO_WEB_PORT: recorded ? "13009" : String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    const exit = await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });
    return { exit, output, port };
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(data, { recursive: true, force: true });
  }
}

test("reopening a live install uses its recorded ports without starting another runtime", async () => {
  const { exit, output, port } = await probeReopen({ recorded: true });
  assert.equal(exit, 0, output);
  assert.match(
    output,
    new RegExp(`already running: http://127.0.0.1:${port}/studio`),
  );
});

for (const recorded of [true, false]) {
  const route = recorded ? "recorded session" : "occupied ports";
  test(`${route} refuses to reuse live submission with an inactive worker`, async () => {
    const { exit, output } = await probeReopen({
      recorded,
      mode: "live",
      health: {
        live_submit_enabled: true,
        kie_api_key_configured: true,
        runner_active: false,
      },
    });
    assert.equal(exit, 1, output);
    assert.match(
      output,
      /does not match live mode: Expected the media worker to be active/,
    );
    assert.doesNotMatch(output, /already running:|Starting Media Studio/);
  });

  test(`${route} can reuse a matching verification instance`, async () => {
    const { exit, output } = await probeReopen({
      recorded,
      mode: "verification",
      health: { live_submit_enabled: false, runner_active: false },
    });
    assert.equal(exit, 0, output);
    assert.match(
      output,
      /Startup mode: verification \(submission and worker verified from API health\)/,
    );
  });
}

test("explicit mode does not start another API when a recorded session uses different ports", async () => {
  const { exit, output } = await probeReopen({
    recorded: true,
    mode: "live",
    forceOtherPort: true,
  });
  assert.equal(exit, 1, output);
  assert.match(output, /A live launcher is recorded for this installation/);
  assert.doesNotMatch(output, /already running:|Starting Media Studio/);
});

test("verification reuse rejects a web app that points to live processing", async () => {
  const { exit, output } = await probeReopen({
    recorded: true,
    mode: "verification",
    health: { live_submit_enabled: false, runner_active: false },
    webHealth: { live_submit_enabled: true, runner_active: true },
  });
  assert.equal(exit, 1, output);
  assert.match(output, /running web app does not reach verification mode/);
  assert.doesNotMatch(output, /already running:|Starting Media Studio/);
});

test("explicit modes keep recovery off and a plain launch adds no overrides", () => {
  assert.deepEqual(startupModeEnv(undefined), {});
  for (const [mode, active] of [
    ["verification", "0"],
    ["live", "1"],
  ]) {
    const env = startupModeEnv(mode);
    assert.equal(env.MEDIA_ENABLE_LIVE_SUBMIT, active);
    assert.equal(env.MEDIA_BACKGROUND_POLL_ENABLED, active);
    assert.equal(env.MEDIA_STARTUP_RECOVERY_ENABLED, "0");
  }
});

test("mode readiness requires a stopped verification worker or a fresh live heartbeat", () => {
  assert.match(
    startupModeIssue("verification", {
      live_submit_enabled: false,
      runner_active: true,
    }),
    /inactive/,
  );
  const live = {
    live_submit_enabled: true,
    runner_active: true,
    kie_api_key_configured: true,
    queue_enabled: true,
    runner_health: "healthy",
    heartbeat_age_seconds: 2,
    heartbeat_max_age_seconds: 18,
  };
  assert.equal(startupModeIssue("live", live), null);
  assert.match(
    startupModeIssue("live", { ...live, heartbeat_age_seconds: null }),
    /heartbeat/,
  );
  assert.match(
    startupModeIssue("live", { ...live, heartbeat_age_seconds: 19 }),
    /heartbeat/,
  );
  assert.match(
    startupModeIssue("live", { ...live, queue_enabled: false }),
    /paused/,
  );
});

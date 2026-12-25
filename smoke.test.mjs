import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
test("private persistent inbox", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inbox-")),
    pw = randomUUID().slice(0, 10);
  const headers = { "X-Run-Notebook": "1" };
  const login = (url, password) =>
    fetch(url + "/login", {
      method: "POST",
      headers: { origin: "https://custom-tuner.up.railway.app" },
      redirect: "manual",
      body: new URLSearchParams({ password }),
    });
  async function signIn(url) {
    const r = await login(url, pw);
    assert.equal(r.status, 303);
    const cookie = r.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/);
    headers.cookie = cookie.split(";")[0];
  }
  const csv = "Offset,RPM\n0,1000\n1,1100";
  let child;
  async function start() {
    child = spawn(process.execPath, ["server.mjs"], {
      env: { RAILWAY_VOLUME_MOUNT_PATH: dir, INBOX_PASSWORD: pw, PORT: "0" },
    });
    const [data] = await once(child.stdout, "data");
    return "http://127.0.0.1:" + String(data).trim();
  }
  async function stop() {
    if (child?.exitCode === null && !child.killed) {
      child.kill();
      await once(child, "exit");
    }
  }
  try {
    let url = await start();
    assert.equal((await fetch(url + "/health")).status, 200);
    assert.equal((await fetch(url + "/ready")).status, 200);
    assert.equal((await fetch(url + "/inbox")).status, 401);
    const publicPage = await (await fetch(url)).text();
    assert.match(publicPage, /href="\/portal"/);
    assert.doesNotMatch(publicPage, /name=password|Run files/);
    assert.equal((await fetch(url + "/tuning/inbox")).status, 401);
    const page = await fetch(url + "/portal");
    assert.equal(page.headers.has("www-authenticate"), false);
    assert.match(await page.text(), /name=password/);
    await signIn(url);
    assert.equal(
      (
        await fetch(url + "/inbox", {
          headers: { cookie: headers.cookie },
        })
      ).status,
      403,
    );
    assert.match(
      await (await fetch(url + "/portal", { headers })).text(),
      /Run files/,
    );
    const body = {
      type: "revision",
      data: {
        title: "Example",
        parent: "Original",
        notes: "Test drive",
        drive: "test.csv",
        current: "yes",
      },
    };
    assert.equal(
      (
        await fetch(url + "/garage", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      ).status,
      201,
    );
    const snapshot = await (await fetch(url + "/garage", { headers })).json();
    assert.equal(snapshot.installed, "Example");
    assert.equal(snapshot.history[0].data.drive, "test.csv");
    const saveNote = async (type, data) =>
      (
        await fetch(url + "/garage", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ type, data }),
        })
      ).status;
    const observation = {
      title: "No visible smoke",
      drive: "test.csv",
      notes: "example",
      seconds: 0,
      readings: [],
    };
    assert.equal(
      await saveNote("observation", { ...observation, seconds: -1 }),
      400,
    );
    assert.equal(await saveNote("observation", observation), 201);
    const comparison = {
      title: "Test",
      parent: "original",
      drive: "test.csv",
      tune: "test.hpt",
      notes: "example",
      cells: [[1000, 1, 20, 20.1]],
    };
    assert.equal(await saveNote("comparison", comparison), 201);
    const saved = await (await fetch(url + "/garage", { headers })).json();
    assert.deepEqual(saved.comparison, comparison);
    assert.deepEqual(saved.history[1].data, observation);
    assert.equal(saved.installed, "Example");
    assert.equal((await fetch(url + "/garage")).status, 401);
    const put = (name) =>
      fetch(url + "/inbox/" + name, { method: "POST", headers, body: csv });
    assert.equal((await put("test.csv")).status, 201);
    assert.equal((await put("test.csv")).status, 409);
    assert.equal((await put("..%2Ftest.csv")).status, 400);
    await fetch(url + "/logout", {
      method: "POST",
      headers: { ...headers, origin: "https://custom-tuner.up.railway.app" },
      redirect: "manual",
    });
    assert.equal((await fetch(url + "/inbox", { headers })).status, 401);
    for (let i = 0; i < 10; i++)
      assert.equal((await login(url, "incorrect")).status, 401);
    const blocked = await login(url, "incorrect");
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    await stop();
    url = await start();
    await signIn(url);
    assert.equal(
      (await (await fetch(url + "/inbox", { headers })).json())[0].name,
      "test.csv",
    );
    assert.equal(
      await (await fetch(url + "/inbox/test.csv", { headers })).text(),
      csv,
    );
  } finally {
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
});

for (const [name, env, reason] of [
  [
    "no password",
    { RAILWAY_VOLUME_MOUNT_PATH: tmpdir() },
    "Set INBOX_PASSWORD",
  ],
  ["no volume", { INBOX_PASSWORD: randomUUID() }, "RAILWAY_VOLUME_MOUNT_PATH"],
  [
    "invalid mount",
    {
      INBOX_PASSWORD: randomUUID(),
      RAILWAY_VOLUME_MOUNT_PATH: join(tmpdir(), randomUUID()),
    },
    "ENOENT",
  ],
])
  test("locked setup mode with " + name, async () => {
    const child = spawn(process.execPath, ["server.mjs"], {
      env: { ...env, PORT: "0" },
    });
    let logs = "";
    child.stderr.on("data", (chunk) => (logs += chunk));
    try {
      const [port] = await once(child.stdout, "data");
      const url = "http://127.0.0.1:" + String(port).trim();
      assert.equal(
        await (await fetch(url + "/health")).text(),
        "setup required",
      );
      for (const path of ["/ready", "/", "/inbox"])
        assert.equal((await fetch(url + path)).status, 503);
      assert.equal(
        (await fetch(url + "/inbox/log.csv", { method: "POST", body: "test" }))
          .status,
        503,
      );
      assert.ok(logs.includes(reason));
      if (env.INBOX_PASSWORD) assert.ok(!logs.includes(env.INBOX_PASSWORD));
    } finally {
      child.kill();
      await once(child, "exit");
    }
  });

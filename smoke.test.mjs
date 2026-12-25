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
  const headers = {
    authorization: "Basic " + Buffer.from("truck:" + pw).toString("base64"),
    "X-Run-Notebook": "1",
  };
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
    assert.equal(
      (
        await fetch(url + "/inbox", {
          headers: { authorization: headers.authorization },
        })
      ).status,
      403,
    );
    assert.match(await (await fetch(url, { headers })).text(), /Private inbox/);
    const put = (name) =>
      fetch(url + "/inbox/" + name, { method: "POST", headers, body: csv });
    assert.equal((await put("test.csv")).status, 201);
    assert.equal((await put("test.csv")).status, 409);
    assert.equal((await put("..%2Ftest.csv")).status, 400);
    const wrong = {
      headers: {
        authorization:
          "Basic " + Buffer.from("truck:incorrect").toString("base64"),
      },
    };
    for (let i = 0; i < 10; i++)
      assert.equal((await fetch(url, wrong)).status, 401);
    const blocked = await fetch(url, wrong);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    await stop();
    url = await start();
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

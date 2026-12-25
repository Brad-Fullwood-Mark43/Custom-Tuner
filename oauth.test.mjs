import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
test("ChatGPT registration, consent, PKCE, tools, refresh and revocation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oauth-")),
    pw = randomUUID();
  const child = spawn(process.execPath, ["server.mjs"], {
    env: { RAILWAY_VOLUME_MOUNT_PATH: dir, INBOX_PASSWORD: pw, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    const [port] = await once(child.stdout, "data");
    const base = "http://127.0.0.1:" + String(port).trim();
    const origin = "https://custom-tuner.up.railway.app",
      resource = origin + "/mcp";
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
    const redirect_uri = "https://chatgpt.com/connector/oauth/example_test";
    const register = (uri) =>
      fetch(base + "/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          redirect_uris: [uri],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
        }),
      });
    assert.equal(
      (await fetch(base + "/mcp", { method: "POST", headers })).status,
      401,
    );
    assert.equal(
      (await fetch(base + "/.well-known/oauth-protected-resource/mcp")).status,
      200,
    );
    assert.equal((await register("https://example.com")).status, 400);
    const { client_id } = await (await register(redirect_uri)).json();
    assert.ok(client_id);
    const code_verifier = randomUUID() + randomUUID(),
      code_challenge = createHash("sha256")
        .update(code_verifier)
        .digest("base64url");
    const auth =
      base +
      "/authorize?" +
      new URLSearchParams({
        client_id,
        redirect_uri,
        resource,
        response_type: "code",
        scope: "notebook.read offline_access",
        state: "test-state",
        code_challenge,
        code_challenge_method: "S256",
      });
    assert.match(await (await fetch(auth)).text(), /name=password/);
    await signIn(base);
    const page = await (
      await fetch(auth, { headers, redirect: "manual" })
    ).text();
    const nonce = page.match(/name=nonce value="([^"]+)"/)?.[1];
    assert.ok(nonce, page.slice(0, 150));
    const res = await fetch(base + "/consent", {
      method: "POST",
      body: new URLSearchParams({ nonce }),
      headers: { ...headers, origin },
      redirect: "manual",
    });
    assert.equal(res.status, 303);
    const code = new URL(res.headers.get("location")).searchParams.get("code");
    const exchange = (args) =>
      fetch(base + "/token", {
        method: "POST",
        body: new URLSearchParams({ client_id, resource, ...args }),
      });
    const args = {
      grant_type: "authorization_code",
      code,
      redirect_uri,
      code_verifier,
    };
    const pair = await (await exchange(args)).json();
    assert.ok(pair.access_token, pair.error_description);
    assert.equal((await exchange(args)).status, 400);
    const { access_token } = await (
      await exchange({
        grant_type: "refresh_token",
        refresh_token: pair.refresh_token,
      })
    ).json();
    assert.ok(access_token);
    const bearer = { authorization: "Bearer " + access_token };
    assert.equal(
      (await fetch(base + "/garage", { headers: bearer })).status,
      401,
    );
    const csv =
      "Time,Engine RPM,Accelerator Pedal,Boost\ns,rpm,%,psi\n0,1100,35,10\n1,1100,35,11\n2,1100,35,12";
    await fetch(base + "/inbox/example.csv", {
      method: "POST",
      headers,
      body: csv,
    });
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
        requestInit: { headers: bearer },
      }),
    );
    const { tools } = await client.listTools();
    assert.equal(tools.length, 6);
    assert.ok(tools.every((t) => t.annotations.readOnlyHint));
    const result = await client.callTool({
      name: "analyze_log",
      arguments: { file: "example.csv" },
    });
    assert.equal(JSON.parse(result.content[0].text).metrics.boost.mean, 11);
    const blocked = await client.callTool({
      name: "analyze_log",
      arguments: { file: "../example.csv" },
    });
    assert.equal(blocked.isError, true);
    await client.close();
    await fetch(base + "/garage/revoke", { method: "POST", headers });
    assert.equal(
      (await fetch(base + "/mcp", { method: "POST", headers: bearer })).status,
      401,
    );
  } finally {
    child.kill();
    await once(child, "exit");
    await rm(dir, { recursive: true, force: true });
  }
});

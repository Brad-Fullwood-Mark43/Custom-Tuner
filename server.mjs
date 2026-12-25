import { bridge } from "./bridge.mjs";
import http from "node:http";
import { randomUUID, timingSafeEqual, createHash } from "node:crypto";
import {
  readFile,
  writeFile,
  readdir,
  stat,
  link,
  unlink,
} from "node:fs/promises";
import { join } from "node:path";
const {
  INBOX_PASSWORD: pw,
  RAILWAY_VOLUME_MOUNT_PATH: dir,
  PORT = 3000,
} = process.env;
const issues = [];
if (!pw) issues.push("Set INBOX_PASSWORD in the Railway service variables.");
if (!dir)
  issues.push(
    "Attach a persistent Railway volume at /data. RAILWAY_VOLUME_MOUNT_PATH is missing.",
  );
else {
  const probe = join(dir, ".probe-" + randomUUID());
  try {
    await writeFile(probe, "", { flag: "wx", mode: 0o600 });
    await unlink(probe);
  } catch (err) {
    issues.push("Check volume mount and write permissions (" + err.code + ").");
  }
}
if (issues.length)
  console.error("SETUP REQUIRED. Inbox locked. " + issues.join(" "));
else console.error("Run Notebook ready. Storage write check passed.");
const source = async (name) => readFile(new URL(name, import.meta.url), "utf8");
const parser =
  (await source("node_modules/papaparse/papaparse.min.js")) +
  "\n/*" +
  (await source("node_modules/papaparse/LICENSE")) +
  "*/";
const engineCode = await source("engine.cjs"),
  workbench = await source("workbench.js");
const page = (await source("index.html"))
  .replace("/*PAPAPARSE*/", () => parser)
  .replace("/*ENGINE*/", () => engineCode)
  .replace("/*WORKBENCH*/", () => workbench);
const guide = await source("docs/analysis.md");
const hash = (x) => createHash("sha256").update(x).digest();
const auth = hash("Basic " + Buffer.from("truck:" + pw).toString("base64"));
const limit = 64 * 1024 * 1024;
const valid = (n) =>
  /^[a-z0-9][a-z0-9_. ()-]{0,119}\.(csv|tsv|txt|hpl|hpt)$/i.test(n);
// Single-user inbox. Cap failed guesses across all sources without trusting proxy headers.
const assistant = issues.length ? null : bridge(dir, valid);
const failures = [];
const windowMs = 60_000;
let active = 0;
const server = http.createServer(async (req, res) => {
  const send = (code, data = "", type = "text/plain") => {
    res.writeHead(code, { "Content-Type": type });
    res.end(data);
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  try {
    if (req.url === "/health")
      return send(200, issues.length ? "setup required" : "ok");
    if (issues.length)
      return send(
        503,
        "Run Notebook is locked pending configuration. Check Railway deployment logs for SETUP REQUIRED.",
      );
    if (req.url === "/ready") return send(200, "ready");
    const route = req.url.split("?")[0];
    if (
      ["/mcp", "/register", "/token", "/revoke"].includes(route) ||
      route.startsWith("/.well-known/")
    )
      return assistant(req, res);
    const challenge = () => {
      res.setHeader("WWW-Authenticate", 'Basic realm="3500"');
      return send(401);
    };
    const supplied = req.headers.authorization;
    if (!supplied) return challenge();
    const now = Date.now();
    while (failures.length && failures[0] <= now - windowMs) failures.shift();
    if (failures.length >= 10) {
      res.setHeader(
        "Retry-After",
        String(Math.ceil((failures[0] + windowMs - now) / 1000)),
      );
      return send(429, "Too many failed sign-ins. Wait a minute and retry.");
    }
    if (!timingSafeEqual(auth, hash(supplied))) {
      failures.push(now);
      return challenge();
    }
    if (
      route === "/authorize" ||
      route === "/consent" ||
      route === "/garage" ||
      route === "/garage/revoke"
    )
      return assistant(req, res);
    if (route === "/guide") return send(200, guide);
    if (route === "/" && req.method === "GET")
      return send(200, page, "text/html; charset=utf-8");
    if (!req.headers["x-run-notebook"] || !req.url.startsWith("/inbox"))
      return send(403);
    if (req.url === "/inbox" && req.method === "GET") {
      let rows = await Promise.all(
        (await readdir(dir)).filter(valid).map(async (name) => {
          let s = await stat(join(dir, name));
          return { name, size: s.size, date: s.mtimeMs };
        }),
      );
      return send(
        200,
        JSON.stringify(rows.sort((a, b) => b.date - a.date)),
        "application/json",
      );
    }
    if (!req.url.startsWith("/inbox/")) return send(404);
    let name = decodeURIComponent(req.url.slice(7));
    if (!valid(name))
      return send(
        400,
        "Use a simple filename ending in csv, tsv, txt, hpl or hpt.",
      );
    let path = join(dir, name);
    if (req.method === "GET") {
      res.setHeader("Content-Disposition", "attachment");
      return send(200, await readFile(path), "application/octet-stream");
    }
    if (req.method !== "POST") return send(405);
    if (active >= 2) return send(429, "Retry after other uploads finish.");
    if (!(
      +req.headers["content-length"] > 0 &&
      +req.headers["content-length"] <= limit
    ))
      return send(413, "File must be between 1 byte and 64 MiB.");
    active++;
    let tmp = join(dir, "." + randomUUID());
    try {
      let parts = [],
        size = 0;
      for await (let part of req) {
        size += part.length;
        if (size > limit) return send(413);
        parts.push(part);
      }
      if (size !== +req.headers["content-length"]) return send(400);
      await writeFile(tmp, Buffer.concat(parts), { flag: "wx", mode: 0o600 });
      await link(tmp, path);
      return send(201, "Saved");
    } finally {
      active--;
      await unlink(tmp).catch(() => {});
    }
  } catch (e) {
    if (!res.headersSent)
      send(
        { ENOENT: 404, EEXIST: 409, ENOSPC: 507 }[e.code] || 500,
        e.code === "EEXIST"
          ? "Name already used. Rename your copy."
          : "File request failed.",
      );
  }
});
server.listen(+PORT, "0.0.0.0", () => console.log(server.address().port));

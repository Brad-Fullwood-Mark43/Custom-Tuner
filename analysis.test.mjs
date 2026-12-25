import test from "node:test";
import assert from "node:assert/strict";
import engine from "./engine.cjs";
export const sample = (pressure = 1100, unit = "psi", ped = 60) =>
  "[Channel Information]\n0,1,2,3,4,5,6,7,8\nOffset,Engine RPM,Accelerator Pedal Position,Actual Fuel Rail Pressure,Desired Fuel Rail Pressure,EGT,Engine Torque,Main Injection Duration,Boost\ns,rpm,%," +
  unit +
  "," +
  unit +
  ",°F,lb-ft,µs,psi\n\n[Channel Data]\n" +
  [0, 1, 2, 3]
    .map((x) => [x, 2000, ped, pressure, 1200, 1120, 500, 1000, 10].join(","))
    .join("\n");
test("units, pulse span, modeled hp and alert counts", () => {
  const r = engine.analyze(engine.parse(sample(), "a"), 50, {
    egt: "1100",
    unit: "F",
  });
  assert.equal(r.metrics.pulseSpan.mean, 12);
  assert.equal(r.metrics.railDeficit.mean, 100);
  assert.equal(r.metrics.absoluteRailError.p95, 100);
  assert.equal(r.metrics.modeledHp.max, 190.4);
  assert.ok(r.warnings.some((w) => w.includes("4 samples")));
  assert.equal(engine.power(50, 2000, "psi"), null);
});
test("unit and pedal mismatches excluded, positive and negative changes preserved", () => {
  const run = (...args) => engine.analyze(engine.parse(sample(...args), "run"));
  const pairs = (b) => engine.compare(run(), b).matches;
  assert.equal(pairs(run(1200)).find((r) => r.field === "rail").delta, 100);
  assert.equal(
    pairs(run(1200)).find((r) => r.field === "railDeficit").delta,
    -100,
  );
  assert.ok(!pairs(run(1200, "kPa")).some((r) => r.field === "rail"));
  assert.equal(pairs(run(1200, "psi", 70)).length, 0);
});
test("blank is missing and ambiguous rail channels are ignored", () => {
  const r = engine.analyze(
    engine.parse(
      sample()
        .replace("Boost", "Fuel Rail Pressure")
        .replaceAll("1120,500", ",500"),
      "blank",
    ),
  );
  assert.equal(r.metrics.egt, undefined);
  assert.equal(r.metrics.rail, undefined);
});

import { deflateRawSync } from "node:zlib";
test("HPL pressure preview reads absolute pressure and rejects truncation", async () => {
  const raw = Buffer.alloc(15);
  raw.writeUInt16LE(1);
  raw.writeUInt32LE(0x10003e8, 2);
  raw.writeDoubleLE(100, 7);
  const compressed = deflateRawSync(raw);
  const head = Buffer.alloc(99);
  head.write("HPT ");
  head.writeUInt16LE(0x960, 4);
  head.write("SS\0\0SYNC", 6);
  head.write("SC", 20);
  head.writeUInt16LE(1, 39);
  head.writeUInt16LE(11, 43);
  head.writeDoubleLE(1, 47);
  head[64] = 3;
  head.write("kPaMET", 65);
  head.write("CDG", 87);
  head.writeUInt32LE(compressed.length, 91);
  head.writeUInt32LE(raw.length, 95);
  const data = Buffer.concat([head, compressed]);
  const log = await engine.readHpl(data, "test.hpl");
  assert.deepEqual(log.rows, [[1, 100 * 0.14503773773]]);
  await assert.rejects(engine.readHpl(data.subarray(0, -1), "test.hpl"));
});

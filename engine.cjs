function makeEngine(Papa) {
  const num = (x) =>
    x == null || !String(x).trim() || !Number.isFinite(+x) ? NaN : +x;
  function parse(t, name) {
    let lines = t.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/),
      di = lines.findIndex((l) => /^\s*\[Channel Data\]/i.test(l)),
      ci = lines.findIndex((l) => /^\s*\[Channel Information\]/i.test(l)),
      hi =
        di < 0
          ? lines.findIndex((l) => l.trim())
          : lines.findIndex(
              (l, i) =>
                i > ci && i < di && /(offset|time|rpm|engine speed)/i.test(l),
            );
    if (hi < 0)
      throw Error(
        "Cannot locate channel header. Export a CSV with channel names.",
      );
    let sep = [",", "\t", ";"].sort(
        (a, b) => lines[hi].split(b).length - lines[hi].split(a).length,
      )[0],
      read = (s) =>
        Papa.parse(s, { delimiter: sep, skipEmptyLines: "greedy" }).data,
      h = read(lines[hi])[0].map((x) => x.trim()),
      raw = read(lines.slice(di < 0 ? hi + 1 : di + 1).join("\n")),
      u =
        di > hi
          ? read(lines.slice(hi + 1, di).join("\n"))[0] || []
          : raw.length && raw[0].every((x) => !isFinite(num(x)))
            ? raw.shift()
            : [];
    if (h.length > 350 || raw.length * h.length > 4000000)
      throw Error("Select fewer channels or a shorter log.");
    if (h.length < 2) throw Error("Need two or more columns.");
    let count = Object.create(null),
      keys = h.map((v, i) => {
        let k =
          (v || "Field " + (i + 1)) +
          (u[i]?.trim() ? " [" + u[i].trim() + "]" : "");
        count[k] = (count[k] || 0) + 1;
        return k + (count[k] > 1 ? " #" + count[k] : "");
      });
    let rows = raw
      .map((a) => a.map((x) => num(sep === "," ? x : x.replace(",", "."))))
      .filter((a) => a.some(Number.isFinite));
    if (!rows.length) throw Error("No numeric data.");
    let rpm = h.findIndex((x) => /^(engine (rpm|speed)|rpm)\b/i.test(x)),
      ped = h.findIndex(
        (x, i) =>
          /accelerator pedal|accel pedal|^app\b/i.test(x) &&
          keys[i].includes("%"),
      ),
      time = h.findIndex((x) =>
        /^(offset|time|elapsed time|timestamp)\b/i.test(x),
      ),
      factor =
        time < 0
          ? 0
          : /\bms\b/i.test(keys[time])
            ? 0.001
            : /\b(min|minutes)\b/i.test(keys[time])
              ? 60
              : 1;
    const tq = h
      .map((v, i) =>
        channels.torque.test(v) &&
        !/(limit|target|desired|request|error)/i.test(v)
          ? i
          : -1,
      )
      .filter((i) => i >= 0);
    if (
      tq.length === 1 &&
      rpm >= 0 &&
      power(1, 1, unit(keys[tq[0]])) !== null
    ) {
      const idx = h.length;
      h.push("Modeled shaft power");
      keys.push("Modeled shaft power from " + keys[tq[0]] + " [hp]");
      for (const r of rows)
        r[idx] = power(r[tq[0]], r[rpm], unit(keys[tq[0]])) ?? NaN;
    }
    return { rows, h, keys, rpm, ped, time, factor, name };
  }
  const channels = {
    rail: /rail pressure/i,
    desired: /rail pressure/i,
    boost: /\bboost( pressure)?\b/i,
    map: /manifold absolute|^map\b/i,
    drive: /drive pressure|exhaust (back )?pressure/i,
    egt: /\begt\b|exhaust gas temp/i,
    transmission: /trans(mission)?( fluid)? temp/i,
    coolant: /coolant temp/i,
    fuel: /injection quantity|fuel quantity|injected fuel/i,
    timing: /main injection timing|start of injection/i,
    duration: /main injection duration|main (injector )?pulse width/i,
    speed: /vehicle speed/i,
    iat: /intake air temp/i,
    throttle: /^throttle position/i,
    torque: /^(actual |delivered )?engine torque\b/i,
  };
  const round = (v) => (Number.isFinite(v) ? +v.toFixed(3) : null);
  const unit = (k) => k?.match(/\[([^\]]+)\]/)?.[1] || "";
  function stats(v) {
    v = v.filter(Number.isFinite).sort((a, b) => a - b);
    return v.length
      ? {
          n: v.length,
          min: round(v[0]),
          mean: round(v.reduce((a, b) => a + b, 0) / v.length),
          p95: round(v[Math.ceil(v.length * 0.95) - 1]),
          max: round(v.at(-1)),
        }
      : null;
  }
  function power(torque, rpm, u) {
    if (!Number.isFinite(torque) || !(rpm > 0) || !Number.isFinite(rpm))
      return null;
    let key = u.toLowerCase().replace(/[^a-z]/g, "");
    if (["lbft", "ftlb", "lbfft", "ftlbf"].includes(key))
      return (torque * rpm) / 5252.113;
    if (key === "nm") return (torque * rpm) / 7120.909;
    return null;
  }
  function analyze(log, pedal = 0, limits = {}) {
    const { h, keys, rows, rpm, ped } = log,
      warnings = [],
      signals = {},
      metrics = {},
      bins = new Map();
    const demand = /target|command|request|desired|setpoint|set point/i;
    for (let [field, re] of Object.entries(channels)) {
      const found = h
        .map((name, i) =>
          re.test(name) &&
          !/limit|error|voltage|\bratio\b|offset|correction|maximum|minimum/i.test(
            name,
          ) &&
          demand.test(name) === (field === "desired")
            ? i
            : -1,
        )
        .filter((i) => i >= 0);
      if (found.length === 1) signals[field] = found[0];
      if (found.length > 1)
        warnings.push(
          "Ambiguous " +
            field +
            " channels excluded. Select one when exporting.",
        );
    }
    if (rpm >= 0) signals.rpm = rpm;
    if (ped >= 0) signals.pedal = ped;
    const selected = rows.filter((r) => !pedal || r[ped] >= pedal);
    if (!selected.length)
      warnings.push(
        "No rows match pedal filter. Confirm pedal channel and percent units.",
      );
    for (const [f, i] of Object.entries(signals)) {
      let stat = stats(selected.map((r) => r[i]));
      if (stat) metrics[f] = { channel: keys[i], unit: unit(keys[i]), ...stat };
    }
    if (log.native)
      warnings.push(
        "HPL preview uses individual sensor timestamps. Counts vary by channel. Use CSV for synchronized comparisons.",
      );
    if (metrics.speed?.max === 0)
      warnings.push(
        "No movement recorded. Do not use this file for a loaded comparison.",
      );
    if (metrics.throttle && !metrics.pedal)
      warnings.push("SAE throttle position is not a verified pedal reading.");
    const derived = {};
    if (
      metrics.rail &&
      metrics.desired &&
      metrics.rail.unit &&
      metrics.rail.unit === metrics.desired.unit
    ) {
      derived.railDeficit = [
        metrics.rail.unit,
        (r) => r[signals.desired] - r[signals.rail],
      ];
      derived.absoluteRailError = [
        metrics.rail.unit,
        (r) => Math.abs(derived.railDeficit[1](r)),
      ];
    } else
      warnings.push(
        "No paired actual and requested rail channels with identical units.",
      );
    if (metrics.torque && rpm >= 0) {
      derived.modeledHp = [
        "hp",
        (r) => power(r[signals.torque], r[rpm], metrics.torque.unit),
      ];
      warnings.push(
        "ECM torque gives modeled shaft power only. Validate on a dyno.",
      );
    }
    if (metrics.duration && rpm >= 0) {
      let scale = { µs: 1, μs: 1, us: 1, ms: 1000 }[metrics.duration.unit];
      if (scale)
        derived.pulseSpan = [
          "deg",
          (r) => r[signals.duration] * scale * r[rpm] * 0.000006,
        ];
    }
    for (const [f, [u, fn]] of Object.entries(derived)) {
      let stat = stats(selected.map(fn));
      if (stat) metrics[f] = { channel: f, unit: u, ...stat };
    }
    for (let f of ["egt", "transmission"]) {
      const m = metrics[f],
        cap = num(limits[f]);
      if (!m) {
        warnings.push("No unambiguous " + f + " temperature.");
        continue;
      }
      if (!Number.isFinite(cap) || cap <= 0) {
        warnings.push("No documented " + f + " limit configured.");
        continue;
      }
      if (m.unit.replace(/°/g, "").trim().toUpperCase() !== limits.unit) {
        warnings.push(f + " units differ from configured limit.");
        continue;
      }
      let count = selected.filter((r) => r[signals[f]] >= cap).length;
      warnings.push(
        [f, count, "samples at or above", cap, limits.unit].join(" "),
      );
    }
    if (rpm < 0 || ped < 0)
      warnings.push("Matched comparison requires RPM and accelerator pedal %.");
    else
      for (const r of selected) {
        let x = r[rpm],
          y = r[ped];
        if (!(x >= 400 && x <= 6000 && y >= 0 && y <= 100)) continue;
        let key =
          Math.floor(x / 100) * 100 +
          "/" +
          Math.min(90, Math.floor(y / 10) * 10);
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(r);
      }
    let grouped = {};
    for (const [key, set] of bins) {
      let bin = {};
      for (const f of Object.keys(metrics)) {
        const v = set
          .map(derived[f]?.[1] || ((r) => r[signals[f]]))
          .filter(Number.isFinite);
        if (v.length >= 3)
          bin[f] = {
            mean: v.reduce((a, b) => a + b, 0) / v.length,
            n: v.length,
          };
      }
      grouped[key] = bin;
    }
    return {
      name: log.name,
      samples: selected.length,
      metrics,
      warnings,
      grouped,
    };
  }
  function compare(a, b) {
    const matches = [],
      excluded = [];
    for (let [f, m] of Object.entries(a.metrics)) {
      if (["rpm", "pedal"].includes(f) || !b.metrics[f]) continue;
      if (
        !m.unit ||
        m.unit !== b.metrics[f].unit ||
        m.channel !== b.metrics[f].channel ||
        ([
          "absoluteRailError",
          "railDeficit",
          "modeledHp",
          "pulseSpan",
        ].includes(f) &&
          (f === "modeledHp"
            ? ["torque"]
            : f === "pulseSpan"
              ? ["duration"]
              : ["rail", "desired"]
          ).some((k) => a.metrics[k]?.channel !== b.metrics[k]?.channel))
      ) {
        excluded.push(f);
        continue;
      }
      let pairs = Object.entries(a.grouped).filter(
        ([k, v]) => v[f] && b.grouped[k]?.[f],
      );
      if (!pairs.length) continue;
      let avg = (g) =>
        pairs.reduce((s, [k]) => s + g[k][f].mean, 0) / pairs.length;
      let stock = avg(a.grouped),
        run = avg(b.grouped);
      matches.push({
        field: f,
        unit: m.unit,
        bins: pairs.length,
        stock: round(stock),
        run: round(run),
        delta: round(run - stock),
        range: pairs.map(([k]) => k),
      });
    }
    return {
      baseline: a.name,
      run: b.name,
      matches,
      excluded,
      method:
        "Equal weight per shared 100 RPM × 10 pedal-point bin with 3+ observations per signal per file. Range entries are bin starts. Confirm gear, converter and load independently.",
    };
  }
  // Read only the numeric VCM 0x0960 SS layouts validated against paired exports.
  // Preserve asynchronous frames without inventing contemporaneous RPM/pedal samples.
  async function readHpl(data, name) {
    const error = () => {
      throw Error(
        "Unsupported or incomplete HPL. Export a CSV from VCM Scanner.",
      );
    };
    if (data.byteLength < 90 || data.byteLength > 6291456) error();
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const tag = (p, s) =>
      p + s.length <= data.length &&
      [...s].every((x, i) => data[p + i] === x.charCodeAt(0));
    if (
      !tag(0, "HPT ") ||
      v.getUint16(4, true) !== 0x960 ||
      !tag(6, "SS\0\0SYNC") ||
      !tag(20, "SC\0\0")
    )
      error();
    const channels = {
      12: ["Engine RPM (SAE)", "rpm", "rpm", (x) => x],
      11: [
        "Intake Manifold Absolute Pressure (SAE)",
        "kPa",
        "psi",
        (x) => x * 0.14503773773,
      ],
      17: ["Throttle Position (SAE)", "%", "%", (x) => x],
      13: ["Vehicle Speed (SAE)", "km/h", "mph", (x) => x / 1.609344],
      15: ["Intake Air Temp (SAE)", "°C", "°F", (x) => x * 1.8 + 32],
      5: ["Engine Coolant Temp (SAE)", "°C", "°F", (x) => x * 1.8 + 32],
    };
    let count = v.getUint16(39, true),
      p = 41;
    if (count !== 1 && count !== 6) error();
    let ids = new Map(),
      names = ["Offset"],
      units = ["s"];
    for (let n = 0; n < count; n++) {
      let idx = v.getUint16(p, true),
        pid = v.getUint16(p + 2, true),
        spec = channels[pid],
        size = data[p + 23];
      if (
        !spec ||
        ids.has(idx) ||
        names.includes(spec[0]) ||
        v.getFloat64(p + 6, true) !== 1 ||
        v.getFloat64(p + 14, true) !== 0 ||
        new TextDecoder().decode(data.subarray(p + 24, p + 24 + size)) !==
          spec[1]
      )
        error();
      ids.set(idx, { col: n + 1, convert: spec[3] });
      names.push(spec[0]);
      units.push(spec[2]);
      p += 24 + size;
    }
    if (!tag(p, "MET\0")) error();
    p += 19 + v.getUint32(p + 11, true);
    let samples = [],
      seen = [],
      prev = -1,
      total = 0,
      blocks = 0;
    while (p < data.length) {
      if (tag(p, "SS\0\0SYNC")) p += 14;
      if (!tag(p, "CDG\0") || ++blocks > 1024) error();
      let bytes = v.getUint32(p + 4, true),
        length = v.getUint32(p + 8, true);
      p += 12;
      total += length;
      if (!bytes || length < 2 || total > 12000000 || p + bytes > data.length)
        error();
      const stream = new Blob([data.subarray(p, p + bytes)])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      p += bytes;
      let raw = new Uint8Array(length),
        offset = 0;
      const reader = stream.getReader();
      while (true) {
        let { value, done } = await reader.read();
        if (done) break;
        if (value.length + offset > length) {
          await reader.cancel();
          error();
        }
        raw.set(value, offset);
        offset += value.length;
      }
      if (offset !== length) error();
      let block = new DataView(raw.buffer),
        frames = block.getUint16(0, true),
        pos = 2;
      if (samples.length + frames > 125000) error();
      for (let f = 0; f < frames; f++) {
        const header = block.getUint32(pos, true),
          time = header & 0xffffff,
          entries = header >>> 24;
        pos += 4;
        if (time < prev || !entries || entries > count) error();
        prev = time;
        let row = Array(names.length).fill(NaN);
        row[0] = time / 1000;
        for (let j = 0; j < entries; j++) {
          const code = raw[pos++],
            ch = ids.get(code & 127);
          if (!ch || Number.isFinite(row[ch.col])) error();
          if (code < 128) {
            seen[ch.col] = ch.convert(block.getFloat64(pos, true));
            pos += 8;
          }
          if (!Number.isFinite(seen[ch.col])) error();
          row[ch.col] = seen[ch.col];
        }
        samples.push(row);
      }
      if (pos !== length) error();
    }
    if (!samples.length || p !== data.length) error();
    return {
      name,
      rows: samples,
      h: names,
      keys: names.map((x, i) => x + " [" + units[i] + "]"),
      time: 0,
      factor: 1,
      ped: -1,
      rpm: names.indexOf("Engine RPM (SAE)"),
      native: true,
    };
  }
  return { parse, analyze, compare, power, readHpl };
}
if (typeof module !== "undefined")
  module.exports = makeEngine(require("papaparse"));

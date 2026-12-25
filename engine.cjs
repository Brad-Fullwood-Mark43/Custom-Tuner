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
  return { parse, analyze, compare, power };
}
if (typeof module !== "undefined")
  module.exports = makeEngine(require("papaparse"));

let truck = {},
  lastReport = null;
const label = {
  rpm: "Engine speed",
  iat: "Intake temperature",
  throttle: "Throttle position",
  pedal: "Accelerator pedal",
  rail: "Measured rail",
  desired: "Requested rail",
  railDeficit: "Rail deficit",
  absoluteRailError: "Absolute rail error",
  modeledHp: "Modeled shaft power",
  pulseSpan: "Commanded pulse span",
  map: "Manifold absolute",
  boost: "Boost",
  egt: "Exhaust temperature",
  transmission: "Transmission",
  coolant: "Coolant",
  drive: "Exhaust pressure",
  fuel: "Fuel quantity",
  duration: "Pulse duration",
  timing: "Injection timing",
  speed: "Vehicle speed",
  torque: "Engine torque",
};
function refreshLab() {
  if ($("tools").hidden) return;
  const runs = logs.map((l) =>
    l ? engine.analyze(l, num($("ped").value) || 0, truck) : null,
  );
  const pairs =
    runs[0] || (runs[1] && runs[2])
      ? runs
          .slice(runs[0] ? 1 : 2)
          .filter(Boolean)
          .map((b) => engine.compare(runs[0] || runs[1], b))
      : [];
  const active = runs.filter(Boolean);
  lastReport = {
    created: new Date().toISOString(),
    minimumPedal: num($("ped").value) || 0,
    profile: truck,
    runs: active.map(({ grouped, ...run }) => run),
    comparisons: pairs,
  };
  $("downloadReport").disabled = !active.length;
  $("summary").innerHTML = pairs.length
    ? pairs
        .map(
          (p) =>
            "<h3>" +
            esc(p.run) +
            " vs " +
            esc(p.baseline) +
            "</h3>" +
            (p.matches.length
              ? "<div class=scroll>" +
                table(
                  ["Signal", "Shared bins", "Baseline", "Run", "Change"],
                  p.matches.map((m) => [
                    label[m.field] + " (" + m.unit + ")",
                    m.bins,
                    fmt(m.stock),
                    fmt(m.run),
                    fmt(m.delta),
                  ]),
                ) +
                "</div>"
              : "<p class=warn>No qualifying overlap. Check RPM, accelerator %, signal names, units and load range.</p>") +
            (p.excluded.length
              ? "<p>Channel or unit mismatch: " +
                esc(p.excluded.join(", ")) +
                "</p>"
              : ""),
        )
        .join("")
    : "<p class=warn>Load any two runs on Drive Logs, or choose Try demo there.</p>";
  $("report").innerHTML =
    active
      .map(
        (r) =>
          "<h3>" +
          esc(r.name) +
          " · " +
          r.samples +
          " samples</h3><div class=scroll>" +
          table(
            ["Signal", "Mean", "95th", "Peak", "Samples", "Source"],
            Object.entries(r.metrics).map(([k, m]) => [
              label[k] + " " + m.unit,
              fmt(m.mean),
              fmt(m.p95),
              fmt(m.max),
              m.n,
              m.channel,
            ]),
          ) +
          "</div><ul>" +
          r.warnings.map((w) => "<li>" + esc(w) + "</li>").join("") +
          "</ul>",
      )
      .join("") || "No runs loaded.";
}
$("downloadReport").onclick = () => {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(lastReport, null, 2)], {
      type: "application/json",
    }),
  );
  a.download = "4F-Custom-Tuning-report.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
for (let id of ["calcR", "calcT", "calcD"])
  $(id).oninput = () => {
    let r = num($("calcR").value),
      t = num($("calcT").value),
      d = num($("calcD").value);
    $("answers").textContent =
      "Mechanical power " +
      fmt(engine.power(t, r, "lb-ft")) +
      " hp  ·  Crank span " +
      fmt(r > 0 && d >= 0 ? r * d * 0.000006 : null) +
      "°";
  };
async function garage(path = "", data) {
  let res = await fetch("/garage" + path, {
    method: data ? "POST" : "GET",
    headers: { "X-Run-Notebook": "1", "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok)
    throw Error(
      "Could not access saved data. Check your connection and try again.",
    );
  if (!data) return res.json();
}
async function restore() {
  const g = await garage();
  truck = g.profile;
  syncProfile(g);
  if (report4) invalidate();
  for (let [key, v] of Object.entries(truck))
    $("truckForm").elements.namedItem(key).value = v;
  $("history").innerHTML = g.history
    .map(
      (x) =>
        "<details><summary>" +
        esc(x.created) +
        " UTC · " +
        esc(x.data.title || "Profile snapshot") +
        "</summary><div class=pre>" +
        esc(
          x.type === "profile"
            ? Object.entries(x.data)
                .map(([k, v]) => k + " — " + v)
                .join("\n")
            : x.type === "observation"
              ? x.data.drive + " · " + x.data.seconds + " s · " + x.data.notes
              : "Based on " +
                (x.data.parent || "unspecified") +
                "\n" +
                x.data.notes +
                (x.data.drive ? "\nDrive · " + x.data.drive : "") +
                (x.data.current
                  ? "\nConfirmed installed at this revision"
                  : ""),
        ) +
        "</div></details>",
    )
    .join("");
  $("connection").textContent = g.connected
    ? "An assistant grant is active."
    : "No active assistant grant.";
  $("revoke").disabled = !g.connected;
  refreshLab();
}
for (const [id, type, status] of [
  ["truckForm", "profile", "saved"],
  ["revision", "revision", "recorded"],
])
  $(id).onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData($(id)));
    try {
      await garage("", { type, data });
      $(status).textContent = "Saved";
      if (id === "revision") $(id).reset();
      await restore();
    } catch (err) {
      $(status).textContent = err.message;
    }
  };
$("revoke").onclick = async () => {
  try {
    await garage("/revoke", {});
    await restore();
  } catch (err) {
    $("connection").textContent = err.message;
  }
};

fetch("/guide")
  .then((r) => r.text())
  .then((t) => ($("guide").textContent = t))
  .catch(() => ($("guide").textContent = "Guide unavailable"));
$("diff").addEventListener("click", () => {
  const surface = $("surface");
  surface.hidden = !$("cells").innerHTML;
  if (surface.hidden) return;
  const grid = (id) =>
    $(id)
      .value.trim()
      .split(/\r?\n/)
      .map((l) =>
        l
          .split(l.includes("\t") ? "\t" : l.includes(",") ? "," : / +/)
          .map(num),
      );
  const a = grid("left"),
    b = grid("right");
  const ctx = surface.getContext("2d"),
    nr = a.length,
    nc = a[0].length;
  ctx.clearRect(0, 0, 900, 360);
  if (nr > 120 || nc > 120) {
    surface.hidden = true;
    return;
  }
  let z = b.map((r, i) => r.map((x, j) => x - a[i][j])),
    max = Math.max(...z.flat().map(Math.abs)) || 1;
  const xy = (i, j, v) => [
    450 + 385 * (j / nc - i / nr),
    105 + 75 * (i / nr + j / nc) - (v / max) * 85,
  ];
  for (let i = 0; i < nr; i++)
    for (let j = 0; j < nc; j++) {
      const v = z[i][j],
        c = v > 0 ? "#68e4bc" : v < 0 ? "#ffab64" : "#7393a5";
      const x = [
        xy(i, j, v),
        xy(i, j + 1, v),
        xy(i + 1, j + 1, v),
        xy(i + 1, j, v),
      ];
      function face(points, alpha) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = c;
        ctx.strokeStyle = "#15222b";
        ctx.beginPath();
        points.forEach((p) => ctx.lineTo(...p));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      face([x[1], x[2], xy(i + 1, j + 1, 0), xy(i, j + 1, 0)], 0.45);
      face([x[2], x[3], xy(i + 1, j, 0), xy(i + 1, j + 1, 0)], 0.65);
      face(x, 0.95);
    }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#e4edf4";
  ctx.font = "16px system-ui";
  ctx.fillText(
    "Cell deltas   ·   green +   /   orange −   /   gray unchanged   ·   rows ↙   columns ↘",
    10,
    350,
  );
});
let changeList = [];
for (const field of ["left", "right"])
  $(field).oninput = () => {
    $("surface").hidden = true;
    $("cells").replaceChildren();
    $("delta").textContent = "";
    $("exportCells").disabled = true;
  };
$("diff").addEventListener("click", () => {
  $("exportCells").disabled = true;
  if (!$("cells").innerHTML) return;
  const grid = (id) =>
    $(id)
      .value.trim()
      .split(/\r?\n/)
      .map((l) =>
        l
          .split(l.includes("\t") ? "\t" : l.includes(",") ? "," : / +/)
          .map(num),
      );
  const a = grid("left"),
    b = grid("right");
  changeList = [
    ["Row", "Column", "Stock", "Modified", "Delta", "Percent change"],
  ];
  a.forEach((row, i) =>
    row.forEach((x, j) => {
      let y = b[i][j];
      if (x !== y)
        changeList.push([
          i + 1,
          j + 1,
          x,
          y,
          y - x,
          x ? ((y - x) / x) * 100 : "Undefined",
        ]);
    }),
  );
  $("exportCells").disabled = changeList.length < 2;
});
$("exportCells").onclick = () => {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([Papa.unparse(changeList)], { type: "text/csv" }),
  );
  a.download = "Table-changes.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

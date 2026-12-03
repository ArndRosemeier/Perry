// Shots of the port's traffic at given moments (dev server must be running):
//   node scripts/traffic-shots.mjs [url] [outDir] [name ...]
// Each shot first runs the game on to its time (seconds since start), then takes a free-camera
// view ("view": camera and target) or a player view ("at": as in shots.mjs).
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://localhost:5173/";
const out = process.argv[3] ?? "shots/traffic";
const only = process.argv.slice(4);
mkdirSync(out, { recursive: true });
const D = Math.PI / 180;

export const SHOTS = [
  { name: "overview", t: 20, view: [40, 300, 330, 0, 0, -30] },
  { name: "overviewEast", t: 60, view: [200, 160, 120, 90, 0, -60] },
  { name: "start", t: 25, at: [6, 0.05, 118, 180 * D, 180 * D, 0.02, 4.2] },
  { name: "cargo", t: 70, view: [30, 9, 62, 14, 1, 38] },
  { name: "robots", t: 110, view: [22, 3.5, 36, 9, 1, 30] },
  { name: "unload", t: 95, view: [22, 2.2, 34, 17, 1, 41] },
  { name: "robotNear", t: 100, view: [12.5, 1.5, 34.5, 17, 1.0, 40.5] },
  { name: "robotNear2", t: 104, view: [12.5, 1.5, 34.5, 17, 1.0, 40.5] },
  { name: "loader", t: 125, view: [7, 3, 30, 1, 2, 18] },
  { name: "jetCrew", t: 175, view: [-95, 4, -30, -118, 2, -33] },
  { name: "inspector", t: 180, view: [82, 3, 58, 96, 2, 44] },
  { name: "jetLand", t: 22, view: [92, 2, 5, 125, 22, -25] },
  { name: "jetLift", t: 151, view: [92, 2, 5, 125, 22, -25] },
  { name: "pad1", t: 30, view: [80, 14, 10, 125, 10, -25] },
  { name: "pad2", t: 40, view: [-80, 8, -5, -120, 4, -35] },
  { name: "depot", t: 50, view: [80, 10, -105, 70, 3, -140] },
  { name: "platforms", t: 80, view: [-180, 40, -160, -330, 5, -420] },
  // the heavy cruiser: rises 25-61 s, hovers, climbs 69-117 s, gone, falls onto field b 147-195 s, settles
  { name: "shipStand", t: 20, ship: 0, from: [300, 3, -120] },
  { name: "shipDust", t: 33, view: [400, 3, -170, 560, 25, -330] },
  { name: "shipRise", t: 55, ship: 0, from: [6, 2, 118] },
  { name: "shipBurn", t: 74, ship: 0, from: [330, 60, -170] },
  { name: "shipClimb", t: 84, ship: 0, from: [6, 2, 118] },
  { name: "shipClimb2", t: 96, ship: 0, from: [6, 2, 118] },
  { name: "vortex", t: 104, vortex: 0, from: [100, 2, 0], fov: 75 },
  { name: "vortex2", t: 128, vortex: 0, from: [100, 2, 0], fov: 75 },
  { name: "shipFall", t: 178, ship: 0, from: [6, 2, 118] },
  { name: "shipFall2", t: 192, ship: 0, from: [-300, 2, 150] },
  { name: "shipSettle", t: 222, ship: 0, from: [-300, 2, 150] },
  { name: "cruiser", t: 300, ship: 1, from: [250, 2, 330] },
  { name: "gleiter", t: 60, view: [6, 1.7, 100, 120, 95, -200], fov: 70 },
];

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`[${m.type()}]`, m.text().slice(0, 400)); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.goto(`${url}?skip&shots${process.env.PERRY_QUERY ?? ""}`);
await page.waitForFunction(() => !!window.perry, null, { timeout: 300000 });
await page.evaluate(() => window.perry.pause(true));
// the robots load after the game has started
await page.waitForFunction(() => !window.perry.crew || window.perry.crew.robots.length >= 7, null, { timeout: 900000 }).catch(() => console.log("robots not all loaded"));
let now = 0;
const shots = SHOTS.filter((s) => !only.length || only.includes(s.name)).sort((a, b) => a.t - b.t);
for (const s of shots) {
  const info = await page.evaluate(({ s, now }) => {
    const p = window.perry;
    if (s.at) p.teleport(...s.at);
    else p.teleport(6, 0.05, 118, Math.PI);
    const dt = s.t - now;
    if (dt > 0) p.advance(dt, 1 / 30);
    if (s.vortex !== undefined) {
      const q = p.world.traffic.ships[s.vortex].vortexAt;
      p.view(...s.from, q.x, q.y, q.z, s.fov ?? 58);
    } else if (s.ship !== undefined) {
      const q = p.world.traffic.ships[s.ship].position;
      const d = p.world.traffic.ships[s.ship].d;
      p.view(...s.from, q.x, q.y + d / 2, q.z, s.fov ?? 58);
    } else if (s.view) p.view(...s.view, s.fov ?? 58);
    else p.advance(0.05);
    const tr = p.world.traffic;
    return { t: tr.time.toFixed(1), stats: p.stats().calls, vehicles: tr.vehicles.map((v) => `${v.at.id}${v.path ? ">" + v.job?.to.id + "@" + v.s.toFixed(0) + "/" + v.path.length.toFixed(0) : ""}`).join(" "), pads: tr.pads.map((q) => q.t.toFixed(0)).join(",") };
  }, { s, now });
  now = Math.max(now, s.t);
  await page.screenshot({ path: `${out}/${s.name}.png` });
  console.log(s.name, JSON.stringify(info));
}
await browser.close();

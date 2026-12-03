// Screenshots inside the big ship (dev server must be running):
//   node scripts/giant-shots.mjs [url] [outDir] [name ...]
// Views are in the ship's own frame: its axis is Y, its ramp points to +Z.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://localhost:5173/";
const out = process.argv[3] ?? "shots/giant";
const only = process.argv.slice(4);
mkdirSync(out, { recursive: true });

const D = Math.PI / 180;
// name: [x, y, z, bodyYaw, cameraYaw, pitch, distance]
export const VIEWS = {
  approach: [0, 0.35, 150, 180 * D, 180 * D, -0.02, 6],
  ramp: [0, 3, 92, 180 * D, 180 * D, 0.05, 6],
  lock: [0, 12.05, 30, 180 * D, 180 * D, 0.1, 7],
  lockSide: [20, 12.05, 8, 240 * D, 240 * D, 0.15, 7],
  shaftUp: [0, 12.05, 3, 180 * D, 180 * D, -0.9, 3],
  jetsLobby: [0, 87.2, 9, 0, 0, 0.1, 4],
  jets: [0, 87.2, 40, 0, 0, 0.05, 6],
  jetsPad: [18, 87.2, 62, 20 * D, 20 * D, 0.05, 8],
  boatsLobby: [0, 277.7, 12, 30 * D, 30 * D, 0.1, 4],
  boats: [14, 277.7, 30, 30 * D, 30 * D, 0.2, 8],
  boatNear: [80, 277.7, 110, 30 * D, 30 * D, 0.25, 10],
  kalupLobby: [0, 353.9, 9, 0, 0, 0.1, 4],
  kalup: [0, 353.9, 22, 0, 0, -0.3, 6],
  kalupWide: [-30, 353.9, 50, 150 * D, 150 * D, -0.15, 8],
  zentrale: [0, 424.05, -26, 0, 0, 0.0, 6],
  zentralePodium: [0, 424.65, 16, 0, 0, -0.05, 4],
  corridor: [0, 424.05, 40, 0, 0, 0.05, 5],
  engines: [0, 424.05, 306, 20 * D, 20 * D, 0.15, 7],
  engineBay: [56, 424.05, 318, 10 * D, 10 * D, 0.35, 9],
  fighters: [0, 753.95, 30, 0, 0, 0.12, 8],
  destroyers: [30, 753.95, 125, 15 * D, 15 * D, 0.2, 10],
  mess: [0, 773.0, 16, 0, 0, 0.1, 5],
  crewRing: [12.65, 773.0, 34.77, 105 * D, 105 * D, 0.05, 3.5],
  cabin: [8.0, 773.0, 37.66, 12 * D, 12 * D, 0.15, 2.5],
  gun: [0, 811.05, 62, 180 * D, 180 * D, -0.25, 8],
};

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`[${m.type()}]`, m.text().slice(0, 400)); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.goto(`${url}?skip&shots${process.env.PERRY_QUERY ?? ""}`);
await page.waitForFunction(() => !!window.perry, null, { timeout: 300000 });
await page.evaluate(() => window.perry.pause(true));
for (const [name, v] of Object.entries(VIEWS)) {
  if (only.length && !only.includes(name)) continue;
  const state = await page.evaluate((v) => {
    window.perry.local(...v);
    window.perry.advance(2.0);
    window.perry.advance(0.02);
    return { ...window.perry.state(), stats: window.perry.stats() };
  }, v);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify({ place: state.place.name, calls: state.stats.calls, tris: state.stats.triangles, cells: state.stats.cells, cam: state.stats.cameraCell, vis: state.stats.visible }));
}
await browser.close();

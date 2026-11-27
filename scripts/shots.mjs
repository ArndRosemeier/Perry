// Takes screenshots of the running app at named viewpoints (dev server must be running):
//   node scripts/shots.mjs [url] [outDir] [name ...]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

// Playwright may be installed globally (NODE_PATH) rather than in this project.
const { chromium } = createRequire(import.meta.url)("playwright");

const url = process.argv[2] ?? "http://localhost:5173/";
const out = process.argv[3] ?? "shots";
const only = process.argv.slice(4);
mkdirSync(out, { recursive: true });

// name: [x, y, z, bodyYaw, cameraYaw, pitch, distance]
const D = Math.PI / 180;
export const VIEWS = {
  start: [6, 0.05, 118, 180 * D, 180 * D, 0.02, 4.2],
  apron: [3, 0.05, 70, 180 * D, 185 * D, -0.12, 5],
  wide: [40, 0.05, 105, 200 * D, 205 * D, -0.22, 7],
  terminal: [10, 0.05, 100, 0, 5 * D, -0.15, 6],
  ramp: [0, 0.05, 26, 180 * D, 180 * D, -0.18, 4.5],
  rampUp: [0, 2.3, 11, 180 * D, 180 * D, 0.05, 3.5],
  under: [9, 0.05, -6, 300 * D, 300 * D, -0.25, 5],
  jet: [80, 0.05, 70, 150 * D, 160 * D, -0.1, 6],
  deck1: [-3.5, 4.05, -4, 30 * D, 30 * D, 0.15, 4],
  loader: [-2.2, 4.05, 6.2, 210 * D, 230 * D, 0.1, 4],
  deck1b: [0, 4.05, 3.6, 0, 0, 0.1, 3.5],
  hangar: [0.5, 9.05, 6.5, 301 * D, 301 * D, 0.05, 6],
  hangar2: [3, 9.05, 14, 200 * D, 160 * D, 0.05, 6],
  reactor: [-3.76, 19.55, 7.06, 30 * D, 25 * D, 0.12, 5],
  reactorSide: [-8.55, 19.55, 7.7, 60 * D, 70 * D, 0.05, 4.5],
  kalup: [5.35, 19.55, -2.79, 117.5 * D, 117.5 * D, 0.05, 4.5],
  kalupHall: [7.27, 19.55, -3.79, 117.5 * D, 125 * D, 0.1, 4],
  kalupHall2: [4.98, 19.55, -11.46, 150 * D, 130 * D, 0.1, 5],
  life: [-8.93, 19.55, -3.25, 250 * D, 250 * D, 0.08, 4.5],
  zentrale: [0, 28.05, -4.5, 0, 0, 0.1, 4.5],
  zentrale2: [5, 28.05, 3, 250 * D, 250 * D, 0.12, 4.5],
  corridor4: [12.5, 28.05, 0.5, 180 * D, 170 * D, 0.1, 4],
  sickbay: [11, 28.05, -11, 135 * D, 135 * D, 0.1, 4],
  positronik: [-11, 28.05, 11, 315 * D, 315 * D, 0.1, 4],
  firecontrol: [0, 36.55, -4, 0, 20 * D, 0.1, 4],
  mess: [0, 36.55, 12, 0, 0, 0.12, 4],
  transmitter: [12, 36.55, 0, 90 * D, 90 * D, 0.08, 4],
  cabin: [-12.4, 36.55, -6, 244 * D, 244 * D, 0.2, 2.6],
  cabin2: [-14.4, 36.55, -6.6, 65.5 * D, 65.5 * D, 0.15, 2.2],
  dome: [-12, 50.05, 10, 130 * D, 130 * D, -0.12, 6],
  shaft: [0, 4.05, 0.4, 0, 0, -0.5, 3],
  car: [15, 0.05, 31, 234 * D, 234 * D, -0.05, 4],
  bowser: [-12, 0.05, 22, 225 * D, 225 * D, -0.05, 5],
  jetNear: [80, 0.05, 62, 138 * D, 138 * D, -0.05, 6],
  shiftV: [-6.1, 9.05, -2.2, 276 * D, 290 * D, -0.05, 4],
  hangarJet: [3.5, 9.05, 4, 118 * D, 118 * D, 0.05, 5],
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
    window.perry.teleport(...v);
    window.perry.advance(1.2);
    window.perry.advance(0.02);
    return window.perry.state();
  }, v);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(state));
}
await browser.close();

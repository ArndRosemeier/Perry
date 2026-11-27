// Finds z-fighting: renders each view twice with a slightly different near plane. Stable
// surfaces look the same; surfaces that fight over depth change their pattern.
//   node scripts/zfight.mjs [url] [outDir]
// Prints the share of changed pixels per view and writes a mask image for views above the limit.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://localhost:5173/";
const out = process.argv[3] ?? "shots/zfight";
mkdirSync(out, { recursive: true });

const D = Math.PI / 180;
// [name, x, y, z, camera distance]: every place is looked at in several directions
const ONLY = process.argv.slice(4);
const PLACES = [
  ["start", 6, 0.05, 118, 5],
  ["apron", 3, 0.05, 70, 6],
  ["apronEast", 60, 0.05, 60, 8],
  ["apronWest", -70, 0.05, 40, 8],
  ["terminal", 10, 0.05, 128, 6],
  ["farField", 120, 0.05, -60, 10],
  ["ramp", 0, 0.05, 26, 4.5],
  ["rampUp", 0, 2.3, 11, 3.5],
  ["under", 9, 0.05, -6, 5],
  ["deck1", -6, 4.05, -6, 4],
  ["deck1b", 0, 4.05, 3.6, 3.5],
  ["hangar", 3, 9.05, 14, 6],
  ["hangarB", -14, 9.05, -8, 6],
  ["hangarJet", 3.5, 9.05, 4, 5],
  ["hangarShift", -6.1, 9.05, -2.2, 4],
  ["workshop", 9, 9.05, 10, 4],
  ["jetNear", 80, 0.05, 62, 6],
  ["car", 15, 0.05, 31, 4],
  ["bowser", -22, 0.05, 26, 5],
  ["reactor", 0, 19.55, 8.2, 4.5],
  ["kalup", 7, 19.55, -6.5, 4.5],
  ["life", -8, 19.55, -3, 4.5],
  ["engineRing", 0, 19.55, 20, 4.5],
  ["zentrale", 0, 28.05, -4.5, 4.5],
  ["zentraleB", 6, 28.05, 4, 4.5],
  ["corridor4", 12.5, 28.05, 0.5, 4],
  ["sickbay", 13.5, 28.05, -13.5, 3.5],
  ["radio", 13, 28.05, 13, 3.5],
  ["positronik", -13, 28.05, 13, 3.5],
  ["lab", -13, 28.05, -13, 3.5],
  ["firecontrol", 0, 36.55, -4, 4],
  ["corridor5", 10.5, 36.55, 0.5, 4],
  ["mess", 0, 36.55, 14, 4],
  ["transmitter", 14, 36.55, 0, 4],
  ["cabin", -14, 36.55, -6.8, 2.6],
  ["cabinDoor", -11.6, 36.55, -5.3, 2.4],
  ["dome", -12, 50.05, 10, 6],
  ["domeB", 8, 50.05, -8, 6],
  ["shaft", 0, 28.05, 0.2, 3],
];
const LOOKS = [
  [0, 0.08],
  [90, 0.08],
  [180, 0.08],
  [270, 0.08],
  [45, 0.6],
  [225, -0.25],
];
const LIMIT = 0.0015;

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.goto(`${url}?skip&shots&quality=low${process.env.PERRY_QUERY ?? ""}`);
await page.waitForFunction(() => !!window.perry, null, { timeout: 300000 });
await page.evaluate(() => window.perry.pause(true));

let flagged = 0;
for (const [name, x, y, z, dist] of PLACES) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  for (const [yawDeg, pitch] of LOOKS) {
    const r = await page.evaluate(
      ([x, y, z, yaw, pitch, dist]) => {
        const p = window.perry;
        p.teleport(x, y, z, yaw, yaw, pitch, dist);
        p.advance(0.6);
        const gl = document.querySelector("canvas");
        const grab = () => {
          p.advance(0, 1);
          const c = document.createElement("canvas");
          c.width = gl.width;
          c.height = gl.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(gl, 0, 0);
          return ctx.getImageData(0, 0, c.width, c.height);
        };
        const cam = p.camera;
        const near = cam.near;
        const a = grab();
        cam.near = near * 1.25;
        cam.updateProjectionMatrix();
        const b = grab();
        cam.near = near;
        cam.updateProjectionMatrix();
        const again = grab();
        let n = 0;
        let noise = 0;
        const mask = document.createElement("canvas");
        mask.width = a.width;
        mask.height = a.height;
        const mctx = mask.getContext("2d");
        const m = mctx.createImageData(a.width, a.height);
        for (let i = 0; i < a.data.length; i += 4) {
          const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
          const d0 = Math.abs(a.data[i] - again.data[i]) + Math.abs(a.data[i + 1] - again.data[i + 1]) + Math.abs(a.data[i + 2] - again.data[i + 2]);
          if (d0 > 36) noise++;
          const hit = d > 36;
          if (hit) n++;
          m.data[i] = hit ? 255 : a.data[i] >> 2;
          m.data[i + 1] = hit ? 0 : a.data[i + 1] >> 2;
          m.data[i + 2] = hit ? 255 : a.data[i + 2] >> 2;
          m.data[i + 3] = 255;
        }
        mctx.putImageData(m, 0, 0);
        const share = n / (a.width * a.height);
        return { share, noise: noise / (a.width * a.height), mask: share > 0.0015 ? mask.toDataURL("image/png") : null };
      },
      [x, y, z, yawDeg * D, pitch, dist],
    );
    const tag = `${name}_${yawDeg}`;
    const bad = r.share > LIMIT;
    if (bad) {
      flagged++;
      writeFileSync(`${out}/${tag}.png`, Buffer.from(r.mask.split(",")[1], "base64"));
    }
    console.log(`${bad ? "FIGHT" : "ok   "} ${tag.padEnd(18)} ${(r.share * 100).toFixed(3)}%  (repeat noise ${(r.noise * 100).toFixed(3)}%)`);
  }
}
console.log(`${flagged} views flagged`);
await browser.close();
process.exit(flagged ? 1 : 0);

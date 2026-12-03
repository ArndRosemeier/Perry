// Records what the game sounds like on a tour of the port and both ships (dev server must run):
//   node scripts/sound-tour.mjs [url] [out.webm]
// The game is stepped in real time while the audio is recorded off the master bus.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://localhost:5173/";
const out = process.argv[3] ?? "sound-tour.webm";
const D = Math.PI / 180;

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 200, height: 120 } });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.goto(`${url}?skip&noactor&quality=low`);
await page.waitForFunction(() => !!window.perry, null, { timeout: 300000 });
await page.evaluate(() => {
  const p = window.perry;
  p.pause(true);
  p.sound.start();
  const s = p.sound;
  const dest = s.ctx.createMediaStreamDestination();
  s.compressor.connect(dest);
  const rec = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 160000 });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  window.__rec = { rec, chunks };
});

/** Runs the game for `seconds` of real time, stepping it as fast as real time goes. */
async function run(seconds) {
  await page.evaluate(async (sec) => {
    const p = window.perry;
    const t0 = performance.now();
    let last = t0;
    while (performance.now() - t0 < sec * 1000) {
      await new Promise((r) => setTimeout(r, 30));
      const now = performance.now();
      p.advance((now - last) / 1000, 1 / 60);
      last = now;
    }
  }, seconds);
}
const key = (k, down) => (down ? page.keyboard.down(k) : page.keyboard.up(k));
const tp = (...a) => page.evaluate((a) => window.perry.teleport(...a), a);
const local = (...a) => page.evaluate((a) => window.perry.local(...a), a);
const say = (t) => console.log(t);

await page.evaluate(() => window.__rec.rec.start());
say("0 apron: walking toward the Korvette");
await tp(3, 0.05, 60, 180 * D, 180 * D, 0.05, 4);
await key("KeyW", true);
await run(7);
await key("ShiftLeft", true);
await run(3);
await key("ShiftLeft", false);
await key("KeyW", false);
say("10 a Space-Jet comes down on pad 1, opens its ramp");
await tp(92, 0.05, -10, 90 * D, 90 * D, -0.1, 5);
await page.evaluate(() => (window.perry.world.traffic.time = 24));
await run(13);
say("23 Korvette deck 1, into the shaft, up to deck 3");
await tp(0, 4.05, 3.0, 180 * D, 180 * D, 0.05, 4);
await key("KeyW", true);
await run(1.6);
await key("KeyW", false);
await page.keyboard.press("KeyE");
await page.keyboard.press("KeyE");
await run(5);
say("17 engine deck: walking past the reactor and the Kalup converters");
await tp(-6, 19.55, 9.5, 120 * D, 120 * D, 0.1, 4);
await key("KeyW", true);
await run(6);
await key("KeyW", false);
await tp(7.27, 19.55, -3.79, 117.5 * D, 125 * D, 0.1, 4);
await run(4);
say("27 Zentrale");
await tp(0, 28.05, -4.5, 0, 0, 0.1, 4.5);
await run(4);
say("31 transmitter hall");
await tp(14, 36.55, 0, 90 * D, 90 * D, 0.08, 4);
await run(4);
say("35 TERRANIA: Space-Jet hangar, then the express shaft to the Kalup deck");
await page.evaluate(() => window.perry.goto("jets", 20));
await run(4);
await page.evaluate(() => window.perry.goto("jets", 0.5));
await run(0.5);
await page.keyboard.press("Digit3");
await run(9);
say("48 Kalup hall");
await page.evaluate(() => window.perry.goto("kalup", 24));
await run(5);
say("53 Rollkorridor to the engine ring");
await page.evaluate(() => window.perry.goto("zentrale", 40));
await run(1);
await local(0, 424.05, 120, 0, 0, 0.1, 4);
await run(4);
await local(0, 424.05, 290, 0, 0, 0.1, 5);
await run(6);
say("64 back outside under the TERRANIA");
await tp(-300, 0.05, -420, 200 * D, 200 * D, 0.2, 4);
await run(5);
const data = await page.evaluate(async () => {
  const { rec, chunks } = window.__rec;
  await new Promise((r) => { rec.onstop = r; rec.stop(); });
  const b = new Uint8Array(await new Blob(chunks).arrayBuffer());
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
});
writeFileSync(out, Buffer.from(data, "base64"));
console.log("wrote", out);
await browser.close();

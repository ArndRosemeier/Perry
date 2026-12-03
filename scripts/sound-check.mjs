// Checks the soundscape in a headless browser (dev server must be running):
//   node scripts/sound-check.mjs [url]
// Visits places, and prints which ambience beds play and how many sources sound there.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://localhost:5173/";
const D = Math.PI / 180;
const PLACES = {
  apron: (p) => p.teleport(3, 0.05, 70, 180 * D),
  ramp: (p) => p.teleport(0, 2.3, 11, 180 * D),
  deck1: (p) => p.teleport(-3.5, 4.05, -4, 30 * D),
  reactor: (p) => p.teleport(-3.76, 19.55, 7.06, 30 * D),
  kalup: (p) => p.teleport(5.35, 19.55, -2.79, 117.5 * D),
  zentrale: (p) => p.teleport(0, 28.05, -4.5, 0),
  transmitter: (p) => p.teleport(12, 36.55, 0, 90 * D),
  dome: (p) => p.teleport(-12, 50.05, 10, 130 * D),
  giantLock: (p) => p.goto("lock"),
  giantJets: (p) => p.goto("jets", 30),
  giantKalup: (p) => p.goto("kalup", 22),
  giantZentrale: (p) => p.goto("zentrale", 16),
  giantFighters: (p) => p.goto("fighters", 30),
  giantCrew: (p) => p.goto("crew", 12),
  giantGun: (p) => p.goto("gun", 14),
};
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`[${m.type()}]`, m.text().slice(0, 300)); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.goto(`${url}?skip&noactor&quality=low`);
await page.waitForFunction(() => !!window.perry, null, { timeout: 300000 });
await page.evaluate(() => { window.perry.pause(true); window.perry.sound.start(); });
for (const [name, fn] of Object.entries(PLACES)) {
  await page.evaluate(`const D = Math.PI / 180; (${fn.toString()})(window.perry)`);
  // let clips load and fades settle, in real time for the audio clock
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => window.perry.advance(0.1, 0.05));
    await page.waitForTimeout(150);
  }
  const s = await page.evaluate(() => ({ ...window.perry.sound.stats(), space: window.perry.sound.listenerSpace }));
  console.log(name.padEnd(14), s.state, s.space.padEnd(16), `sources ${s.sources} playing ${s.playing}`, s.beds.join(" "));
}
// walk and listen for steps; jump; ride the shaft
await page.evaluate(() => { window.perry.teleport(3, 0.05, 70, Math.PI); window.perry.follow.yaw = Math.PI; window.perry.sound.played.length = 0; });
await page.keyboard.down("KeyW");
await page.evaluate(() => window.perry.advance(3));
await page.keyboard.down("ShiftLeft");
await page.evaluate(() => window.perry.advance(2));
await page.keyboard.up("ShiftLeft");
await page.keyboard.press("Space");
await page.evaluate(() => window.perry.advance(1.5));
await page.keyboard.up("KeyW");
console.log("walk:", await page.evaluate(() => window.perry.sound.played.join(" ")));
await page.evaluate(() => { window.perry.teleport(0, 4.05, 0.4, 0); window.perry.sound.played.length = 0; });
await page.evaluate(() => window.perry.advance(0.5));
await page.keyboard.press("KeyE");
for (let i = 0; i < 8; i++) {
  await page.evaluate(() => window.perry.advance(0.5));
  console.log("ride:", await page.evaluate(() => JSON.stringify({ y: window.perry.body.position.y.toFixed(2), v: window.perry.body.velocity.y.toFixed(2), beds: window.perry.sound.stats().beds })));
}
console.log("ride:", await page.evaluate(() => window.perry.sound.played.join(" ")));
await browser.close();

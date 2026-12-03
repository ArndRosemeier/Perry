// Finds z-fighting: surfaces of the whole scene (all cells of the big ship built, instanced
// copies expanded) that lie in the same plane and overlap. Dev server must be running:
//   node scripts/zfight.mjs [url] [maxReports]
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://localhost:5173/";
const maxReports = Number(process.argv[3] ?? 60);
// pairs of the same material are left out unless asked: same colour, nothing shows
const sameToo = process.argv.includes("--same");

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.goto(`${url}?skip&shots&noactor`);
await page.waitForFunction(() => !!window.perry, null, { timeout: 300000 });
await page.evaluate(() => window.perry.pause(true));

const report = await page.evaluate(({ maxReports, sameToo }) => {
  const P = window.perry;
  const THREE = P.THREE;
  P.cells.buildAll();
  P.scene.updateMatrixWorld(true);
  // gather triangles in world space: position (9 floats) and the source's label
  const tris = [];
  const labels = [];
  const labelOf = new Map();
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function addGeometry(geo, matrix, label) {
    const pos = geo.getAttribute("position");
    if (!pos) return;
    let li = labelOf.get(label);
    if (li === undefined) {
      li = labels.length;
      labels.push(label);
      labelOf.set(label, li);
    }
    const idx = geo.index;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(matrix);
      tris.push(v[0].x, v[0].y, v[0].z, v[1].x, v[1].y, v[1].z, v[2].x, v[2].y, v[2].z, li);
    }
  }
  const owner = (o) => {
    const names = [];
    for (let p = o; p && names.length < 3; p = p.parent) if (p.name) names.push(p.name);
    return names.join(" < ");
  };
  P.scene.traverse((o) => {
    if (o.isInstancedMesh) return;
    if (o.userData && o.userData.instanceSet) {
      const set = o.userData.instanceSet;
      for (const mesh of set.levels[0].meshes) {
        const m = new THREE.Matrix4();
        for (const im of set.matrices) {
          m.multiplyMatrices(o.matrixWorld, im);
          addGeometry(mesh.geometry, m, `${mesh.material.name || "?"} @ ${set.object.name}`);
        }
      }
      return;
    }
    if (!o.isMesh || o.isSkinnedMesh) return;
    if (o.name === "sky" || (o.material && o.material.isShaderMaterial && o.material.side === THREE.BackSide && o.geometry.boundingSphere && o.geometry.boundingSphere.radius > 1000)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    addGeometry(o.geometry, o.matrixWorld, `${mats.map((m) => m.name || m.type).join("/")} @ ${owner(o)}`);
  });
  const N = tris.length / 10;
  // bucket by plane: normal (quantised) and distance
  const buckets = new Map();
  const nrm = new Float32Array(N * 4);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const o = i * 10;
    a.set(tris[o], tris[o + 1], tris[o + 2]);
    b.set(tris[o + 3], tris[o + 4], tris[o + 5]);
    c.set(tris[o + 6], tris[o + 7], tris[o + 8]);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const area = n.length() / 2;
    if (area < 1e-4) continue;
    n.normalize();
    const d = n.dot(a);
    nrm[i * 4] = n.x; nrm[i * 4 + 1] = n.y; nrm[i * 4 + 2] = n.z; nrm[i * 4 + 3] = d;
    const key = `${Math.round(n.x * 40)},${Math.round(n.y * 40)},${Math.round(n.z * 40)},${Math.round(d / 0.004)}`;
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push(i);
  }
  // 2D overlap of two coplanar triangles (convex clipping)
  function project(i, ux, uy, uz, wx, wy, wz) {
    const o = i * 10;
    const out = [];
    for (let k = 0; k < 3; k++) {
      const x = tris[o + k * 3], y = tris[o + k * 3 + 1], z = tris[o + k * 3 + 2];
      out.push([x * ux + y * uy + z * uz, x * wx + y * wy + z * wz]);
    }
    // counter-clockwise
    const s = (out[1][0] - out[0][0]) * (out[2][1] - out[0][1]) - (out[1][1] - out[0][1]) * (out[2][0] - out[0][0]);
    if (s < 0) out.reverse();
    return out;
  }
  function clip(poly, p, q) {
    const out = [];
    const side = (r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
      const sc = side(cur), sp = side(prev);
      if (sc >= 0) {
        if (sp < 0) out.push(cross(prev, cur, sp, sc));
        out.push(cur);
      } else if (sp >= 0) out.push(cross(prev, cur, sp, sc));
    }
    return out;
  }
  const cross = (p, q, sp, sq) => {
    const t = sp / (sp - sq);
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  const area2 = (poly) => {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      s += p[0] * q[1] - q[0] * p[1];
    }
    return Math.abs(s) / 2;
  };
  const hits = new Map();
  const inv = P.cells.root.matrixWorld.clone().invert();
  let pairs = 0;
  const keys = [...buckets.keys()];
  for (const key of keys) {
    const [kx, ky, kz, kd] = key.split(",").map(Number);
    const list = [...buckets.get(key), ...(buckets.get(`${kx},${ky},${kz},${kd + 1}`) ?? [])];
    const own = buckets.get(key).length;
    if (list.length < 2) continue;
    // plane axes
    const nx = kx / 40, ny = ky / 40, nz = kz / 40;
    const nn = new THREE.Vector3(nx, ny, nz).normalize();
    const u = Math.abs(nn.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(nn).normalize() : new THREE.Vector3(1, 0, 0).cross(nn).normalize();
    const w = nn.clone().cross(u);
    const P2 = list.map((i) => project(i, u.x, u.y, u.z, w.x, w.y, w.z));
    const box = P2.map((t) => [Math.min(t[0][0], t[1][0], t[2][0]), Math.min(t[0][1], t[1][1], t[2][1]), Math.max(t[0][0], t[1][0], t[2][0]), Math.max(t[0][1], t[1][1], t[2][1])]);
    // sweep along u
    const order = list.map((_, i) => i).sort((p, q) => box[p][0] - box[q][0]);
    const active = [];
    for (const i of order) {
      for (let k = active.length - 1; k >= 0; k--) if (box[active[k]][2] <= box[i][0]) active.splice(k, 1);
      for (const j of active) {
        if (i >= own && j >= own) continue;
        if (box[j][1] >= box[i][3] || box[i][1] >= box[j][3]) continue;
        const ti = list[i], tj = list[j];
        if (Math.abs(nrm[ti * 4 + 3] - nrm[tj * 4 + 3]) > 0.0005) continue;
        if (nrm[ti * 4] * nrm[tj * 4] + nrm[ti * 4 + 1] * nrm[tj * 4 + 1] + nrm[ti * 4 + 2] * nrm[tj * 4 + 2] < 0.9998) continue;
        pairs++;
        let poly = P2[i];
        const t = P2[j];
        for (let e = 0; e < 3 && poly.length; e++) poly = clip(poly, t[e], t[(e + 1) % 3]);
        const ar = poly.length > 2 ? area2(poly) : 0;
        if (ar < 0.002) continue;
        const la = labels[tris[ti * 10 + 9]], lb = labels[tris[tj * 10 + 9]];
        if (!sameToo && la.split(" @ ")[0] === lb.split(" @ ")[0]) continue;
        const pair = la < lb ? `${la}  |  ${lb}` : `${lb}  |  ${la}`;
        const o = ti * 10;
        const at = [(tris[o] + tris[o + 3] + tris[o + 6]) / 3, (tris[o + 1] + tris[o + 4] + tris[o + 7]) / 3, (tris[o + 2] + tris[o + 5] + tris[o + 8]) / 3];
        // in the big ship's frame too: radius, angle (deg), height
        const lp = new THREE.Vector3(...at).applyMatrix4(inv);
        const local = [+Math.hypot(lp.x, lp.z).toFixed(1), +((Math.atan2(lp.x, lp.z) * 180) / Math.PI).toFixed(1), +lp.y.toFixed(2)];
        const norm = [nrm[ti * 4], nrm[ti * 4 + 1], nrm[ti * 4 + 2]].map((x) => +x.toFixed(2));
        const group = `${pair.replace(/#\d+/g, "#").replace(/(boats|boat):?\d/g, "$1")} n=${norm.map(Math.round).join(",")}`;
        const h = hits.get(group);
        if (h) {
          h.area += ar;
          h.count++;
        } else hits.set(group, { pair: group, area: ar, count: 1, at: at.map((x) => +x.toFixed(2)), local, tri: [ti, tj].map((t) => Array.from({ length: 9 }, (_, k) => +tris[t * 10 + k].toFixed(2))), norm, gap: +Math.abs(nrm[ti * 4 + 3] - nrm[tj * 4 + 3]).toFixed(4) });
      }
      active.push(i);
    }
  }
  const sorted = [...hits.values()].sort((p, q) => q.area - p.area);
  return { triangles: N, pairs, overlaps: sorted.length, top: sorted.slice(0, maxReports).map((h) => ({ ...h, area: +h.area.toFixed(3) })) };
}, { maxReports, sameToo });

console.log(`triangles ${report.triangles}, candidate pairs ${report.pairs}, overlapping surface pairs ${report.overlaps}`);
const verbose = process.argv.includes("--tris");
for (const h of report.top) {
  console.log(`${String(h.area).padStart(9)} m²  x${h.count}  world ${h.at.join(",")}  ship r,a,y ${h.local.join(",")}  n ${h.norm.join(",")}  gap ${h.gap}  ${h.pair}`);
  if (verbose) console.log(`            ${JSON.stringify(h.tri)}`);
}
await browser.close();

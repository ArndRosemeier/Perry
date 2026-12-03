import * as THREE from "three";
import { type SourceHandle, sound } from "../../engine/audio";
import type { Traffic } from "./index";
import { JET_TIMES } from "./jets";
import type { Robot } from "./robots";

/**
 * What the port's traffic sounds like. The vehicles are drawn instanced, so each moving thing
 * gets a small Object3D here that follows it, and the sound engine follows that. Events (a jet
 * touching down, its ramp, a big ship lifting off) are found by watching each one's state.
 */
export function trafficSounds(traffic: Traffic, robots: () => readonly Robot[]): (dt: number) => void {
  const ear = (p?: THREE.Vector3) => {
    const o = new THREE.Object3D();
    if (p) o.position.copy(p);
    return o;
  };
  const OUT = { space: "outside" } as const;

  // --- ground vehicles: the motor's pitch and level follow the speed
  const cars = traffic.vehicles.map((v) => {
    const kind = v.spec.trailers ? "tug" : v.spec.front > 5 ? "bowser" : "service_car";
    const o = ear(v.position);
    const ref = kind === "bowser" ? 6 : kind === "tug" ? 5 : 4;
    return { v, o, src: sound.attach(o, kind, { ...OUT, ref, volume: 0, doppler: true }) };
  });

  // --- Space-Jets: the field drone while it flies, a thump and hydraulics on the pad
  const jets = traffic.pads.map((p) => {
    const o = ear(p.position);
    return { p, o, last: p.t, hum: sound.attach(o, "jet_hover", { ...OUT, ref: 16, volume: 0, doppler: true, rolloff: 1.2 }) };
  });

  // --- big sphere ships: a roar while they fly, lift-off and touchdown
  const ships = traffic.ships.map((s) => {
    const o = ear(s.position);
    const big = s.d >= 150;
    return { s, o, big, thrust: s.thrust, landing: false, lastY: s.position.y, roar: sound.attach(o, "big_roar", { ...OUT, ref: big ? 160 : 100, volume: 0, doppler: true, rate: big ? 0.72 : 0.85, rolloff: 0.9 }) };
  });

  // --- antigrav platforms on their circuit
  const plats = traffic.platforms.map((pl) => {
    const o = ear(traffic.platformPath.at(pl.s));
    return { pl, o, src: sound.attach(o, "platform_hover", { ...OUT, ref: 5, volume: 0.6 }) };
  });

  // --- Gleiter in the air lanes: made as the lanes first report them
  const gleiter: { o: THREE.Object3D; src: SourceHandle }[] = [];
  const near: number[] = [];

  // --- robots: a servo whirr per step, a clunk when a box goes down
  const bots = new Map<Robot, { last: THREE.Vector3; walked: number; carrying: boolean }>();

  return (dt: number) => {
    for (const c of cars) {
      c.o.position.copy(c.v.position);
      const k = Math.min(1, c.v.speed / c.v.spec.maxSpeed);
      c.src.set({ volume: c.v.hidden ? 0 : 0.25 + 0.75 * k, rate: 0.82 + 0.38 * k });
    }

    const T = JET_TIMES;
    for (const j of jets) {
      const { p } = j;
      j.o.position.copy(p.position);
      // the drone: full in flight, settling as it stands, rising for lift-off
      const flying = p.visible && !p.landed;
      const swell = p.t >= T.lift - 3 && p.t < T.away ? Math.min(1, (p.t - (T.lift - 3)) / 4) : 0;
      j.hum.set({ volume: p.visible ? Math.max(p.lift * 0.9, flying ? 0.7 : 0) : 0, rate: 0.95 + 0.15 * p.lift + 0.2 * swell });
      const crossed = (at: number) => j.last < at && p.t >= at;
      if (crossed(T.touch)) sound.play("jet_land", p.position, { ...OUT, ref: 18, volume: 0.9 });
      if (crossed(T.rampOpen - 4) || crossed(T.rampClosed - 4)) sound.play("ramp_hydraulics", p.position, { ...OUT, ref: 9, volume: 0.7 });
      if (crossed(T.lift - 1)) sound.play("jet_liftoff", p.position, { ...OUT, ref: 22, volume: 1 });
      j.last = p.t;
    }

    for (const sh of ships) {
      const { s } = sh;
      sh.o.position.copy(s.position);
      sh.roar.set({ volume: s.thrust > 0 ? 0.45 + 0.55 * s.thrust : 0 });
      const ref = sh.big ? 170 : 110;
      // (not when it reappears high in the sky to come down)
      if (sh.thrust === 0 && s.thrust > 0 && s.position.y - s.clearance < 30) {
        sound.play("ship_takeoff", s.position, { ...OUT, ref, volume: 1, rate: sh.big ? 0.8 : 0.92 });
        sh.landing = false;
      }
      // on its way down to the field: the touchdown's roar and hiss, once
      const h = s.position.y - s.clearance;
      if (!sh.landing && s.thrust > 0 && h < 45 && s.position.y < sh.lastY - 0.01) {
        sh.landing = true;
        sound.play("ship_landing", s.position, { ...OUT, ref, volume: 1, rate: sh.big ? 0.8 : 0.92 });
      }
      sh.thrust = s.thrust;
      sh.lastY = s.position.y;
    }

    for (const pl of plats) pl.o.position.copy(traffic.platformPath.at(pl.pl.s));

    const air = traffic.air.positions;
    while (gleiter.length < air.length) {
      const o = ear(air[gleiter.length]);
      gleiter.push({ o, src: sound.attach(o, "gleiter", { ...OUT, ref: 35, volume: 0.45, doppler: true, rate: 0.9 + (gleiter.length % 5) * 0.05 }) });
    }
    // only the few nearest are heard; dozens of far ones would only make a wash
    const ears = sound.ears;
    for (let i = 0; i < air.length; i++) {
      gleiter[i]!.o.position.copy(air[i]!);
      near[i] = i;
    }
    near.length = air.length;
    near.sort((a, b) => air[a]!.distanceToSquared(ears) - air[b]!.distanceToSquared(ears));
    near.forEach((i, rank) => gleiter[i]!.src.set({ volume: rank < 4 ? 0.45 : 0 }));

    for (const r of robots()) {
      let b = bots.get(r);
      if (!b) bots.set(r, (b = { last: r.position.clone(), walked: 0, carrying: r.carrying }));
      const near = r.shown && r.position.distanceToSquared(sound.ears) < 260 * 260;
      const d = Math.hypot(r.position.x - b.last.x, r.position.z - b.last.z);
      b.last.copy(r.position);
      if (near && d < 1) {
        b.walked += d;
        if (b.walked > 0.62) {
          b.walked = 0;
          sound.play("servo", r.position, { ...OUT, ref: 2, volume: 0.3, rate: 0.9 + Math.random() * 0.3 });
        }
      }
      if (b.carrying && !r.carrying && near) sound.play("clunk", r.position, { ...OUT, ref: 3, volume: 0.8, rate: 0.9 + Math.random() * 0.2 });
      b.carrying = r.carrying;
    }
    void dt;
  };
}

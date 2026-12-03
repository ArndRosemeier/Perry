"""Turns the generated raw clips into the game's sounds (public/sounds/*.mp3).

    python3 scripts/sounds/build.py <raw dir> [names...]

The raw clips are made with ByteDance Seed Audio through OpenRouter from the prompts in
clips.json (they are kept outside the repo, in the project's files). This script:

- bed:   stereo ambience loop: cut the lead-in, crossfade the end into the start, set the level
- loop:  mono positional loop (a machine, a vehicle): the same, in mono
- shot:  mono one-shot: cut the silence before it, fade its tail, set its peak
- steps: slices single footfalls out of recordings of several steps

Needs ffmpeg and numpy.
"""

import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "sounds")
SR = 44100


def decode(path: str, channels: int) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", str(channels), "-ar", str(SR), "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, channels).copy()


def encode(a: np.ndarray, name: str, bitrate: str) -> None:
    os.makedirs(OUT, exist_ok=True)
    a = np.clip(a, -1, 1).astype(np.float32)
    path = os.path.join(OUT, f"{name}.mp3")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", str(a.shape[1]), "-ar", str(SR), "-i", "-", "-c:a", "libmp3lame", "-b:a", bitrate, path],
        input=a.tobytes(),
        check=True,
    )
    print(f"{name}: {a.shape[0] / SR:.2f} s, {a.shape[1]} ch, {os.path.getsize(path) // 1024} KB")


def rms_db(a: np.ndarray) -> float:
    return 20 * np.log10(np.sqrt(np.mean(a.astype(np.float64) ** 2)) + 1e-12)


def lead_in(a: np.ndarray, th_db: float = -45) -> int:
    """Index of the first sample louder than th_db below the clip's peak."""
    env = np.abs(a).max(axis=1)
    th = env.max() * 10 ** (th_db / 20)
    idx = np.argmax(env > th)
    return int(idx)


def seamless(a: np.ndarray, xfade: float, skip: float, end_cut: float) -> np.ndarray:
    """Loop: drop the start and end, then fold the last `xfade` seconds over the first."""
    a = a[int(skip * SR) : len(a) - int(end_cut * SR)]
    x = int(xfade * SR)
    body = a[: len(a) - x].copy()
    t = np.linspace(0, 1, x, dtype=np.float32)[:, None]
    # equal-power crossfade: the tail fades out over the head fading in
    body[:x] = a[:x] * np.sin(t * np.pi / 2) + a[len(a) - x :] * np.cos(t * np.pi / 2)
    return body


def level(a: np.ndarray, target_db: float) -> np.ndarray:
    a = a * 10 ** ((target_db - rms_db(a)) / 20)
    peak = np.abs(a).max()
    if peak > 0.95:
        a = a * (0.95 / peak)
    return a


def fade_tail(a: np.ndarray, seconds: float) -> np.ndarray:
    n = min(len(a), int(seconds * SR))
    a = a.copy()
    a[len(a) - n :] *= np.linspace(1, 0, n, dtype=np.float32)[:, None] ** 2
    return a


def onsets(a: np.ndarray, gap: float = 0.18, rel: float = 0.2) -> list[int]:
    env = np.abs(a).max(axis=1)
    w = int(0.004 * SR)
    env = np.convolve(env, np.ones(w) / w, mode="same")
    th = env.max() * rel
    out: list[int] = []
    quiet = int(gap * SR)
    last = -quiet
    for i in np.flatnonzero(env > th):
        if i - last > quiet:
            out.append(int(i))
        last = i
    return out


def build(name: str, spec: dict, raw: str) -> None:
    kind = spec["kind"]
    src = os.path.join(raw, spec["from"] + ".mp3") if isinstance(spec.get("from"), str) else os.path.join(raw, name + ".mp3")
    if kind == "bed":
        a = decode(src, 2)
        a = seamless(a, spec.get("xfade", 2.0), spec.get("skip", 0.4), spec.get("cut", 0.3))
        encode(level(a, spec.get("db", -24)), name, "112k")
    elif kind == "loop":
        a = decode(src, 1)
        a = seamless(a, spec.get("xfade", 1.0), spec.get("skip", 0.3), spec.get("cut", 0.2))
        encode(level(a, spec.get("db", -20)), name, "80k")
    elif kind == "shot":
        a = decode(src, 1)
        if spec.get("at_peak"):
            # start just before the loudest moment (skips a small sound ahead of the real one)
            start = int(np.abs(a[:, 0]).argmax()) - int(spec["at_peak"] * SR)
        else:
            start = lead_in(a) - int(0.005 * SR)
        a = a[max(0, start) :]
        if "length" in spec:
            a = a[: int(spec["length"] * SR)]
        a = fade_tail(a, spec.get("tail", 0.3))
        a = a / (np.abs(a).max() + 1e-9) * 10 ** (spec.get("peak", -3) / 20)
        encode(a, name, "80k")
    elif kind == "steps":
        hits: list[np.ndarray] = []
        for f in spec["from"]:
            a = decode(os.path.join(raw, f + ".mp3"), 1)
            for i in onsets(a):
                seg = a[max(0, i - int(0.004 * SR)) : i + int(spec.get("length", 0.28) * SR)]
                if len(seg) < int(0.1 * SR):
                    continue
                hits.append(fade_tail(seg, 0.09))
        # the cleanest hits: loud attack, a quiet end (no second step bleeding in)
        def score(h: np.ndarray) -> float:
            n = len(h)
            head = np.abs(h[: n // 4]).max()
            tail = np.sqrt(np.mean(h[n // 2 :] ** 2))
            return head / (tail + 1e-6)

        hits.sort(key=score, reverse=True)
        for k, h in enumerate(hits[: spec["count"]]):
            h = h / (np.abs(h).max() + 1e-9) * 10 ** (spec.get("peak", -3) / 20)
            encode(h, f"{name}_{k + 1}", "80k")
        print(f"  ({len(hits)} hits found)")
    else:
        raise ValueError(kind)


def main() -> None:
    raw = sys.argv[1]
    only = set(sys.argv[2:])
    clips = json.load(open(os.path.join(HERE, "clips.json")))["clips"]
    for name, spec in clips.items():
        if only and name not in only:
            continue
        build(name, spec, raw)


if __name__ == "__main__":
    main()

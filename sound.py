#!/usr/bin/env python3
"""Makes the whole soundtrack from code, without any samples: sound.py <cues.json> <out.wav>

cues.json: {"length": seconds, "bar": seconds, "effects": [[name, second, gain], ...], "duck": [[from, to, gain], ...]}
"second" is the moment of the hit: the end of a riser, the loudest point of a whoosh, the start of a drumroll, typing or counter.
Everything is calm: at gain 1 an effect is about as loud as the music, never louder. "duck" turns the music down to that gain between two moments.

Your own track: put music.mp3 (or .wav, .m4a) in the folder audio next to this file. MUSIC_START=12.5 starts it at 12.5 s.
Needs numpy and ffmpeg."""
import json, os, pathlib, re, subprocess, sys
from functools import lru_cache
import numpy as np

RATE = 48000
LOUDNESS, CEILING = -14.0, -2.0  # LUFS integrated, dBTP
COMFORT = 1.0                    # dB: nothing above 300 Hz may stand out more than this from the loud parts of the music
BANDS = ((20, 20000), (300, 20000), (2000, 6000))  # Hz: an effect is not louder than the music in any of these
rng = np.random.default_rng(128)


# ---------- building blocks ----------

def time(seconds):
    return np.arange(round(seconds * RATE)) / RATE
def decay(t, seconds, start=0.0):
    """Jumps to 1 at "start", then falls away."""
    return np.where(t >= start, np.exp(-np.maximum(t - start, 0) / seconds), 0)
def noise(t):
    return rng.standard_normal(len(t))
def hz(note):
    return 440 * 2 ** ((note - 69) / 12)
def sine(freq, t):
    return np.sin(2 * np.pi * np.cumsum(np.broadcast_to(freq, t.shape)) / RATE)
def saw(freq, t):
    """Sawtooth with smoothed corners (polyBLEP), so that it does not alias."""
    step = np.broadcast_to(freq, t.shape) / RATE
    p = (rng.random() + np.cumsum(step)) % 1
    y, a, b = 2 * p - 1, p < step, p > 1 - step
    q = p[a] / step[a]; y[a] -= 2 * q - q * q - 1
    q = (p[b] - 1) / step[b]; y[b] -= q * q + 2 * q + 1
    return y
def soft(x, attack, top=2e4):
    """Rounds a sound: no highs above "top", and a smooth start that takes "attack" seconds."""
    x = band(x, high=top, order=3); k = round(attack * RATE); ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(k) / k)
    x[:k] *= ramp[:, None] if x.ndim > 1 else ramp
    return x
def stereo(x, pan=0.0):
    """Pan from -1 (left) to 1 (right), equal power."""
    angle = (np.asarray(pan) + 1) * np.pi / 4
    return np.stack([x * np.cos(angle), x * np.sin(angle)], 1) * 2 ** 0.5
def wide(make, t, width=0.6):
    """Two different takes of a sound, partly apart in left and right."""
    a, b = make(t), make(t)
    return stereo(a, -width) * 0.7 + stereo(b, width) * 0.7
def size(n):
    """The next length that is fast for the FFT."""
    k = 2 ** max(0, int(np.ceil(np.log2(n))) - 3)
    return k * -(-n // k)
def shape(x, curve):
    """Multiplies the spectrum of x with curve(frequencies)."""
    n = size(len(x) + 4096)
    gain = curve(np.fft.rfftfreq(n, 1 / RATE)).astype(np.float32)  # 32 bits: twice as fast
    return np.fft.irfft(np.fft.rfft(x.astype(np.float32), n, axis=0) * (gain[:, None] if x.ndim > 1 else gain), n, axis=0)[:len(x)]
def passes(f, low, high, order=2):
    return 1 / np.sqrt((1 + (low / np.maximum(f, 1e-3)) ** (2 * order)) * (1 + (f / high) ** (2 * order)))
def band(x, low=1e-3, high=1e6, order=2):
    return shape(x, lambda f: passes(f, low, high, order))
def sweep(x, low, high, order=2):
    """A band filter that moves: low and high are one value per sample (or a constant)."""
    n, hop = 2048, 512
    window = np.sin(np.pi * (np.arange(n) + 0.5) / n)
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, (n, 2 * n)), n)[::hop]
    at = np.clip(np.arange(len(frames)) * hop - n // 2, 0, len(x) - 1)
    low, high = (np.broadcast_to(v, x.shape)[at][:, None] for v in (low, high))
    frames = np.fft.irfft(np.fft.rfft(frames * window) * passes(np.fft.rfftfreq(n, 1 / RATE), low, high, order), n) * window / 2
    out = np.zeros(len(frames) * hop + n)
    for i in range(4):
        part = frames[i::4].ravel(); out[i * hop:i * hop + len(part)] += part
    return out[n:n + len(x)]
def convolve(x, tail):
    n = size(len(x) + len(tail))
    return np.fft.irfft(np.fft.rfft(x.astype(np.float32), n, axis=0) * np.fft.rfft(tail.astype(np.float32), n, axis=0), n, axis=0)

@lru_cache(None)
def room(seconds):
    """Reverb tail, different left and right."""
    t = time(seconds * 1.5)
    tail = band(rng.standard_normal((len(t), 2)), 250, 4500) * (decay(t, seconds / 5) * np.minimum(t / 0.012, 1))[:, None]
    return tail / np.sqrt((tail ** 2).sum(0))
def reverb(x, seconds=1.2, amount=0.25):
    wet = convolve(x, room(seconds)) * amount; wet[:len(x)] += x
    return wet
def norm(x):
    return x / np.abs(x).max()
def swell(t, up, down):
    """Rises for "up" seconds and falls for the last "down" seconds, both without corners."""
    return np.sin(np.pi / 2 * np.clip(np.minimum(t / up, (t[-1] - t) / down), 0, 1)) ** 2
def add(bus, x, at):
    a, b = max(0, at), min(len(bus), at + len(x))
    if a < b: bus[a:b] += x[a - at:b - at]


# ---------- instruments (cached, peak about 1) ----------

@lru_cache(None)
def drum(name):
    t = time(0.4)
    if name == "kick":
        return stereo(soft(norm(sine(48 + 45 * decay(t, 0.03), t) * decay(t, 0.13)), 0.008, 900) * swell(t, 0.001, 0.1))
    if name == "snap":  # soft, like fingers in a room
        env = decay(t, 0.012) * 0.6 + decay(t, 0.07, 0.014)
        return norm(soft(wide(lambda t: band(noise(t), 700, 3500), t) * env[:, None], 0.006, 3500))
    if name == "rim":
        return stereo(soft(norm(sine(830, t) * decay(t, 0.02) + 0.5 * sine(1245, t) * decay(t, 0.012)), 0.005), 0.3)
    return norm(wide(lambda t: band(noise(t), 3500, 9000), t, 0.8) * (np.minimum(t / 0.018, 1) ** 2 * decay(t, 0.03))[:, None])  # shaker

@lru_cache(None)
def piano(note, seconds=2.6):
    """Electric piano: a sine that is bent by another one, less and less."""
    t = time(seconds); f = hz(note)
    x = np.sin(2 * np.pi * f * t + (1.6 * decay(t, 0.4) + 0.3) * np.sin(2 * np.pi * f * t)) + 0.35 * np.sin(2 * np.pi * f * 1.003 * t)
    sway = 0.35 * np.sin(2 * np.pi * 2.1 * t)
    return norm(stereo(soft(x * decay(t, seconds / 3.2), 0.008, 3500) * swell(t, 0.001, 0.3), sway))

@lru_cache(None)
def marimba(note, seconds=0.9):
    t = time(seconds); f = hz(note)
    x = np.sin(2 * np.pi * f * t) * decay(t, 0.2) + 0.22 * np.sin(2 * np.pi * 2 * f * t) * decay(t, 0.12) + 0.16 * np.sin(2 * np.pi * 3.93 * f * t) * decay(t, 0.03)
    return stereo(soft(norm(x), 0.006, 5000) * swell(t, 0.001, 0.2))

@lru_cache(None)
def pad(notes, seconds, bright):
    t = time(seconds); x = 0
    for note in notes:
        for side in (-0.8, -0.3, 0.3, 0.8):
            x = x + stereo(saw(hz(note) * (1 + 0.006 * side), t), side)
    return norm(band(x, 200, bright, 1)) * swell(t, 0.5, 0.6)[:, None]

@lru_cache(None)
def bass(note, seconds):
    t = time(seconds); f = hz(note)
    return stereo(norm(sine(f, t) + 0.35 * sine(2 * f, t) + 0.12 * sine(3 * f, t) + 0.12 * band(saw(f, t), high=600)) * decay(t, 1.2) * swell(t, 0.02, 0.08))


# ---------- the song: A flat major, 27 bars, one chord for every two bars ----------

ROOTS = (32, 41, 37, 39)  # Ab, Fm, Db, Eb
CHORDS = ((55, 58, 60, 63), (56, 60, 63, 67), (56, 60, 63, 65), (55, 58, 60, 65))
MELODY = (((0, 75), (6, 72), (12, 70), (16, 72), (22, 68)), ((0, 72), (6, 75), (12, 77), (20, 75)),
          ((0, 77), (6, 75), (12, 72), (16, 75), (24, 68)), ((0, 70), (6, 72), (12, 75), (20, 70), (26, 72)))

def make_song(bar_seconds):
    step = bar_seconds / 16 * RATE
    n = round(28 * 16 * step)
    drums, low, keys, lead = (np.zeros((n, 2)) for _ in range(4))
    at = lambda bar, s: round((bar * 16 + s) * step)
    push = np.ones(n)  # everything else steps back a little for the kick

    def play(bus, sound, bar, pattern, gain):
        """One character per 16th: a digit is how hard the note is played. Every second 16th comes a little late."""
        for s, c in enumerate(pattern):
            if c != ".":
                add(bus, sound * gain * int(c) / 9, at(bar, s + 0.15 * (s % 2)))

    for bar in range(26):
        part, first = (bar - 2) // 2 % 4, bar % 2 == 0
        chord, root = CHORDS[part], ROOTS[part]
        thin, last = bar < 2 or bar in (8, 9), bar >= 18
        # Drums, half-time: the kick on 1, the snap on 3
        if not thin:
            kick = "9.........6....." if first else "9.....5........."
            play(drums, drum("kick"), bar, kick, 0.55)
            for s in (s for s, c in enumerate(kick) if c != "."):
                u = np.arange(round(4 * step)) / (4 * step); push[at(bar, s):at(bar, s) + len(u)] = 1 - 0.3 * np.sin(np.pi * np.minimum(u * 4, 0.5 + u / 2)) ** 2
            play(drums, drum("snap"), bar, "........9.......", 0.18)
        if bar >= 10:
            play(drums, drum("rim"), bar, "...5..........6." if first else "......5....4....", 0.12)
        play(drums, drum("shaker"), bar, "5.3.7.3.5.3.7.34" if bar < 10 else "5232724352327244", 0.17 if thin else 0.24)
        # Bass
        for s, up, long, gain in ((0, 0, 9, 1), (10, 0, 5, 0.8)) if first else ((0, 0, 5, 0.9), (6, 7, 4, 0.7), (11, 12, 4, 0.6)):
            add(low, bass(root + up, long * step / RATE) * gain * (0.22 if thin else 0.34), at(bar, s))
        # Chords: electric piano, each note a moment after the one below it, over a pad
        for s, gain in ((0, 0.65), (6, 0.6), (11, 0.7)) if first else ((3, 0.7), (8, 0.8)):
            for i, note in enumerate(chord):
                add(keys, piano(note) * gain * 0.17, at(bar, s) + i * 900)
        if first:
            add(keys, pad(chord, 2.25 * bar_seconds, 1800 if last else 1400 if bar >= 10 else 1000) * (0.46 if last else 0.4), at(bar, 0) - round(0.2 * RATE) * (bar > 0))
        # Melody, with a higher voice in the last part; a quiet figure in between
        if first and (2 <= bar < 14 or last):
            for s, note in MELODY[part]:
                add(lead, marimba(note) * (0.2 if thin else 0.27), at(bar, s))
                if last:
                    add(lead, marimba(note + 12) * 0.09, at(bar, s) + 700)
        if bar >= 10:
            for s in range(0, 16, 2):
                add(lead, marimba(chord[(s // 2 * 3 + bar) % 4] + 12) * (0.13 if 14 <= bar < 18 else 0.08) * [[1.3, 0.7], [0.7, 1.3]][s // 2 % 2], at(bar, s))
    # The last bar: the first chord again, left to ring
    for i, note in enumerate((44,) + CHORDS[0] + (68, 72)):
        add(keys, piano(note, 3.4) * 0.2, at(26, 0) + i * 1200)
    add(keys, pad(CHORDS[0], 1.9 * bar_seconds, 1200) * 0.3, at(26, 0) - 9600)
    add(low, bass(32, bar_seconds) * 0.32, at(26, 0)); add(drums, drum("kick") * 0.5, at(26, 0))

    echo = np.zeros((round(16 * step), 2))  # dotted eighth, left and right in turn
    for i in range(1, 5):
        echo[round(3 * i * step), i % 2] = 0.4 ** i * 1.2
    wet = convolve(lead, echo)[:n] + 0.3 * convolve(lead + 0.5 * keys + 0.6 * drums, room(2.4))[:n]
    return drums + (low + keys + lead + wet) * push[:, None]


# ---------- effects: each returns the sound and the second in it where the hit is ----------

def notes(seconds, played):
    """Puts (start, sound) pairs together."""
    x = np.zeros((round(seconds * RATE), 2))
    for start, sound in played: add(x, sound, round(start * RATE))
    return x
def thump(low, length, tones=(56,)):
    t = time(length * 6)
    warm = sum(np.sin(2 * np.pi * hz(note) * t) for note in tones) / len(tones) * decay(t, length * 1.2)
    x = sine(low * (1 + 0.8 * decay(t, 0.03)), t) * decay(t, length) + 0.5 * warm + 0.12 * band(noise(t), 200, 900) * decay(t, length / 2)
    return stereo(soft(x, 0.01, 1500) * swell(t, 0.001, length))
def breath(before, after, top):
    """Air that comes nearer and leaves again."""
    t = time(before + after); u = np.where(t < before, t / before, 1 - (t - before) / after)
    center = 400 * (top / 400) ** u
    x = sweep(noise(t), center / 2, center * 1.3, 3) * u ** 2.5
    return stereo(x, 0.5 * np.clip(t / before - 1, -1, 1)), before
def bell(note, seconds=1.8):
    t = time(seconds); f = hz(note)
    x = sum(g * np.sin(2 * np.pi * f * k * t) * decay(t, d) for k, g, d in ((1, 1, 0.5), (1.003, 0.4, 0.45), (2, 0.12, 0.2)))
    return stereo(soft(x, 0.008) * swell(t, 0.001, 0.4))
def tick(note):
    t = time(0.08)
    return stereo(soft(np.sin(2 * np.pi * hz(note) * t) * decay(t, 0.012) + 0.05 * band(noise(t), 600, 1400) * decay(t, 0.008), 0.004, 3000), rng.uniform(-0.4, 0.4))
def ticks(starts, high):
    return notes(starts[-1] + 0.1, [(s, tick(rng.choice(high)) * rng.uniform(0.6, 1)) for s in starts]), 0
def bloom(chord):
    """A warm chord that opens."""
    t = time(2.4)
    x = 0.7 * pad(chord, 2.4, 1600) + 0.5 * norm(notes(2.4, [(0.09 * i, piano(note, 2.2)) for i, note in enumerate(chord)]))
    return reverb(x * swell(t, 0.35, 1.2)[:, None], 1.8, 0.3), 0
def shimmer(seconds):
    x = notes(seconds, [(s, bell(rng.choice((75, 77, 80, 82, 84)), 0.8) @ np.diag(rng.uniform(0.4, 1, 2))) for s in np.arange(0, seconds - 0.3, 0.075)])
    return reverb(x * swell(time(seconds), 0.3, 0.6)[:, None], 1.5, 0.3), 0
def pop():
    t = time(0.25)
    drop = stereo(soft(sine(hz(80) * (1 - 0.25 * decay(t, 0.015)), t) * decay(t, 0.05), 0.005))
    return notes(0.9, [(0, drop), (0, marimba(80) * 0.6)]), 0

# name: (sound, dB against the music, dB that the music steps back, seconds before it returns)
EFFECTS = {
    "impact": (lambda: (reverb(thump(46, 0.22, (56, 63, 68)), 1.8, 0.25), 0), 0, -2, 0.3), "hit": (lambda: (thump(55, 0.12, (56, 63)), 0), 0, -1.5, 0.12),
    "stamp": (lambda: (thump(65, 0.08, (60,)), 0), 0, -1.5, 0.08), "lock": (lambda: (notes(1, [(0, thump(75, 0.05) * 0.2), (0.2, thump(50, 0.14, (56, 60)))]), 0.2), 0, -1.5, 0.2),
    "whoosh": (lambda: breath(0.6, 0.5, 900), -1, -1, 0.1), "swish": (lambda: breath(0.14, 0.22, 900), -2, 0, 0), "riser": (lambda: breath(1.9, 0.3, 900), -1, -1, 0),
    "pop": (pop, -1, -1.5, 0.1), "ding": (lambda: (reverb(bell(80), 1.8, 0.25), 0), -1, -2, 0.4), "shutter": (lambda: (notes(0.3, [(0, tick(82)), (0.09, tick(77) * 0.8)]), 0), -1, -1.5, 0.12),
    "counter": (lambda: ticks(np.arange(20) * 0.05, (75, 80, 82)), -2, -1.5, 0.9), "typing": (lambda: ticks(np.cumsum(rng.uniform(0.08, 0.14, 12)) - 0.08, (68, 72, 75)), -2, -1.5, 1.2),
    "airhorn": (lambda: bloom((60, 63, 68, 72)), 0, -3, 1.6), "crowd": (lambda: bloom((63, 67, 70, 75)), -1, -3, 1.5),
    "buzzer": (lambda: (notes(1.4, [(0, piano(63, 0.8)), (0.24, piano(60, 1.1))]), 0), 0, -3, 0.7), "scratch": (lambda: (notes(1.4, [(0, piano(72, 0.8)), (0.22, piano(68, 1.1))]), 0), 0, -3, 0.7),
    "drumroll": (lambda: shimmer(1.8), -1, -2, 1.5), "swarm": (lambda: shimmer(2.2), -1, -2, 1.8),
}


# ---------- mix ----------

def levels(x, low=300, high=20000):
    """Level of every 20 ms between two frequencies, in mono, as a phone plays it."""
    power = band(x.mean(1), low, high) ** 2; w = RATE // 50
    return np.sqrt(np.pad(power, (0, -len(power) % w)).reshape(-1, w).mean(1))
def loud(x, low=300, high=20000):
    """The level of the loud parts of the music."""
    return np.percentile(levels(x, low, high), 75)
def comfort(x, limit):
    """Turns down what is above 300 Hz, smoothly and before it comes, wherever it is louder than "limit"."""
    w = RATE // 100
    high = band(x, 300); power = np.pad(high.mean(1) ** 2, (0, -len(x) % w)).reshape(-1, w).mean(1)
    power = np.maximum(np.convolve(power, [0.5, 0.5])[1:], np.convolve(power, [0.5, 0.5])[:-1])  # every 20 ms that holds this block
    gain = np.minimum(1, limit / np.sqrt(power + 1e-12))
    gain = np.lib.stride_tricks.sliding_window_view(np.pad(gain, 2, "edge"), 5).min(1)
    gain = np.convolve(np.pad(gain, 2, "edge"), [0.1, 0.25, 0.3, 0.25, 0.1], "valid")
    return x - high * (1 - np.interp(np.arange(len(x)), (np.arange(len(gain)) + 0.5) * w, gain))[:, None]
def ffmpeg(*args, data=None):
    """Runs ffmpeg; "data" is a sound that it reads from its input."""
    source = ["-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-"] if data is not None else []
    done = subprocess.run(["ffmpeg", "-hide_banner", "-y", *source, *args], input=b"" if data is None else data.astype(np.float32).tobytes(), capture_output=True)
    if done.returncode:
        sys.exit("sound.py: ffmpeg failed\n" + done.stderr.decode()[-2000:])
    return done
def samples(raw):
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(float)
def loudness(x):
    """Integrated loudness (LUFS) and true peak (dBTP)."""
    log = ffmpeg("-af", "ebur128=framelog=verbose:peak=true", "-f", "null", "-", data=x).stderr.decode()
    return [float(v) for v in re.findall(r"(?:I|Peak):\s*(\S+) (?:LUFS|dBFS)", log[log.rindex("Summary:"):])]
def limit(x, ceiling):
    """Catches the peaks between the samples too (works at 4x the rate)."""
    chain = f"aresample={4 * RATE},alimiter=limit={10 ** (ceiling / 20):.4f}:attack=3:release=60:level=false,aresample={RATE}"
    late = round(0.003 * RATE)  # the limiter gives the sound back this many samples later (its attack)
    return samples(ffmpeg("-af", chain, "-f", "f32le", "-", data=np.pad(x, ((0, late), (0, 0)))).stdout)[late:]
def step_back(level, start, end, gain, down=0.03, up=0.25):
    """Lowers "level" to "gain" between start and end, with smooth sides."""
    a, b = max(0, int((start - down) * RATE)), min(len(level), int((end + up) * RATE))
    if a < b:
        near = np.interp(np.arange(a, b) / RATE, [start - down, start, end, end + up], [0, 1, 1, 0])
        level[a:b] = np.minimum(level[a:b], 1 - (1 - gain) * near * near * (3 - 2 * near))
def layers(cues):
    """The music with its ducking, and the effects, as two separate sounds."""
    unknown = sorted({name for name, *_ in cues["effects"]} - set(EFFECTS))
    if unknown:
        sys.exit(f"sound.py: unknown effect {', '.join(unknown)}. Known: {', '.join(sorted(EFFECTS))}")
    n = round(cues["length"] * RATE)
    own = [f for f in (pathlib.Path(__file__).resolve().parent / "audio" / f"music.{end}" for end in ("mp3", "wav", "m4a")) if f.exists()]
    if own:
        song = samples(ffmpeg("-ss", os.environ.get("MUSIC_START") or "0", "-t", str(cues["length"]), "-i", str(own[0]), "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-").stdout)
        if not len(song):
            sys.exit(f"sound.py: no sound in {own[0]} after MUSIC_START")
    else:
        song = make_song(cues.get("bar", 1.875))
    music, effects, back = np.zeros((n, 2)), np.zeros((n, 2)), np.ones(n)
    add(music, song / loud(song), 0)
    limits = [loud(music, *edges) for edges in BANDS]
    ready = {}
    for name, at, gain in cues["effects"]:
        make, above, depth, hold = EFFECTS[name]
        if name not in ready:
            x, moment = make()
            ready[name] = x * 10 ** (above / 20) * min(top / levels(x, *edges).max() for top, edges in zip(limits, BANDS)), moment
        x, moment = ready[name]
        add(effects, x * gain, round((at - moment) * RATE))
        if depth and gain > 0:
            step_back(back, at, at + hold, 10 ** (depth * min(1, gain) / 20))
    for start, end, gain in cues.get("duck", []):
        step_back(back, start, end, gain, 0.06, 0.06)
    return music * back[:, None], effects

def main(cues_file, out):
    cues = json.loads(pathlib.Path(cues_file).read_text())
    music, effects = layers(cues)
    t = np.arange(len(music)) / RATE
    x = comfort(band(music + effects, 28), 10 ** (COMFORT / 20)) * (np.clip(t / 0.02, 0, 1) * np.clip((cues["length"] - t) / 1.8, 0, 1))[:, None]
    gain, now = 0.0, loudness(x)[0]
    for _ in range(4):  # the limiter takes a little loudness away: correct for it
        gain += LOUDNESS - now
        y = limit(x * 10 ** (gain / 20), CEILING - 0.3)[:len(x)]; now, peak = loudness(y)
        if abs(LOUDNESS - now) <= 0.1:
            break
    ffmpeg("-c:a", "pcm_s24le", str(out), data=y)
    print(f"{out}: {now} LUFS, true peak {peak} dBTP")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])

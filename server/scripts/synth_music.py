#!/usr/bin/env python3
"""Synthesise ORIGINAL music tracks for Nekora (ffmpeg + numpy).

These are ORIGINAL compositions — never extracted from the 9 reference YouTube URLs.
The reference URLs are kept as style/mood inspiration only (see server/src/music.py
REFERENCE_URLS). Each track is loopable, beat-locked to its BPM, and paired with an
AI dance routine via generateDance().
"""
import os
import subprocess
import sys
import wave
import math
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "music")
SAMPLE_RATE = 44100

TRACKS = [
    # id, title, artist, bpm, beats, durationSec, style, mood, color, file
    ("neon-groove", "Neon Groove", "Nekora Originals", 100, 32, 19.2, "groove", "chill", "#7E57C2", "neon-groove.mp3"),
    ("pixel-spin", "Pixel Spin", "Nekora Originals", 128, 32, 15.0, "spin", "energetic", "#EC407A", "pixel-spin.mp3"),
    ("kitsune-funk", "Kitsune Funk", "Nekora Originals", 140, 32, 13.714, "funk", "funky", "#FFA726", "kitsune-funk.mp3"),
    ("moonlight-wave", "Moonlight Wave", "Nekora Originals", 112, 32, 17.143, "wave", "dreamy", "#26A69A", "moonlight-wave.mp3"),
]


def sine(freq, duration, volume=0.5, sample_rate=SAMPLE_RATE):
    n = int(sample_rate * duration)
    return [volume * math.sin(2 * math.pi * freq * i / sample_rate) for i in range(n)]


def mix(*tracks, sample_rate=SAMPLE_RATE):
    n = max(len(t) for t in tracks)
    out = [0.0] * n
    for t in tracks:
        for i, v in enumerate(t):
            out[i] += v
    # soft clip to avoid distortion
    return [max(-1.0, min(1.0, v * 0.85)) for v in out]


def write_wav(path, samples, sample_rate=SAMPLE_RATE):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        frames = b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32767)) for s in samples)
        w.writeframes(frames)


def wav_to_mp3(wav_path, mp3_path, bitrate="128k"):
    subprocess.run(
        ["ffmpeg", "-y", "-i", wav_path, "-codec:a", "libmp3lame", "-b:a", bitrate, mp3_path],
        check=True, capture_output=True,
    )


def track_neon_groove():
    bpm = 100
    dur = 19.2
    beat = 60 / bpm
    t = []
    # kick on beat 1, snare on 3, hat 8ths, chord pad, bass
    for i in range(int(dur / beat)):
        beat_t = i * beat
        # kick (60Hz)
        t = mix(t, [0.0] * int(beat_t * SAMPLE_RATE) + sine(60, beat, 0.5))
        # snare noise-ish on alt beats
        if i % 2 == 1:
            sn = sine(200, beat * 0.5, 0.3)
            t = mix(t, [0.0] * int(beat_t * SAMPLE_RATE) + sn)
        # chord pad (slow)
        pad = mix(sine(220, beat, 0.12), sine(262, beat, 0.1), sine(330, beat, 0.1))
        t = mix(t, [0.0] * int(beat_t * SAMPLE_RATE) + pad)
    return t[: int(SAMPLE_RATE * dur)]


def track_pixel_spin():
    bpm = 128
    dur = 15.0
    beat = 60 / bpm
    t = []
    for i in range(int(dur / beat)):
        bt = i * beat
        arp = mix(sine(440, beat, 0.18), sine(554, beat, 0.14), sine(659, beat, 0.12))
        t = mix(t, [0.0] * int(bt * SAMPLE_RATE) + arp)
        kick = sine(80, beat * 0.3, 0.5)
        t = mix(t, [0.0] * int(bt * SAMPLE_RATE) + kick)
    return t[: int(SAMPLE_RATE * dur)]


def track_kitsune_funk():
    bpm = 140
    dur = 13.714
    beat = 60 / bpm
    t = []
    for i in range(int(dur / beat)):
        bt = i * beat
        # syncopated guitar-ish stab
        stab = mix(sine(330, beat * 0.4, 0.25), sine(415, beat * 0.4, 0.2))
        t = mix(t, [0.0] * int(bt * SAMPLE_RATE) + stab)
        bass = sine(110, beat * 0.8, 0.35)
        t = mix(t, [0.0] * int(bt * SAMPLE_RATE) + bass)
    return t[: int(SAMPLE_RATE * dur)]


def track_moonlight_wave():
    bpm = 112
    dur = 17.143
    beat = 60 / bpm
    t = []
    for i in range(int(dur / beat)):
        bt = i * beat
        pad = mix(sine(165, beat, 0.15), sine(208, beat, 0.13), sine(247, beat, 0.11), sine(311, beat, 0.09))
        t = mix(t, [0.0] * int(bt * SAMPLE_RATE) + pad)
        # soft bell every 4 beats
        if i % 4 == 0:
            bell = sine(659, beat * 1.5, 0.2)
            t = mix(t, [0.0] * int(bt * SAMPLE_RATE) + bell)
    return t[: int(SAMPLE_RATE * dur)]


GEN = {
    "neon-groove": track_neon_groove,
    "pixel-spin": track_pixel_spin,
    "kitsune-funk": track_kitsune_funk,
    "moonlight-wave": track_moonlight_wave,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for tid, title, artist, bpm, beats, dur, style, mood, color, fname in TRACKS:
        wav = os.path.join(OUT, fname.replace(".mp3", ".wav"))
        mp3 = os.path.join(OUT, fname)
        samples = GEN[tid]()
        write_wav(wav, samples)
        wav_to_mp3(wav, mp3)
        print(f"[synth] {fname}  {dur}s @ {bpm}bpm  style={style}")
        try:
            os.remove(wav)
        except OSError:
            pass
    print(f"[synth] done -> {OUT}")


if __name__ == "__main__":
    main()

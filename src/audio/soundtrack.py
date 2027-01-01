#!/usr/bin/env python3
"""Analyse an AUTHORISED audio file (energy, onsets, BPM) and optionally mux it under the film.
usage: soundtrack.py audio.wav [--offset S] [--mux video.mp4 out.mp4]"""
import sys, json, subprocess, os
import numpy as np, imageio_ffmpeg
FF = imageio_ffmpeg.get_ffmpeg_exe()
SR, HOP, N = 22050, 512, 1024
src = sys.argv[1]
offset = float(sys.argv[sys.argv.index('--offset') + 1]) if '--offset' in sys.argv else json.load(open('config/default.json'))['audio']['offset']
pcm = subprocess.run([FF, '-v', 'error', '-i', src, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
x = np.frombuffer(pcm, np.float32)
frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, (N // 2, N)), N)[::HOP]
mag = np.log1p(20 * np.abs(np.fft.rfft(frames * np.hanning(N), axis=1)))
flux = np.r_[0, np.maximum(np.diff(mag, axis=0), 0).sum(1)]
energy = np.sqrt((frames ** 2).mean(1))
rate = SR / HOP
onsets = []
for i in range(2, len(flux) - 2):
    win = flux[max(0, i - 20):i + 20]
    if flux[i] == flux[i - 2:i + 3].max() and flux[i] > win.mean() + 1.5 * win.std() + 1e-3:
        onsets.append(round(i / rate, 3))
# tempo: autocorrelation of onset strength, reported only when clearly periodic
o = flux - flux.mean()
ac = np.correlate(o, o, 'full')[len(o) - 1:]
lo, hi = int(rate * 60 / 200), min(len(ac) - 1, int(rate * 60 / 55))
bpm, conf = None, 0.0
if hi > lo and ac[0] > 0:
    lag = lo + int(np.argmax(ac[lo:hi])); conf = float(ac[lag] / ac[0])
    # octave check: prefer the faster pulse when the half period is also clearly periodic
    half = range(max(lo, lag // 2 - 1), lag // 2 + 2)
    best = max(half, key=lambda i: ac[i])
    if best >= lo and ac[best] > 0.4 * ac[lag]: lag = best
    # parabolic refinement of the peak
    a, b, c = ac[lag - 1], ac[lag], ac[lag + 1]
    if conf > 0.15: bpm = round(float(60 * rate / (lag + 0.5 * (a - c) / (a - 2 * b + c - 1e-9))), 1)
cues = json.load(open('config/default.json'))['cues']
nearest = {k: min(onsets, key=lambda a: abs(a + offset - cues[k])) + offset for k in ('midnight', 'send', 'formation', 'bloom', 'signature')} if onsets else {}
os.makedirs('exports', exist_ok=True)
json.dump({'file': os.path.basename(src), 'offset': offset, 'seconds': round(len(x) / SR, 3), 'bpm': bpm, 'bpmConfidence': round(conf, 3),
           'onsets': onsets, 'energyPer100ms': [round(float(e), 4) for e in energy[::int(rate / 10)]], 'nearestOnsetToCue': nearest}, open('exports/audio_analysis.json', 'w'), indent=2)
print(f'bpm={bpm} confidence={conf:.2f} onsets={len(onsets)}')
if '--mux' in sys.argv:
    i = sys.argv.index('--mux'); video, out = sys.argv[i + 1], sys.argv[i + 2]
    shift = f'adelay={int(offset * 1000)}:all=1' if offset >= 0 else f'atrim=start={-offset},asetpts=PTS-STARTPTS'
    dur = json.load(open('config/default.json'))['duration']
    subprocess.run([FF, '-v', 'error', '-y', '-i', video, '-i', src, '-filter_complex', f'[1:a]{shift},apad[a]', '-map', '0:v', '-map', '[a]',
                    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', str(dur), '-movflags', '+faststart', out], check=True)
    print('wrote', out)

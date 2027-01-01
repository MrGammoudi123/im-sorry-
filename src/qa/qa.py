#!/usr/bin/env python3
"""Audits a delivered MP4: decodes EVERY frame. usage: qa.py video.mp4 label [width height fps]"""
import subprocess, sys, json, os, re, csv
import numpy as np, imageio_ffmpeg
from PIL import Image, ImageDraw
FF = imageio_ffmpeg.get_ffmpeg_exe()
video, label = sys.argv[1], sys.argv[2]
exp = [int(x) for x in sys.argv[3:6]] if len(sys.argv) > 5 else None
cfg = json.load(open('config/default.json'))
out = f'reports/{label}'
os.makedirs(out, exist_ok=True)
info = subprocess.run([FF, '-hide_banner', '-i', video], capture_output=True, text=True).stderr
vline = next(l for l in info.splitlines() if 'Video:' in l)
W, H = map(int, re.search(r', (\d{3,4})x(\d{3,4})', vline).groups())
fps = float(re.search(r'([\d.]+) fps', vline).group(1))
h, m, s = re.search(r'Duration: (\d+):(\d+):([\d.]+)', info).groups()
dur = int(h) * 3600 + int(m) * 60 + float(s)

# analysis pass on a 270x480 decode of every frame
aw, ah = 270, 480
p = subprocess.Popen([FF, '-v', 'error', '-i', video, '-vf', f'scale={aw}:{ah}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
rows, thumbs, prev, i = [], {}, None, 0
while True:
    b = p.stdout.read(aw * ah * 3)
    if len(b) < aw * ah * 3: break
    f = np.frombuffer(b, np.uint8).reshape(ah, aw, 3).astype(np.float32)
    y = f @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    d = None if prev is None else float(np.abs(f - prev).mean())
    rows.append({'frame': i, 't': round(i / fps, 4), 'mean': round(float(y.mean()), 3), 'p99': round(float(np.percentile(y, 99)), 2), 'max': round(float(y.max()), 1),
                 'clipped_pct': round(float((y > 251).mean() * 100), 3), 'crushed_pct': round(float((y < 3).mean() * 100), 2), 'diff': None if d is None else round(d, 4)})
    if i % round(fps) == 0 or i == 0: thumbs[i] = Image.fromarray(f.astype(np.uint8))
    prev = f; i += 1
n = i
with open(f'{out}/per_frame.csv', 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=rows[0].keys()); w.writeheader(); w.writerows(rows)

diffs = np.array([r['diff'] or 0 for r in rows])
black = [r['frame'] for r in rows if r['p99'] < 8]
dups = [k for k in range(1, n) if diffs[k] < 0.004]
spikes = []
for k in range(2, n - 2):
    local = np.median(np.r_[diffs[max(1, k - 8):k], diffs[k + 1:k + 9]])
    if diffs[k] > 4 and diffs[k] > 3.2 * local + 1: spikes.append({'frame': k, 't': round(k / fps, 2), 'diff': float(diffs[k]), 'local': float(local)})

def sheet(items, cols, path, tw=270, th=480):
    rows_n = (len(items) + cols - 1) // cols
    im = Image.new('RGB', (cols * tw, rows_n * (th + 18)), (24, 22, 24))
    dr = ImageDraw.Draw(im)
    for k, (cap, t) in enumerate(items):
        x, yy = (k % cols) * tw, (k // cols) * (th + 18)
        im.paste(t.resize((tw, th)), (x, yy + 18)); dr.text((x + 6, yy + 4), cap, fill=(230, 220, 215))
    im.save(path, quality=88)
sheet([(f't={k / fps:05.2f}s  f{k}', v) for k, v in sorted(thumbs.items())], 6, f'{out}/timeline_contact_sheet.jpg', 180, 320)

# full-resolution keyframes, one per narrative beat
cues = cfg['cues']
beats = {'01_silence': 2.4, '02_typing': 5.1, '03_falling': 8.0, '04_macro_pile': 9.9, '05_anger': 15.22, '06_hesitation': 16.9, '07_stillness': 17.9,
         '08_send': 18.45, '09_fireworks': 19.6, '10_bloom_swirl': 21.6, '11_formation': 23.2, '12_memory_closeup': 24.5, '13_typing': 27.0, '14_final': 29.0, '15_loop_bridge': 29.75}
keys = []
for name, t in beats.items():
    path = f'{out}/key_{name}.png'
    idx = min(n - 1, round(t * fps))
    subprocess.run([FF, '-v', 'error', '-y', '-i', video, '-vf', f'select=eq(n\\,{idx})', '-frames:v', '1', path], check=True)
    keys.append((f'{name}  t={t}', Image.open(path).convert('RGB')))
sheet(keys, 5, f'{out}/keyframe_contact_sheet.jpg', 360, 640)

checks = {
    'codec_h264': 'h264' in vline, 'pixfmt_yuv420p': 'yuv420p' in vline, 'bt709_tagged': 'bt709' in vline,
    'resolution': (W, H) == tuple(exp[:2]) if exp else True,
    'fps': abs(fps - exp[2]) < 0.01 if exp else True,
    'frame_count': n == round(cfg['duration'] * fps), 'duration_24_30s': 24 <= dur <= 30.05,
    'no_audio_stream': 'Audio:' not in info,
    'black_frames_only_in_opening': all(f / fps < 0.5 for f in black),
    'no_unexpected_duplicates': not [d for d in dups if 1.2 < d / fps < 29],
}
rep = {'video': video, 'stream': vline.strip(), 'width': W, 'height': H, 'fps': fps, 'duration': dur, 'framesDecoded': n,
       'checks': checks, 'blackFrames': black, 'duplicateFrames': dups, 'diffSpikes': spikes,
       'luminance': {'mean_min': min(r['mean'] for r in rows), 'mean_max': max(r['mean'] for r in rows), 'max_clipped_pct': max(r['clipped_pct'] for r in rows)},
       'diff': {'median': float(np.median(diffs[1:])), 'max': float(diffs.max()), 'max_at': float(diffs.argmax() / fps)},
       'coverage': f'automated analysis: {n}/{n} frames; direct visual inspection: sampled frames only'}
json.dump(rep, open(f'{out}/qa.json', 'w'), indent=2)
print(json.dumps({k: rep[k] for k in ('framesDecoded', 'duration', 'checks', 'luminance', 'diff')}))
print('black', len(black), black[:6], 'dups', len(dups), dups[:12], 'spikes', spikes[:12])

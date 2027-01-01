#!/usr/bin/env python3
"""Resumable chunked render. usage: render.py PROFILE [--config config/x.json]  (PROFILE: fast|standard|cinematic|cinematic60)"""
import subprocess, sys, os, json, time, hashlib, glob, resource
from concurrent.futures import ThreadPoolExecutor
import shutil
FF = shutil.which("ffmpeg")
if not FF:
    import imageio_ffmpeg
    FF = imageio_ffmpeg.get_ffmpeg_exe()
PROFILES = json.load(open('config/production.json'))['profiles']
name = sys.argv[1] if len(sys.argv) > 1 else 'cinematic'
cfg_path = sys.argv[sys.argv.index('--config') + 1] if '--config' in sys.argv else 'config/default.json'
W, H, fps, crf, out = (PROFILES[name][k] for k in ('width', 'height', 'fps', 'crf', 'out'))
cfg = json.load(open('config/default.json')); cfg.update(json.load(open(cfg_path)))
total = round(cfg['duration'] * fps)
CHUNK = fps * 2
subprocess.run(['node', '--import', 'tsx', 'src/physics/bake.ts', cfg_path], check=True, stdout=subprocess.DEVNULL)  # deterministic re-bake for this config
# the cache key covers every input, so stale chunks are never reused
h = hashlib.sha256()
for f in sorted([f for d in ('core','choreography','flowers','camera','lighting','typography','rendering') for f in glob.glob(f'src/{d}/*.ts')] + glob.glob('assets/fonts/*.ttf') + glob.glob('src/rendering/*.cpp') + ['config/default.json', cfg_path, 'src/physics/cache/bake.json']):
    h.update(open(f, 'rb').read())
cache = f'cache/{name}-{h.hexdigest()[:12]}'
for d in (cache, 'exports', 'renders', 'reports', 'build'): os.makedirs(d, exist_ok=True)
if not os.path.exists('build/renderer') or os.path.getmtime('build/renderer') < os.path.getmtime('src/rendering/renderer.cpp'):
    subprocess.run('g++ -O3 -march=native -ffast-math -std=c++17 src/rendering/renderer.cpp -o build/renderer', shell=True, check=True)
def chunk(i):
    seg = f'{cache}/{i:03d}.mp4'
    if os.path.exists(seg): return 0
    a, b = i * CHUNK, min(total, (i + 1) * CHUNK)
    # segments are near-lossless; the final pass does the delivery encode
    cmd = (f'set -o pipefail; export NODE_OPTIONS=--max-old-space-size=450; node --import tsx src/rendering/export.ts --config {cfg_path} --width {W} --height {H} --fps {fps} --from {a} --to {b} | ./build/renderer | '
           f'{FF} -v error -y -f rawvideo -pix_fmt rgb24 -s {W}x{H} -r {fps} -i - -c:v libx264 -preset veryfast -crf 12 -pix_fmt yuv444p -threads 1 -x264-params rc-lookahead=8:ref=1:sync-lookahead=0 {seg}.part.mp4')
    for attempt in range(3):
        if subprocess.run(['/bin/bash', '-c', cmd]).returncode == 0: break
        print('chunk', i, 'failed, retrying', flush=True)
    else: raise SystemExit(f'chunk {i} failed three times; rerun to resume')
    os.rename(seg + '.part.mp4', seg)
    print('chunk', i, 'done', flush=True)
    return b - a
t0 = time.time()
n = (total + CHUNK - 1) // CHUNK
with ThreadPoolExecutor(int(os.environ.get("UNSENT_RENDER_WORKERS", "2"))) as ex: rendered = sum(ex.map(chunk, range(n)))
render_s = time.time() - t0
open(f'{cache}/list.txt', 'w').write(''.join(f"file '{i:03d}.mp4'\n" for i in range(n)))
subprocess.run([FF, '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', f'{cache}/list.txt',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', str(crf),
    '-maxrate', f'{"16M" if W > 600 else "3500k"}', '-bufsize', f'{"32M" if W > 600 else "7M"}',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-bsf:v', 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1', '-movflags', '+faststart', '-an', out], check=True)
stats = {'profile': name, 'width': W, 'height': H, 'fps': fps, 'frames': total, 'framesRenderedThisRun': rendered,
         'renderSeconds': round(render_s, 1), 'totalSeconds': round(time.time() - t0, 1), 'workers': int(os.environ.get('UNSENT_RENDER_WORKERS', '2')),
         'peakChildRSS_MB': round(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024), 'bytes': os.path.getsize(out)}
if rendered == total: json.dump(stats, open(f'reports/render-{name}.json', 'w'), indent=2)
print(json.dumps(stats))

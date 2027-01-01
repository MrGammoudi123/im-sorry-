"""Edit and mix recorded CC0 keyboard samples; no synthesized audio.
Sources: assets/sfx/CREDITS.md. Timing: exports/sync_markers.json.
"""
import json, subprocess, pathlib, wave
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parents[1]
SR=48000
markers=json.loads((ROOT/'exports/sync_markers.json').read_text())
duration=markers['duration']
rng=np.random.default_rng(2027)
mix=np.zeros((int(duration*SR),2),dtype=np.float32)
folder=ROOT/'assets/sfx'
def load(name, max_seconds=.21):
    path=folder/name
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-ac','1','-ar',str(SR),'-f','f32le','-'])
    x=np.frombuffer(raw,np.float32).copy()
    peak=float(np.max(np.abs(x)))
    active=np.flatnonzero(np.abs(x)>peak*.055)
    if len(active)==0: raise ValueError(name)
    start=max(0,int(active[0]) - int(.003*SR))
    x=x[start:min(len(x),start+round(SR*max_seconds))]
    # Smooth sample tails, retain real mechanical transient.
    n=min(len(x),round(.012*SR))
    x[-n:]*=np.linspace(1,0,n)
    return x/max(float(np.max(np.abs(x))),1e-5)
keys=[load(f'down-{i:02d}.mp3') for i in range(1,13)]
back=load('backspace-down-01.mp3',.14)
enter=load('enter-down-01.mp3',.22)
events=[]
def place(t,sample,amp,pan,kind):
    pos=round(t*SR)
    n=min(len(sample),len(mix)-pos)
    if n<=0:return
    l=np.sqrt((1-pan)/2); r=np.sqrt((1+pan)/2)
    mix[pos:pos+n,0]+=sample[:n]*amp*l
    mix[pos:pos+n,1]+=sample[:n]*amp*r
    events.append({'time':round(t,5),'kind':kind,'peak':round(amp,4)})
for i,k in enumerate(markers['keystrokes']):
    t=k['frame30']/markers['fps']
    if k['kind']=='type':
        sample=keys[i%len(keys)]
        place(t,sample,(.28 if k['char']==' ' else .35)*rng.uniform(.85,1.1),rng.uniform(-.20,.20),'type')
    else:
        place(t,back,.39*rng.uniform(.85,1.08),.15,k['kind'])
send=next(e for e in markers['events'] if e['id']=='send_shockwave')
place(send['frame30']/markers['fps'],enter,.65,0,'send')
# Keep an audible but comfortable mix; only gain scaling, no generated sound.
peak=float(np.max(np.abs(mix))); mix*=min(1,.88/max(peak,1e-9))
output=ROOT/'build/keyboard-mix.wav'; output.parent.mkdir(exist_ok=True)
with wave.open(str(output),'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix*32767).astype('<i2').tobytes())
live_audio=ROOT/'public/film/UNSENT_keyboard.m4a'
subprocess.run(['ffmpeg','-v','error','-y','-i',str(output),'-c:a','aac','-b:a','160k','-movflags','+faststart',str(live_audio)],check=True)
out=ROOT/'public/film/UNSENT_MrGammoudi_sfx.mp4'
subprocess.run(['ffmpeg','-v','error','-y','-i',str(ROOT/'exports/UNSENT_MrGammoudi_preview.mp4'),'-i',str(live_audio),'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','copy','-t',str(duration),'-movflags','+faststart','-metadata','comment=Recorded keyboard samples: Clatterbox Tactile, CC0 (see project credits)',str(out)],check=True)
(ROOT/'reports/sfx-sync.json').write_text(json.dumps({'recorded_samples':14,'duration':duration,'events':events,'peak':round(float(np.max(np.abs(mix))),5)},indent=2)+'\n')
print(f'{len(events)} synced recorded effects; peak={np.max(np.abs(mix)):.3f}; {out.stat().st_size} bytes')

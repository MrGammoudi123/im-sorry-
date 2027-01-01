import { useCallback, useEffect, useRef, useState } from "react";
import type { Engine, Level } from "./preview/engine";
import cfg from "../config/default.json";

type Mode = "film" | "live";
const DURATION = cfg.duration;
const FILM_SRC = "film/UNSENT_MrGammoudi_sfx.mp4";
const BEATS: [number, string][] = [[0, "Silence"], [3.6, "Unsent"], [16, "Hesitation"], [18, "Midnight"], [20.6, "Rebirth"], [26, "Answer"]];
const fmt = (t: number) => `0:${String(Math.floor(t)).padStart(2, "0")}`;

export default function App() {
  const [mode, setMode] = useState<Mode>("film");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [quality, setQuality] = useState<"auto" | Level>("auto");
  const [level, setLevel] = useState<Level>("medium");
  const [debug, setDebug] = useState(false);
  const [info, setInfo] = useState("");
  const [status, setStatus] = useState("");
  const [track, setTrack] = useState<string | null>(null);
  const [offset, setOffset] = useState(cfg.audio.offset);
  const [videoMissing, setVideoMissing] = useState(false);

  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const engine = useRef<Engine | null>(null);
  const clock = useRef({ t: 0, playing: false, dirty: true });
  clock.current.playing = playing;

  const resize = useCallback((lv: Level) => {
    const el = stage.current;
    if (el && engine.current) { engine.current.setLevel(lv, el.clientWidth, el.clientHeight); clock.current.dirty = true; }
  }, []);

  // live renderer (heavy modules are loaded only on demand)
  useEffect(() => {
    if (mode !== "live") return;
    let dead = false;
    if (!engine.current) {
      setStatus("Composing 7,000 letters…");
      setTimeout(async () => {
        try {
          const [{ Engine }, { createFilm }] = await Promise.all([import("./preview/engine"), import("./preview/load")]);
          if (dead || !canvas.current) return;
          engine.current = new Engine(canvas.current, createFilm());
          const mobile = window.matchMedia("(pointer: coarse)").matches;
          const lv: Level = mobile ? "low" : "medium";
          setLevel(lv); resize(lv); setStatus("");
        } catch (e) {
          setStatus(`Live 3D needs WebGL2 — use the Film tab. (${(e as Error).message})`);
        }
      }, 30);
    }
    return () => { dead = true; };
  }, [mode, resize]);

  useEffect(() => { const lv = quality === "auto" ? level : quality; resize(lv); }, [quality, level, resize]);
  useEffect(() => {
    const on = () => resize(quality === "auto" ? level : quality);
    window.addEventListener("resize", on); document.addEventListener("fullscreenchange", on);
    return () => { window.removeEventListener("resize", on); document.removeEventListener("fullscreenchange", on); };
  }, [quality, level, resize]);

  // single animation loop for both views
  useEffect(() => {
    let raf = 0, last = performance.now(), slow = 0, frames = 0, fpsT = last, ui = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const c = clock.current, v = video.current;
      if (mode === "film") {
        if (v && !v.paused) c.t = v.currentTime;
      } else if (engine.current) {
        if (c.playing) { c.t += dt; c.dirty = true; if (c.t >= DURATION) { c.t = DURATION - 1 / 60; setPlaying(false); } }
        if (c.dirty) {
          engine.current.render(c.t); c.dirty = false; frames++;
          slow = dt > 1 / 18 ? slow + 1 : Math.max(0, slow - 1);
          if (quality === "auto" && slow > 30) { slow = 0; setLevel((l) => (l === "high" ? "medium" : "low")); }
        }
        if (now - fpsT > 500) {
          const s = engine.current.stats;
          setInfo(`${Math.round((frames * 1000) / (now - fpsT))} fps · ${engine.current.level} · ${s.instances} glyph instances · ${(s.triangles / 1000) | 0}k tris · evaluate ${s.evalMs.toFixed(0)} ms`);
          frames = 0; fpsT = now;
        }
      }
      const a = audio.current;
      if (a && a.src) {
        const want = c.t - offset;
        if (c.playing && want >= 0 && want < a.duration) {
          if (a.paused) void a.play();
          if (Math.abs(a.currentTime - want) > 0.12) a.currentTime = want;
        } else if (!a.paused) a.pause();
      }
      if (now - ui > 60) { ui = now; setTime(c.t); }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode, quality, offset]);

  const seek = (t: number) => {
    clock.current.t = t; clock.current.dirty = true; setTime(t);
    if (mode === "film" && video.current) video.current.currentTime = t;
  };
  const toggle = () => {
    if (mode === "film") {
      const v = video.current;
      if (!v) return;
      if (v.paused) void v.play().catch(() => setVideoMissing(true)); else v.pause();
    } else {
      if (!playing && clock.current.t >= DURATION - 0.05) seek(0);
      setPlaying(!playing);
    }
  };
  const restart = () => { seek(0); if (mode === "film") void video.current?.play().catch(() => setVideoMissing(true)); else setPlaying(true); };
  const switchMode = (m: Mode) => { video.current?.pause(); setPlaying(false); setMode(m); clock.current.dirty = true; if (m === "film" && video.current) video.current.currentTime = clock.current.t; };
  const fullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void stage.current?.requestFullscreen?.(); };

  const btn = "rounded-full border border-white/10 px-4 py-2 text-sm tracking-wide text-[#f4e9dc] transition hover:border-[#e2556a]/70 hover:bg-[#a80f2c]/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e2556a]";

  return (
    <main className="min-h-dvh bg-[#050406] text-[#f4e9dc] flex flex-col items-center px-3 py-4 gap-3">
      <header className="text-center">
        <h1 className="font-serif text-3xl tracking-[0.5em] pl-[0.5em]">{cfg.title}</h1>
        <p className="text-xs text-[#f4e9dc]/50 italic mt-1">{cfg.subtitle}</p>
      </header>

      <div role="tablist" className="flex gap-2">
        {(["film", "live"] as Mode[]).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => switchMode(m)} className={`${btn} ${mode === m ? "bg-[#a80f2c]/35 border-[#e2556a]/50" : ""}`}>
            {m === "film" ? "The Film" : "Live 3D"}
          </button>
        ))}
      </div>

      <div ref={stage} className="relative bg-black overflow-hidden rounded-xl shadow-[0_0_80px_-20px_#a80f2c] fullscreen:rounded-none" style={{ width: "min(94vw, calc((100dvh - 260px) * 9 / 16))", minWidth: 250, aspectRatio: "9 / 16" }}>
        <video ref={video} src={FILM_SRC} poster="film/poster.jpg" playsInline preload="metadata" onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setVideoMissing(true)} muted={!!track}
          className={`absolute inset-0 h-full w-full object-contain cursor-pointer ${mode === "film" ? "" : "hidden"}`} />
        <canvas ref={canvas} onClick={toggle} className={`absolute inset-0 h-full w-full cursor-pointer ${mode === "live" ? "" : "hidden"}`} />
        {!playing && !status && (
          <button aria-label="Play" onClick={toggle} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-16 w-16 rounded-full border border-[#f4e9dc]/40 bg-black/40 text-xl backdrop-blur">▶</button>
        )}
        {mode === "live" && status && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm animate-pulse">{status}</p>}
        {mode === "film" && videoMissing && <p className="absolute inset-x-0 bottom-6 px-6 text-center text-sm">The rendered MP4 is not next to this page. Switch to Live 3D.</p>}
        {debug && mode === "live" && <pre className="absolute left-2 top-2 whitespace-pre-wrap rounded bg-black/70 p-2 text-[10px] text-emerald-300">{`t=${time.toFixed(3)}s frame ${Math.floor(time * 30)}\n${info}`}</pre>}
      </div>

      <section className="w-full max-w-md flex flex-col gap-2" aria-label="Playback controls">
        <input type="range" min={0} max={DURATION - 1 / 30} step={1 / 30} value={time} onChange={(e) => seek(+e.target.value)} aria-label="Timeline" className="w-full accent-[#c2283f]" />
        <div className="flex justify-between text-[11px] text-[#f4e9dc]/50">
          <span className="tabular-nums">{fmt(time)} / {fmt(DURATION)}</span>
          {BEATS.slice(1).map(([t, n]) => <button key={n} onClick={() => seek(t)} className={`hover:text-[#e2556a] ${time >= t ? "text-[#f4e9dc]/90" : ""}`}>{n}</button>)}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button className={btn} onClick={toggle}>{playing ? "Pause" : "Play"}</button>
          <button className={btn} onClick={restart}>Restart</button>
          <button className={btn} onClick={fullscreen}>Fullscreen</button>
          {mode === "live" && (
            <select aria-label="Quality" value={quality} onChange={(e) => setQuality(e.target.value as Level)} className={`${btn} bg-[#0c0a0e]`}>
              <option value="auto">Auto quality</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
            </select>
          )}
          {mode === "live" && <button className={btn} aria-pressed={debug} onClick={() => setDebug(!debug)}>Debug</button>}
          <label className={`${btn} cursor-pointer`}>
            Soundtrack
            <input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (track) URL.revokeObjectURL(track); setTrack(URL.createObjectURL(f)); } }} />
          </label>
        </div>
        {track && (
          <label className="flex items-center justify-center gap-2 text-xs text-[#f4e9dc]/60">Audio offset (s)
            <input type="number" step={0.05} value={offset} onChange={(e) => setOffset(+e.target.value || 0)} className="w-20 rounded bg-white/5 px-2 py-1" />
          </label>
        )}
        <audio ref={audio} src={track ?? undefined} />
        <p className="text-center text-[11px] text-[#f4e9dc]/40">
          {mode === "film" ? "The cinematic render (540×960 review copy). Recorded keyboard effects are included." : "The same choreography, glyphs and baked physics, drawn in real time with simpler lighting."}
        </p>
        <nav aria-label="Downloads" className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-[#e2a0aa]">
          <a className="underline" href="film/UNSENT_MrGammoudi_sfx.mp4" download>Film with sound (7 MB)</a>
          <a className="underline" href="https://github.com/MrGammoudi123/im-sorry-/archive/refs/heads/main.zip">Source and reports</a>
        </nav>
        <p className="text-center text-xs tracking-[0.3em] text-[#f4e9dc]/60">{cfg.signature}</p>
      </section>
    </main>
  );
}

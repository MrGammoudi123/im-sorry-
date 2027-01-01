import { useEffect, useRef, useState } from "react";
import type { Engine, Level } from "./preview/engine";
import Studio from "./Studio";

const FILM = "film/UNSENT_MrGammoudi_sfx.mp4";
const SFX = "film/UNSENT_keyboard.m4a";
const DURATION = 30;

function PublicLive() {
  const [fallback, setFallback] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const player = useRef({ engine: null as Engine | null, t: 0, epoch: 0, running: false, audible: false, ended: false });

  const start = (withGesture: boolean) => {
    const p = player.current;
    const sound = audio.current;
    if (!p.engine || !sound) return;
    p.ended = false;
    p.t = 0;
    p.epoch = performance.now();
    p.running = true;
    sound.currentTime = 0;
    sound.muted = false;
    p.audible = false;
    void sound.play().then(() => { p.audible = true; }).catch(() => {
      // The live timeline keeps running silently if audible autoplay is blocked.
      p.audible = false;
      if (withGesture) p.epoch = performance.now();
    });
  };

  useEffect(() => {
    if (fallback) return;
    let dead = false, raf = 0, lastRender = 0, slowFrames = 0;
    let quality: Level = matchMedia("(pointer: coarse)").matches ? "low" : "medium";
    const p = player.current;
    const onSize = () => {
      const el = stage.current;
      if (el && p.engine) p.engine.setLevel(quality, Math.max(1, el.clientWidth), Math.max(1, el.clientHeight));
    };
    const fail = () => {
      if (dead) return;
      audio.current?.pause();
      setFallback(true);
    };
    const loop = (now: number) => {
      if (dead || !p.engine) return;
      raf = requestAnimationFrame(loop);
      if (!p.running) return;
      let pos = p.audible && audio.current ? audio.current.currentTime : (now - p.epoch) / 1000;
      if (p.audible && audio.current?.ended) pos = DURATION;
      p.t = Math.min(DURATION - 1 / 30, Math.max(0, pos));
      try { p.engine.render(p.t); } catch { fail(); return; }
      if (lastRender && now - lastRender > 55) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
      if (slowFrames > 12 && quality !== "low") {
        quality = "low"; slowFrames = 0; onSize();
      }
      lastRender = now;
      if (pos >= DURATION) { p.running = false; p.ended = true; }
    };
    const boot = async () => {
      try {
        const [{ Engine }, { createFilm }] = await Promise.all([import("./preview/engine"), import("./preview/load")]);
        if (dead || !canvas.current) return;
        p.engine = new Engine(canvas.current, createFilm());
        if (!p.engine.renderer.getContext().getExtension("EXT_color_buffer_float")) throw new Error("Floating render target unsupported");
        onSize();
        p.engine.render(0);
        start(false);
        raf = requestAnimationFrame(loop);
      } catch { fail(); }
    };
    const surface = canvas.current;
    surface?.addEventListener("webglcontextlost", fail);
    window.addEventListener("resize", onSize);
    document.addEventListener("fullscreenchange", onSize);
    void boot();
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      surface?.removeEventListener("webglcontextlost", fail);
      window.removeEventListener("resize", onSize);
      document.removeEventListener("fullscreenchange", onSize);
      audio.current?.pause();
      p.engine?.dispose();
      p.engine = null;
    };
  }, [fallback]);

  useEffect(() => {
    if (!fallback || !video.current) return;
    const v = video.current;
    v.muted = false;
    void v.play().catch(() => {
      v.muted = true;
      void v.play().catch(() => {});
    });
  }, [fallback]);

  const activate = () => {
    if (fallback) {
      const v = video.current;
      if (v && (v.muted || v.ended || v.paused)) {
        if (v.muted || v.ended) v.currentTime = 0;
        v.muted = false;
        void v.play().catch(() => { v.muted = true; void v.play().catch(() => {}); });
      }
    } else if (!player.current.audible || player.current.ended) start(true);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  return (
    <main
      className="fixed inset-0 flex items-center justify-center bg-black overflow-hidden"
      aria-label="UNSENT live 3D cinematic. Tap to enable sound or replay."
      data-mode={fallback ? "film-fallback" : "live-3d"}
      onPointerDown={activate}
      onDoubleClick={toggleFullscreen}
      onKeyDown={(event) => {
        if (event.key.toLowerCase() === "f") {
          event.preventDefault();
          toggleFullscreen();
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate();
        }
      }}
      tabIndex={0}
      style={{ outline: "none", touchAction: "manipulation" }}
    >
      <div ref={stage} className="relative w-full h-full overflow-hidden">
        {fallback ? (
          <video ref={video} src={FILM} poster="film/poster.jpg" playsInline preload="auto" disablePictureInPicture disableRemotePlayback className="absolute inset-0 block w-full h-full object-contain" aria-label="UNSENT film fallback" />
        ) : (
          <canvas ref={canvas} className="absolute inset-0 block w-full h-full" aria-label="UNSENT 3D scene" />
        )}
      </div>
      <audio ref={audio} src={SFX} preload="auto" />
    </main>
  );
}
export default function App() {
  return new URLSearchParams(window.location.search).has("studio")
    ? <Studio />
    : <PublicLive />;
}

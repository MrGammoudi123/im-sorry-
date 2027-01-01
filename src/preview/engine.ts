/** WebGL2 view of the production choreography: same Film.evaluate(), same baked physics, same glyph meshes. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { Film, UNLIT, GLASS, PETAL, type Inst } from "../choreography/film";
import levels from "../../config/preview.json";

export type Level = "low" | "medium" | "high";

const vertex = /* glsl */ `
attribute vec4 aColor; attribute vec3 aParam; uniform float uMirror;
varying vec3 vN, vW; varying vec4 vC; varying vec3 vP;
void main(){
  vec4 w = modelMatrix * instanceMatrix * vec4(position,1.0);
  mat3 m = mat3(instanceMatrix);
  vec3 s = vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2]));
  vN = m * (normal / s);
  vW = w.xyz; vC = aColor; vP = aParam;
  w.y = mix(w.y, -w.y, uMirror);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const fragment = /* glsl */ `
uniform vec3 uGlow; uniform float uGlowI, uKey, uRim, uFlash, uDim;
varying vec3 vN, vW; varying vec4 vC; varying vec3 vP;
void main(){
  float flags = vP.z; bool unlit = mod(floor(flags/4.0),2.0)>0.5; bool glass = mod(floor(flags/32.0),2.0)>0.5; bool petal = mod(floor(flags/2.0),2.0)>0.5;
  vec3 col = vC.rgb; float em = vP.x, ro = vP.y;
  vec3 c;
  if (unlit) c = col * em;
  else {
    vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
    float fr = pow(1.0 - max(dot(n,v),0.0), 5.0);
    if (glass) c = col*(0.55+em) + vec3(0.012,0.009,0.01)*exp(-pow((vW.x+vW.y*0.55-5.2)/0.75,2.0)) + vec3(0.03)*fr;
    else {
      vec3 K = normalize(vec3(-0.45,0.62,0.68)), R = normalize(vec3(0.62,0.38,-0.68)), F = normalize(vec3(0.72,0.05,0.69));
      float wrap = petal ? 0.35 : 0.06;
      c = col * mix(vec3(0.085,0.03,0.038), vec3(0.14,0.12,0.14), n.y*0.5+0.5);
      c += vec3(1.55,1.4,1.28)*uKey*col*0.75*clamp((dot(n,K)+wrap)/(1.0+wrap),0.0,1.0)*0.85;
      c += vec3(1.25,0.2,0.3)*uRim*col*0.75*clamp((dot(n,R)+wrap)/(1.0+wrap),0.0,1.0);
      c += vec3(0.26,0.22,0.3)*col*max(dot(n,F),0.0);
      c += vec3(0.5)*pow(max(dot(n,normalize(K+v)),0.0), mix(200.0,12.0,ro))*(1.0-ro)*max(dot(n,K),0.0);
      vec3 gd = uGlow - vW; float d2 = dot(gd,gd);
      c += col*vec3(1.0,0.36,0.36)*max(dot(n,gd*inversesqrt(d2+1e-4)),0.0)*uGlowI/(1.0+d2*0.42);
      c += col*vec3(0.5,0.24,0.22)*uFlash*0.5;
      c += col*em + vec3(0.8,0.2,0.25)*col*pow(1.0-max(dot(n,v),0.0),2.0)*0.45*uRim;
    }
  }
  gl_FragColor = vec4(c*uDim, vC.a);
}`;
const grade = {
  uniforms: { tDiffuse: { value: null }, uExposure: { value: 1 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uExposure; varying vec2 vUv;
  void main(){ vec2 q=vUv-0.5; vec3 c=texture2D(tDiffuse,vUv).rgb*uExposure*(1.0-0.65*(q.x*q.x*0.7+q.y*q.y*0.9))*0.92;
    c=(c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14); gl_FragColor=vec4(pow(clamp(c,0.0,1.0),vec3(1.0/2.2)),1.0);}`,
};

class Pool {
  mesh: THREE.InstancedMesh; mirror: THREE.InstancedMesh; color!: THREE.InstancedBufferAttribute; param!: THREE.InstancedBufferAttribute; cap = 0;
  constructor(private geo: THREE.BufferGeometry, private mat: THREE.Material, private mmat: THREE.Material, private scene: THREE.Scene, private order: number) {
    this.mesh = this.mirror = null as unknown as THREE.InstancedMesh;
  }
  ensure(n: number) {
    if (n <= this.cap) return;
    if (this.mesh) { this.scene.remove(this.mesh, this.mirror); this.mesh.geometry.dispose(); this.mesh.dispose(); this.mirror.dispose(); }
    this.cap = Math.max(8, Math.ceil(n * 1.4));
    const g = this.geo.clone();
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4);
    this.param = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    g.setAttribute("aColor", this.color); g.setAttribute("aParam", this.param);
    this.mesh = new THREE.InstancedMesh(g, this.mat, this.cap);
    this.mirror = new THREE.InstancedMesh(g, this.mmat, this.cap);
    this.mirror.instanceMatrix = this.mesh.instanceMatrix;
    this.mesh.frustumCulled = this.mirror.frustumCulled = false;
    this.mesh.renderOrder = this.order; this.mirror.renderOrder = -10;
    this.scene.add(this.mesh, this.mirror);
  }
}

export class Engine {
  renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(38, 9 / 16, 0.3, 300);
  private composer: EffectComposer; private bloom: UnrealBloomPass; private gradePass: ShaderPass;
  private pools = new Map<string, Pool>(); private geos: THREE.BufferGeometry[] = [];
  private uniforms = { uGlow: { value: new THREE.Vector3() }, uGlowI: { value: 0 }, uKey: { value: 1 }, uRim: { value: 1 }, uFlash: { value: 0 } };
  private lines: THREE.LineSegments; private linePos = new Float32Array(6 * 6000); private lineCol = new Float32Array(6 * 6000);
  private floor: THREE.Mesh; level: Level = "medium"; stats = { instances: 0, triangles: 0, evalMs: 0 };

  constructor(canvas: HTMLCanvasElement, public film: Film) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the grade pass owns the transfer curve
    this.renderer.setClearColor(new THREE.Color(0.0022, 0.0015, 0.0028));
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(this.linePos, 3));
    lg.setAttribute("color", new THREE.BufferAttribute(this.lineCol, 3));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 5;
    // translucent obsidian over the mirrored scene
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.004, 0.0026, 0.0038), transparent: true, opacity: 0.78, depthWrite: false }));
    this.floor.rotation.x = -Math.PI / 2; this.floor.renderOrder = -5;
    this.scene.add(this.lines, this.floor);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(270, 480), 0.24, 0.35, 0.72);
    this.composer.addPass(this.bloom);
    this.gradePass = new ShaderPass(grade);
    this.composer.addPass(this.gradePass);
  }

  setLevel(level: Level, width: number, height: number) {
    this.level = level;
    const l = levels.levels[level];
    // Full-window landscape rendering is bounded to roughly 1.6M pixels.
    const dpr = Math.min(window.devicePixelRatio || 1, l.dpr, Math.sqrt(1600000 / Math.max(1, width * height)));
    this.film.stride = l.stride;
    this.bloom.enabled = l.bloom;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr); this.composer.setSize(width, height);
    this.camera.aspect = width / height;
  }

  private geometry(i: number) {
    let g = this.geos[i];
    if (!g) {
      const m = this.film.lib.meshes[i];
      g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(m.pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(m.nrm, 3));
      g.setIndex(m.idx);
      this.geos[i] = g;
    }
    return g;
  }
  private pool(mesh: number, transparent: boolean) {
    const key = `${mesh}:${transparent}`;
    let p = this.pools.get(key);
    if (!p) {
      const make = (mirror: number) => new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent, depthWrite: !transparent, side: mirror ? THREE.BackSide : THREE.FrontSide,
        uniforms: { ...this.uniforms, uMirror: { value: mirror }, uDim: { value: mirror ? 0.6 : 1 } } });
      p = new Pool(this.geometry(mesh), make(0), make(1), this.scene, transparent ? 2 : 0);
      this.pools.set(key, p);
    }
    return p;
  }

  render(t: number) {
    const start = performance.now();
    const f = this.film.evaluate(t);
    this.stats.evalMs = performance.now() - start;
    const groups = new Map<Pool, Inst[]>();
    let tris = 0;
    for (const i of f.inst) {
      const p = this.pool(i.mesh, i.a < 0.995);
      const list = groups.get(p);
      if (list) list.push(i); else groups.set(p, [i]);
      tris += this.film.lib.meshes[i.mesh].idx.length / 3;
    }
    const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const reflect = levels.levels[this.level].reflection;
    for (const p of this.pools.values()) if (p.mesh) p.mesh.count = p.mirror.count = 0;
    for (const [p, list] of groups) {
      p.ensure(list.length);
      list.forEach((i, k) => {
        p.mesh.setMatrixAt(k, m.compose(pos.fromArray(i.p), q.fromArray(i.q), s.fromArray(i.s)));
        p.color.setXYZW(k, i.c[0], i.c[1], i.c[2], i.a);
        p.param.setXYZ(k, i.em, i.ro, i.flags & (UNLIT | GLASS | PETAL));
      });
      p.mesh.count = list.length; p.mirror.count = reflect ? list.length : 0;
      p.mesh.instanceMatrix.needsUpdate = p.color.needsUpdate = p.param.needsUpdate = true;
    }
    const n = Math.min(f.lines.length, 6000);
    for (let k = 0; k < n; k++) {
      const l = f.lines[k];
      this.linePos.set([...l.a, ...l.b], k * 6);
      this.lineCol.set([l.c[0] * 0.25, l.c[1] * 0.25, l.c[2] * 0.25, ...l.c], k * 6);
    }
    this.lines.geometry.setDrawRange(0, n * 2);
    this.lines.geometry.attributes.position.needsUpdate = this.lines.geometry.attributes.color.needsUpdate = true;
    this.uniforms.uGlow.value.fromArray(f.glow); this.uniforms.uGlowI.value = f.glowI;
    this.uniforms.uKey.value = f.light.key; this.uniforms.uRim.value = f.light.rim; this.uniforms.uFlash.value = f.light.flash;
    this.gradePass.uniforms.uExposure.value = f.light.exposure;
    this.camera.position.fromArray(f.cam.pos); // Maintain the original authored portrait framing on very narrow phones;
    // landscape screens render the extended scene instead of side borders.
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(f.cam.fov) / 2) * Math.max(1, (9 / 16) / this.camera.aspect))); this.camera.lookAt(...f.cam.target); this.camera.updateProjectionMatrix();
    this.composer.render();
    this.stats.instances = f.inst.length; this.stats.triangles = tris;
  }
  dispose() { this.renderer.dispose(); this.composer.dispose(); }
}

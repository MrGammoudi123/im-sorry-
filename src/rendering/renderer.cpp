// UNSENT software renderer. Reads a scene stream on stdin, writes rgb24 frames on stdout.
// MSAA rasteriser, shadow map, planar reflection, volumetric cones, depth of field, motion blur, bloom, ACES.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <vector>
using std::vector;
struct V { float x, y, z; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline V mulv(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline V norm(V a) { float l = std::sqrt(dot(a, a)); return l > 1e-9f ? a * (1 / l) : V{0, 0, 1}; }
static inline float clampf(float x, float a = 0, float b = 1) { return x < a ? a : x > b ? b : x; }

enum { SHARP = 1, PETAL = 2, UNLIT = 4, NOREFLECT = 8, NOSHADOW = 16, GLASS = 32 };
struct Mesh { vector<float> p, n; vector<uint32_t> i; };
struct Inst { int mesh, flags; V p; float q[4]; V s, c; float a, em, ro; V prev; };
struct Line { V a, b, c; float w; };
struct Cam { V pos, r, u, f; float focal; };
struct Globals { float cp[3], ct[3], fov, focus, aperture, pp[3], pt[3], pfov, exposure, key, rim, flash, fog, shafts, scrim, t, glow[3], glowI; };

static int W, H, S;
static vector<Mesh> meshes;
static Globals G;
static const int SN = 1536;
static vector<float> shadowMap(SN* SN);
static V LK, LR, LF, sr, su;
static const float SOFF[4][2] = {{0.375f, 0.125f}, {0.875f, 0.375f}, {0.125f, 0.625f}, {0.625f, 0.875f}};

static Cam makeCam(const float* p, const float* t, float fov, int h) {
  Cam c; c.pos = {p[0], p[1], p[2]};
  c.f = norm(V{t[0], t[1], t[2]} - c.pos); c.r = norm(cross(c.f, {0, 1, 0})); c.u = cross(c.r, c.f);
  c.focal = (h * 0.5f) / std::tan(fov * 3.14159265f / 360.f);
  return c;
}
static inline V rot(const float* q, V v) {
  V u{q[0], q[1], q[2]}; V t = cross(u, v) * 2;
  return v + t * q[3] + cross(u, t);
}
static float shadowAt(V p) {
  V d = p - V{0, 8, 0};
  float u = (dot(d, sr) / 13.f * 0.5f + 0.5f) * SN, v = (dot(d, su) / 13.f * 0.5f + 0.5f) * SN, z = dot(d, LK) + 0.09f;
  float s = 0;
  for (int k = 0; k < 4; k++) {
    int x = (int)(u + (k & 1 ? 1.4f : -1.4f)), y = (int)(v + (k & 2 ? 1.4f : -1.4f));
    if (x < 0 || y < 0 || x >= SN || y >= SN) s += 1; else s += z >= shadowMap[y * SN + x] ? 1.f : 0.f;
  }
  return s * 0.25f;
}
static V envmap(V r) {
  float h = r.y * 0.5f + 0.5f;
  V c = V{0.018f, 0.006f, 0.010f} * (1 - h) + V{0.035f, 0.032f, 0.045f} * h;
  float a = std::max(0.f, dot(r, norm({-0.35f, 0.45f, 0.82f}))), b = std::max(0.f, dot(r, norm({0.8f, 0.15f, 0.25f})));
  float a8 = a * a; a8 *= a8; a8 *= a8; float a32 = a8 * a8; a32 *= a32;
  float b8 = b * b; b8 *= b8; b8 *= b8;
  float top = std::max(0.f, r.y); top *= top; top *= top;
  return c + V{1.0f, 0.86f, 0.74f} * (a32 * 1.5f + top * 0.12f) + V{0.9f, 0.08f, 0.17f} * (b8 * 0.9f);
}
static V shade(const Inst& in, V wp, V n, V view) {
  if (in.flags & UNLIT) return in.c * in.em;
  n = norm(n);
  V v = norm(view - wp);
  float nv = std::max(0.f, dot(n, v));
  float fr = 1 - nv; float fr5 = fr * fr * fr * fr * fr;
  V R = n * (2 * dot(n, v)) - v;
  V glowP{G.glow[0], G.glow[1], G.glow[2]};
  V gd = glowP - wp; float d2 = dot(gd, gd); V gl = gd * (1 / std::sqrt(d2 + 1e-5f));
  float gAtt = G.glowI / (1 + d2 * 0.42f);
  V gcol{1.0f, 0.36f, 0.36f};
  if (in.flags & GLASS) {
    float streak = std::exp(-std::pow((wp.x + wp.y * 0.55f - 5.2f) / 0.75f, 2.f)) + 0.6f * std::exp(-std::pow((wp.x + wp.y * 0.55f - 10.6f) / 0.28f, 2.f));
    V c = in.c * (0.55f + in.em) + V{0.8f, 0.6f, 0.65f} * (streak * 0.016f) + envmap(R) * (0.04f + 0.6f * fr5);
    return c + mulv(in.c, gcol) * (gAtt * 0.5f);
  }
  float ro = clampf(in.ro, 0.08f, 1);
  float sh = shadowAt(wp + n * 0.035f);
  float ex = 2.f / (ro * ro * ro) - 1.f; ex = clampf(ex, 6, 900);
  float sn = (ex + 8) / 60.f;
  bool petal = in.flags & PETAL;
  float wrap = petal ? 0.35f : 0.06f;
  auto lit = [&](V L, V col, float shadow) {
    float nl = clampf((dot(n, L) + wrap) / (1 + wrap));
    V h = norm(L + v);
    float nh = std::max(0.f, dot(n, h));
    float sp = nh > 0.5f ? std::pow(nh, ex) * sn * (0.04f + 0.5f * fr5) * std::max(0.f, dot(n, L)) : 0;
    return mulv(col, in.c * (nl * 0.75f) + V{sp, sp, sp}) * shadow;
  };
  float h = n.y * 0.5f + 0.5f;
  V amb = V{0.085f, 0.030f, 0.038f} * (1 - h) + V{0.14f, 0.12f, 0.14f} * h;
  V c = mulv(in.c, amb);
  c = c + lit(LK, V{1.55f, 1.40f, 1.28f} * G.key, 0.22f + 0.78f * sh);
  c = c + lit(LR, V{1.25f, 0.20f, 0.30f} * G.rim, 1);
  c = c + lit(LF, V{0.26f, 0.22f, 0.30f}, 1);
  c = c + lit(gl, gcol * gAtt, 1);
  if (G.flash > 0.01f) c = c + mulv(in.c, V{0.5f, 0.24f, 0.22f}) * (G.flash * (0.35f + 0.65f * std::max(0.f, n.z)) * 0.7f);
  c = c + envmap(R) * ((0.035f + 0.4f * fr5) * (1 - ro) * (0.4f + 0.6f * sh));
  c = c + in.c * in.em;
  if (petal) { // light transmitted through thin petals
    float back = std::max(0.f, -dot(n, LR)) * 0.5f + std::pow(std::max(0.f, -dot(v, LR)), 3.f) * 0.4f + fr * fr * 0.35f;
    c = c + mulv(in.c, V{1.2f, 0.35f, 0.4f}) * (back * G.rim * 0.34f);
  } else c = c + mulv(in.c + V{0.03f, 0.0f, 0.005f}, V{0.8f, 0.2f, 0.25f}) * (fr * fr * 0.45f * G.rim);
  return c;
}

struct Target { int w, h, s; vector<float> iz; vector<V> col; vector<uint16_t> id; };
struct SV { float x, y, iz; V wp, n; };

// opaque / blended triangle raster with per-pixel shading and per-sample coverage
static void drawInstance(Target& T, const Inst& in, int instId, const Cam& cam, const Cam& shadeCam, bool mirror, bool blend) {
  const Mesh& m = meshes[in.mesh];
  size_t nv = m.p.size() / 3;
  static vector<SV> tv; static vector<uint8_t> ok;
  tv.resize(nv); ok.resize(nv);
  float minx = 1e9f, maxx = -1e9f, miny = 1e9f, maxy = -1e9f;
  for (size_t k = 0; k < nv; k++) {
    V l{m.p[k * 3] * in.s.x, m.p[k * 3 + 1] * in.s.y, m.p[k * 3 + 2] * in.s.z};
    V wp = rot(in.q, l) + in.p;
    V nl{m.n[k * 3] / in.s.x, m.n[k * 3 + 1] / in.s.y, m.n[k * 3 + 2] / in.s.z};
    SV& s = tv[k]; s.wp = wp; s.n = rot(in.q, nl);
    V d = (mirror ? V{wp.x, -wp.y, wp.z} : wp) - cam.pos;
    float z = dot(d, cam.f);
    ok[k] = z > 0.3f;
    if (!ok[k]) continue;
    s.iz = 1 / z; s.x = T.w * 0.5f + dot(d, cam.r) * cam.focal * s.iz; s.y = T.h * 0.5f - dot(d, cam.u) * cam.focal * s.iz;
    minx = std::min(minx, s.x); maxx = std::max(maxx, s.x); miny = std::min(miny, s.y); maxy = std::max(maxy, s.y);
  }
  if (maxx < 0 || maxy < 0 || minx > T.w || miny > T.h) return;
  for (size_t t = 0; t < m.i.size(); t += 3) {
    uint32_t a = m.i[t], b = m.i[t + 1], c = m.i[t + 2];
    if (!ok[a] || !ok[b] || !ok[c]) continue;
    const SV &A = tv[a], &B = tv[b], &C = tv[c];
    float area = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
    if (mirror ? area <= 1e-6f : area >= -1e-6f) continue;
    int x0 = std::max(0, (int)std::floor(std::min({A.x, B.x, C.x}))), x1 = std::min(T.w - 1, (int)std::floor(std::max({A.x, B.x, C.x})));
    int y0 = std::max(0, (int)std::floor(std::min({A.y, B.y, C.y}))), y1 = std::min(T.h - 1, (int)std::floor(std::max({A.y, B.y, C.y})));
    if (x0 > x1 || y0 > y1) continue;
    float ia = 1 / area;
    // barycentric gradients
    float l0x = (B.y - C.y) * ia, l0y = (C.x - B.x) * ia, l1x = (C.y - A.y) * ia, l1y = (A.x - C.x) * ia;
    for (int y = y0; y <= y1; y++) {
      for (int x = x0; x <= x1; x++) {
        int base = (y * T.w + x) * T.s;
        unsigned mask = 0; float z[4];
        for (int k = 0; k < T.s; k++) {
          float px = x + (T.s == 1 ? 0.5f : SOFF[k][0]), py = y + (T.s == 1 ? 0.5f : SOFF[k][1]);
          float w0 = (px - B.x) * l0x + (py - B.y) * l0y, w1 = (px - C.x) * l1x + (py - C.y) * l1y, w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          z[k] = w0 * A.iz + w1 * B.iz + w2 * C.iz;
          if (z[k] > T.iz[base + k]) mask |= 1u << k;
        }
        if (!mask) continue;
        float px = x + 0.5f, py = y + 0.5f;
        float w0 = (px - B.x) * l0x + (py - B.y) * l0y, w1 = (px - C.x) * l1x + (py - C.y) * l1y;
        w0 = clampf(w0); w1 = clampf(w1, 0, 1 - w0);
        float w2 = 1 - w0 - w1;
        float q0 = w0 * A.iz, q1 = w1 * B.iz, q2 = w2 * C.iz, iq = 1 / (q0 + q1 + q2);
        V wp = (A.wp * q0 + B.wp * q1 + C.wp * q2) * iq, n = A.n * q0 + B.n * q1 + C.n * q2;
        V col = shade(in, wp, n, shadeCam.pos);
        for (int k = 0; k < T.s; k++) if (mask & (1u << k)) {
          if (blend) {
            T.col[base + k] = T.col[base + k] * (1 - in.a) + col * in.a;
            if ((in.flags & SHARP) && in.a > 0.5f) T.id[base + k] = (uint16_t)instId;
          } else { T.col[base + k] = col; T.iz[base + k] = z[k]; T.id[base + k] = (uint16_t)instId; }
        }
      }
    }
  }
}

static void renderShadow(const vector<Inst>& inst) {
  std::fill(shadowMap.begin(), shadowMap.end(), -1e9f);
  vector<V> s; vector<float> d;
  for (const Inst& in : inst) {
    if ((in.flags & (NOSHADOW | UNLIT | GLASS)) || in.a < 0.6f) continue;
    const Mesh& m = meshes[in.mesh];
    size_t nv = m.p.size() / 3; s.resize(nv);
    for (size_t k = 0; k < nv; k++) {
      V wp = rot(in.q, {m.p[k * 3] * in.s.x, m.p[k * 3 + 1] * in.s.y, m.p[k * 3 + 2] * in.s.z}) + in.p - V{0, 8, 0};
      s[k] = {(dot(wp, sr) / 13.f * 0.5f + 0.5f) * SN, (dot(wp, su) / 13.f * 0.5f + 0.5f) * SN, dot(wp, LK)};
    }
    for (size_t t = 0; t < m.i.size(); t += 3) {
      V A = s[m.i[t]], B = s[m.i[t + 1]], C = s[m.i[t + 2]];
      float area = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
      if (std::fabs(area) < 1e-5f) continue;
      int x0 = std::max(0, (int)std::min({A.x, B.x, C.x})), x1 = std::min(SN - 1, (int)std::max({A.x, B.x, C.x}));
      int y0 = std::max(0, (int)std::min({A.y, B.y, C.y})), y1 = std::min(SN - 1, (int)std::max({A.y, B.y, C.y}));
      for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
        float px = x + 0.5f, py = y + 0.5f;
        float w0 = ((C.x - B.x) * (py - B.y) - (C.y - B.y) * (px - B.x)) / area, w1 = ((A.x - C.x) * (py - C.y) - (A.y - C.y) * (px - C.x)) / area, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        float z = w0 * A.z + w1 * B.z + w2 * C.z; // nearer to the light = larger
        float& o = shadowMap[y * SN + x];
        if (z > o) o = z;
      }
    }
  }
}

static float hashf(int x, int y, int z) { uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)z * 2246822519u; h = (h ^ (h >> 13)) * 1274126177u; return (float)((h ^ (h >> 16)) & 0xffffff) / 16777215.f; }
static float vnoise(V p) {
  int x = (int)std::floor(p.x), y = (int)std::floor(p.y), z = (int)std::floor(p.z);
  float fx = p.x - x, fy = p.y - y, fz = p.z - z;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  auto L = [](float a, float b, float t) { return a + (b - a) * t; };
  return L(L(L(hashf(x, y, z), hashf(x + 1, y, z), fx), L(hashf(x, y + 1, z), hashf(x + 1, y + 1, z), fx), fy),
           L(L(hashf(x, y, z + 1), hashf(x + 1, y, z + 1), fx), L(hashf(x, y + 1, z + 1), hashf(x + 1, y + 1, z + 1), fx), fy), fz);
}
static V cone(V p, V apex, V dir, float cosA, V col) {
  V d = p - apex; float l = std::sqrt(dot(d, d)); float c = dot(d, dir) / l;
  if (c < cosA) return {0, 0, 0};
  float k = (c - cosA) / (1 - cosA); k = k * k * (3 - 2 * k);
  return col * (k / (1 + l * l * 0.004f));
}

static void blurBox(vector<V>& b, int w, int h, int r) {
  vector<V> line(std::max(w, h));
  for (int pass = 0; pass < 2; pass++) {
    for (int y = 0; y < h; y++) {
      V acc{0, 0, 0};
      for (int x = -r; x <= r; x++) acc = acc + b[y * w + std::min(w - 1, std::max(0, x))];
      for (int x = 0; x < w; x++) { line[x] = acc * (1.f / (2 * r + 1)); acc = acc + b[y * w + std::min(w - 1, x + r + 1)] - b[y * w + std::max(0, x - r)]; }
      for (int x = 0; x < w; x++) b[y * w + x] = line[x];
    }
    for (int x = 0; x < w; x++) {
      V acc{0, 0, 0};
      for (int y = -r; y <= r; y++) acc = acc + b[std::min(h - 1, std::max(0, y)) * w + x];
      for (int y = 0; y < h; y++) { line[y] = acc * (1.f / (2 * r + 1)); acc = acc + b[std::min(h - 1, y + r + 1) * w + x] - b[std::max(0, y - r) * w + x]; }
      for (int y = 0; y < h; y++) b[y * w + x] = line[y];
    }
  }
}
static inline V sampleB(const vector<V>& b, int w, int h, float x, float y) {
  x = clampf(x - 0.5f, 0, w - 1.001f); y = clampf(y - 0.5f, 0, h - 1.001f);
  int ix = (int)x, iy = (int)y; float fx = x - ix, fy = y - iy;
  const V* p = &b[iy * w + ix];
  return (p[0] * (1 - fx) + p[1] * fx) * (1 - fy) + (p[w] * (1 - fx) + p[w + 1] * fx) * fy;
}

static bool readN(void* p, size_t n) { return fread(p, 1, n, stdin) == n; }

int main() {
  uint32_t hdr[4];
  if (!readN(hdr, 16)) return 1;
  W = hdr[1]; H = hdr[2]; S = hdr[3];
  LK = norm({-0.45f, 0.62f, 0.68f}); LR = norm({0.62f, 0.38f, -0.68f}); LF = norm({0.72f, 0.05f, 0.69f});
  sr = norm(cross(LK, {0, 1, 0})); su = cross(sr, LK);
  Target T{W, H, S, {}, {}, {}}, R{W / 2, H / 2, 1, {}, {}, {}};
  vector<uint8_t> out(W * H * 3);
  int QW = W / 4, QH = H / 4;
  uint32_t magic;
  while (readN(&magic, 4)) {
    uint32_t nm; readN(&nm, 4);
    for (uint32_t k = 0; k < nm; k++) {
      uint32_t nv, ni; readN(&nv, 4); readN(&ni, 4);
      Mesh m; m.p.resize(nv * 3); m.n.resize(nv * 3); m.i.resize(ni);
      readN(m.p.data(), nv * 12); readN(m.n.data(), nv * 12); readN(m.i.data(), ni * 4);
      meshes.push_back(std::move(m));
    }
    readN(&G, sizeof(G));
    uint32_t n; readN(&n, 4);
    vector<float> raw(n * 21); readN(raw.data(), raw.size() * 4);
    vector<Inst> inst(n);
    for (uint32_t k = 0; k < n; k++) {
      const float* f = &raw[k * 21];
      inst[k] = {(int)f[0], (int)f[1], {f[2], f[3], f[4]}, {f[5], f[6], f[7], f[8]}, {f[9], f[10], f[11]}, {f[12], f[13], f[14]}, f[15], f[16], f[17], {f[18], f[19], f[20]}};
    }
    uint32_t nl; readN(&nl, 4);
    vector<Line> lines(nl);
    if (nl) readN(lines.data(), nl * sizeof(Line));

    Cam cam = makeCam(G.cp, G.ct, G.fov, H), pcam = makeCam(G.pp, G.pt, G.pfov, H), half = makeCam(G.cp, G.ct, G.fov, H / 2);
    renderShadow(inst);

    vector<std::pair<float, int>> op, tr;
    for (uint32_t k = 0; k < n; k++) {
      float z = dot(inst[k].p - cam.pos, cam.f);
      (inst[k].a >= 0.995f ? op : tr).push_back({z, (int)k});
    }
    std::sort(op.begin(), op.end());
    std::sort(tr.begin(), tr.end(), [](auto& a, auto& b) { return a.first > b.first; });

    // mirrored pass for the obsidian floor
    R.iz.assign(R.w * R.h, 0); R.col.assign(R.w * R.h, V{0.004f, 0.002f, 0.004f}); R.id.assign(R.w * R.h, 0);
    for (auto& o : op) if (!(inst[o.second].flags & NOREFLECT)) drawInstance(R, inst[o.second], o.second, half, cam, true, false);
    blurBox(R.col, R.w, R.h, std::max(1, W / 270));

    // background and floor
    T.iz.assign((size_t)W * H * S, 0); T.col.assign((size_t)W * H * S, V{0, 0, 0}); T.id.assign((size_t)W * H * S, 65535);
    V glowP{G.glow[0], G.glow[1], G.glow[2]};
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      V d = cam.f + cam.r * ((x + 0.5f - W * 0.5f) / cam.focal) + cam.u * ((H * 0.5f - y - 0.5f) / cam.focal);
      V dn = norm(d);
      // obsidian void with a faint burgundy horizon behind the story
      float band = std::exp(-std::pow((dn.y + 0.02f) / 0.28f, 2.f)) * std::max(0.f, -dn.z);
      V c = V{0.0022f, 0.0015f, 0.0028f} + V{0.012f, 0.0018f, 0.0045f} * (band * (0.5f + G.flash));
      float iz = 0;
      if (d.y < -1e-5f) {
        float t = -cam.pos.y / d.y;
        if (t > 0.3f && t < 140) {
          V p = cam.pos + d * t;
          float rough = vnoise(p * 2.2f);
          float sh = shadowAt(p);
          V gd = glowP - p; float d2 = dot(gd, gd);
          V base = V{0.0040f, 0.0026f, 0.0038f} * (0.55f + 0.65f * sh) + V{0.05f, 0.008f, 0.012f} * (G.glowI / (1 + d2 * 0.25f) * 0.35f);
          base = base + V{0.010f, 0.0045f, 0.005f} * (G.key * sh * std::exp(-(p.x * p.x + p.z * p.z) / 30.f));
          float nv = std::max(0.f, -dn.y); float fr = 0.16f + 0.62f * std::pow(1 - nv, 4.f);
          V refl = sampleB(R.col, R.w, R.h, (x + (rough - 0.5f) * W * 0.006f) * 0.5f, (y + (vnoise(p * 5.f) - 0.5f) * H * 0.004f) * 0.5f);
          float far = std::exp(-std::max(0.f, t - 22) * 0.09f);
          c = c * (1 - far) + (base + refl * fr) * far;
          iz = t < 44 ? 1 / t : 0; // t is view depth because d has unit forward component
        }
      }
      for (int k = 0; k < S; k++) { T.col[((size_t)y * W + x) * S + k] = c; T.iz[((size_t)y * W + x) * S + k] = iz; }
    }
    for (auto& o : op) drawInstance(T, inst[o.second], o.second, cam, cam, false, false);
    for (auto& o : tr) drawInstance(T, inst[o.second], o.second, cam, cam, false, true);

    // resolve
    vector<V> img(W * H); vector<float> depth(W * H); vector<uint16_t> pid(W * H);
    for (int i = 0; i < W * H; i++) {
      V c{0, 0, 0}; float mz = 0; int id = 65535;
      for (int k = 0; k < S; k++) {
        size_t j = (size_t)i * S + k; c = c + T.col[j]; if (T.iz[j] > mz) mz = T.iz[j];
        if (T.id[j] != 65535 && (id == 65535 || (inst[T.id[j]].flags & SHARP))) id = T.id[j];
      }
      float fogk = mz > 0 ? 1 - std::exp(-std::max(0.f, 1 / mz - G.focus * 1.05f) * 0.018f * G.fog) : 0;
      img[i] = c * (1.f / S) * (1 - fogk) + V{0.006f, 0.0022f, 0.0045f} * fogk;
      depth[i] = mz > 0 ? 1 / mz : 200; pid[i] = (uint16_t)id;
    }

    // volumetric light cones, quarter resolution, depth aware
    if (G.shafts > 0.01f) {
      vector<V> vol(QW * QH);
      V a1{-8, 24, -5}, d1 = norm(V{0, 5, 0} - a1), a2{9, 19, -9}, d2 = norm(V{-1, 5, 0} - a2);
      for (int y = 0; y < QH; y++) for (int x = 0; x < QW; x++) {
        V d = cam.f + cam.r * (((x + 0.5f) * 4 - W * 0.5f) / cam.focal) + cam.u * ((H * 0.5f - (y + 0.5f) * 4) / cam.focal);
        float tmax = std::min(depth[(y * 4 + 2) * W + x * 4 + 2], 48.f);
        V acc{0, 0, 0}; const int N = 18; float t0 = 5, step = std::max(0.f, tmax - t0) / N;
        float jit = hashf(x, y, 7);
        for (int k = 0; k < N; k++) {
          V p = cam.pos + d * (t0 + (k + jit) * step);
          if (p.y < 0) break;
          V c = cone(p, a1, d1, 0.972f, V{0.85f, 0.62f, 0.52f}) + cone(p, a2, d2, 0.962f, V{0.9f, 0.06f, 0.16f});
          if (c.x > 0) { float nz = vnoise(p * 0.55f + V{G.t * 0.11f, -G.t * 0.07f, 0}); c = c * (0.35f + 1.3f * nz * nz); acc = acc + c * step; }
        }
        vol[y * QW + x] = acc * (0.0042f * G.shafts);
      }
      blurBox(vol, QW, QH, 2);
      for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) img[y * W + x] = img[y * W + x] + sampleB(vol, QW, QH, (x + 0.5f) * 0.25f, (y + 0.5f) * 0.25f);
    }

    // per-instance screen velocity (180 degree shutter)
    vector<float> vx(n, 0), vy(n, 0);
    for (uint32_t k = 0; k < n; k++) {
      if (inst[k].flags & SHARP) continue;
      V d = inst[k].p - cam.pos, e = inst[k].prev - pcam.pos; float z = dot(d, cam.f), pz = dot(e, pcam.f);
      if (z < 0.5f || pz < 0.5f) continue;
      float x = (dot(d, cam.r) / z - dot(e, pcam.r) / pz) * cam.focal * 0.5f, y = -(dot(d, cam.u) / z - dot(e, pcam.u) / pz) * cam.focal * 0.5f;
      float l = std::sqrt(x * x + y * y), mx = W * 0.022f;
      if (l > mx) { x *= mx / l; y *= mx / l; }
      vx[k] = x; vy[k] = y;
    }
    vector<V> mb = img;
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      int i = y * W + x; if (pid[i] == 65535) continue;
      float ax = vx[pid[i]], ay = vy[pid[i]];
      if (ax * ax + ay * ay < 2.5f) continue;
      V acc{0, 0, 0};
      for (int k = 0; k < 9; k++) { float s = k / 8.f - 0.5f; acc = acc + img[std::min(H - 1, std::max(0, (int)(y + ay * s))) * W + std::min(W - 1, std::max(0, (int)(x + ax * s)))]; }
      mb[i] = acc * (1.f / 9);
    }

    // depth of field (gather); essential typography is exempt
    vector<float> coc(W * H);
    for (int i = 0; i < W * H; i++) {
      bool sharp = pid[i] != 65535 && (inst[pid[i]].flags & SHARP);
      float z = depth[i];
      coc[i] = sharp ? 0 : std::min(H * 0.0095f, G.aperture * 0.013f * H * std::fabs(z - G.focus) / z);
    }
    img = mb;
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      int i = y * W + x; float r = coc[i];
      if (r < 1.2f) continue;
      V acc = mb[i]; float wsum = 1;
      float a = hashf(x, y, 3) * 6.283f;
      const int N = 28;
      for (int k = 1; k <= N; k++) {
        float rr = r * std::sqrt((k - 0.3f) / N); a += 2.39996f;
        int sx = std::min(W - 1, std::max(0, (int)(x + std::cos(a) * rr + 0.5f))), sy = std::min(H - 1, std::max(0, (int)(y + std::sin(a) * rr + 0.5f)));
        int j = sy * W + sx;
        float w = (depth[j] > depth[i] - 0.5f || coc[j] > rr) ? (pid[j] != 65535 && (inst[pid[j]].flags & SHARP) ? 0.1f : 1.f) : 0.15f;
        acc = acc + mb[j] * w; wsum += w;
      }
      img[i] = acc * (1 / wsum);
    }

    // emissive trails and sparks
    for (const Line& l : lines) {
      V da = l.a - cam.pos, db = l.b - cam.pos; float za = dot(da, cam.f), zb = dot(db, cam.f);
      if (za < 0.4f || zb < 0.4f) continue;
      float ax = W * 0.5f + dot(da, cam.r) / za * cam.focal, ay = H * 0.5f - dot(da, cam.u) / za * cam.focal;
      float bx = W * 0.5f + dot(db, cam.r) / zb * cam.focal, by = H * 0.5f - dot(db, cam.u) / zb * cam.focal;
      float rad = l.w * cam.focal / (za + zb) * 2 * 0.5f, k = 1;
      if (rad < 0.7f) { k = rad / 0.7f; rad = 0.7f; }
      int x0 = std::max(0, (int)(std::min(ax, bx) - rad - 1)), x1 = std::min(W - 1, (int)(std::max(ax, bx) + rad + 1));
      int y0 = std::max(0, (int)(std::min(ay, by) - rad - 1)), y1 = std::min(H - 1, (int)(std::max(ay, by) + rad + 1));
      float ex = bx - ax, ey = by - ay, e2 = ex * ex + ey * ey + 1e-6f;
      for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
        float t = clampf(((x + 0.5f - ax) * ex + (y + 0.5f - ay) * ey) / e2);
        float dx = x + 0.5f - ax - ex * t, dy = y + 0.5f - ay - ey * t, d = std::sqrt(dx * dx + dy * dy);
        float cov = clampf(rad + 0.5f - d);
        if (cov <= 0 || za + (zb - za) * t > depth[y * W + x] + 0.15f) continue;
        img[y * W + x] = img[y * W + x] + l.c * (cov * k * (0.35f + 0.65f * t));
      }
    }

    // bloom pyramid
    vector<V> b1(QW * QH);
    for (int y = 0; y < QH; y++) for (int x = 0; x < QW; x++) {
      V c{0, 0, 0};
      for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) c = c + img[(y * 4 + j) * W + x * 4 + i];
      c = c * (1.f / 16);
      float lum = std::max(c.x, std::max(c.y, c.z));
      float k = lum > 1e-4f ? std::max(0.f, lum - 0.42f) / lum : 0;
      b1[y * QW + x] = c * k;
    }
    int r = std::max(1, QW / 110);
    blurBox(b1, QW, QH, r);
    vector<V> b2 = b1; blurBox(b2, QW, QH, r * 4);
    vector<V> b3 = b2; blurBox(b3, QW, QH, r * 12);

    // grade
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      int i = y * W + x;
      float u = (x + 0.5f) * 0.25f, v = (y + 0.5f) * 0.25f;
      V c = img[i] + sampleB(b1, QW, QH, u, v) * 0.30f + sampleB(b2, QW, QH, u, v) * 0.22f + sampleB(b3, QW, QH, u, v) * 0.18f;
      float nx = (x - W * 0.5f) / H, ny = (y - H * 0.5f) / H;
      float vig = 1 - 0.65f * (nx * nx * 2.2f + ny * ny * 0.9f);
      float fy = (float)y / H;
      bool sharp = pid[i] != 65535 && (inst[pid[i]].flags & SHARP);
      float scr = 1;
      if (!sharp && G.scrim > 0) { float band = std::exp(-std::pow((fy - 0.815f) / 0.075f, 4.f)); scr = 1 - 0.72f * G.scrim * band; }
      c = c * (G.exposure * vig * scr);
      float ch[3] = {c.x, c.y, c.z};
      float dith = hashf(x, y, (int)(G.t * 60)) - 0.5f;
      for (int k = 0; k < 3; k++) {
        float a = ch[k] * 0.92f;
        float m = (a * (2.51f * a + 0.03f)) / (a * (2.43f * a + 0.59f) + 0.14f);
        float s = std::pow(clampf(m), 1 / 2.2f) * 255.f + dith * 0.9f;
        out[i * 3 + k] = (uint8_t)clampf(s + 0.5f, 0, 255);
      }
    }
    fwrite(out.data(), 1, out.size(), stdout);
    fflush(stdout);
  }
  return 0;
}

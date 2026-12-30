// BubbiPet WebGL2 Real-Time 3D Procedural Pet Renderer.
// Zero external dependencies. Runs at 60fps for both the 3D Stage and the 3D Cursor Follower.
(function (global) {
  "use strict";

  const PI = Math.PI;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
  const frac = x => x - Math.floor(x);
  const wrapAngle = a => { while (a > PI) a -= 2 * PI; while (a < -PI) a += 2 * PI; return a; };
  const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function hexRgb(hex) {
    const h = (hex || "#F5BE68").replace("#", "");
    const n = parseInt(h.length === 6 ? h : "F5BE68", 16) || 0xF5BE68;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  const PAT_MAP = {
    solid: 0, tabby: 1, tuxedo: 2, patches: 3, points: 4, spots: 5,
    bicolorTabby: 6, goldenShaded: 7, silverShaded: 8, calico3: 9,
    cow: 10, bicolorPoints: 11, wrinkled: 12, bengal: 13, tortie: 14,
    mitted: 15, masked: 16, gradient: 17
  };
  const ANIMAL_MAP = { cat: 0, fox: 1, bunny: 2, bear: 3, dog: 4, panda: 5, penguin: 6, hamster: 7, capybara: 8 };

  const VS_SRC = `#version 300 es
  precision highp float;
  void main() {
    vec2 p = vec2(float((gl_VertexID & 1) << 1), float(gl_VertexID & 2));
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

  const FS_SRC = `#version 300 es
  precision highp float;
  out vec4 fragColor;

  uniform sampler2D uPrims; // width=5 (a,b,sh,up,info), height=64
  uniform sampler2D uCoatTex;
  uniform int uHasCoat;
  uniform vec4 uView, uHeadC, uHeadF, uHeadL, uHeadU;
  uniform vec4 uFur, uFur2, uFur3, uEye, uEye2, uPupil, uOutline, uLineC, uInner, uAcc;
  uniform vec4 uP1, uP2, uP3, uP4, uP5, uP7, uP8;

  float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
  float cone(vec2 p, vec2 a, vec2 b, float ra, float rb) {
    vec2 ba = b - a; float l2 = dot(ba, ba), dr = ra - rb;
    if (l2 <= dr * dr + 1e-4) return min(length(p - a) - ra, length(p - b) - rb);
    float l = sqrt(l2); vec2 d = ba / l, q = p - a;
    vec2 w = vec2(abs(cross2(d, q)), dot(d, q));
    float s = dr / l, c = sqrt(max(0.0, 1.0 - s * s)), k = dot(w, vec2(-s, c));
    if (k < 0.0) return length(w) - ra;
    if (k > c * l) return length(w - vec2(0.0, l)) - rb;
    return dot(w, vec2(c, s)) - ra;
  }
  float smin(float a, float b, float k) {
    if (k < 0.01) return min(a, b);
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
  }
  float cover(float d, float aa) { return clamp(0.5 - d / aa, 0.0, 1.0); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }

  void main() {
    float s = uView.x, aa = 1.35 / s;
    vec2 p = gl_FragCoord.xy / s;
    int n = int(uView.z + 0.5);

    float D = 1e3, best = -1e4, nearest = 1e3, S = 1e3, dh = 1e3, headZ = -1e4, dl = 1e3, legZ = -1e4;
    float dEar = 1e3, dEar2 = 1e3, contact = 1e3;
    int win = 0, near = 0; float wt = 0.0, nt = 0.0; vec3 nrm = vec3(0.0, 0.0, 1.0);

    vec2 L2 = uHeadL.xy, U2 = uHeadU.xy;
    vec2 dpH = p - uHeadC.xy;
    float dyH = dot(dpH, U2) / max(uHeadC.w, 1e-3);
    float fWid = uP5.y > 0.1 ? uP5.y : 1.0, jChub = uP5.z;
    float cheekBell = 1.0 + jChub * 0.24 * smoothstep(0.55, -0.28, dyH) * smoothstep(-1.18, -0.32, dyH);
    float headSx = fWid * cheekBell, headSy = 1.0 - jChub * 0.08;
    vec2 pHead = p - L2 * (dot(dpH, L2) * (1.0 - 1.0 / headSx)) - U2 * (dot(dpH, U2) * (1.0 - 1.0 / headSy));
    float headK = min(1.0, min(headSx, headSy));

    for (int i = 0; i < 64; i++) {
      if (i >= n) break;
      vec4 qa = texelFetch(uPrims, ivec2(0, i), 0);
      vec4 qb = texelFetch(uPrims, ivec2(1, i), 0);
      vec4 qsh = texelFetch(uPrims, ivec2(2, i), 0);
      vec4 qup = texelFetch(uPrims, ivec2(3, i), 0);
      vec4 qin = texelFetch(uPrims, ivec2(4, i), 0);
      int part = int(qin.x + 0.5);
      vec2 pEval = (part == 2) ? pHead : p;
      float d = cone(pEval, qa.xy, qb.xy, qa.w, qb.w) * (part == 2 ? headK : 1.0);
      D = smin(D, d, qup.w);
      vec2 ba = qb.xy - qa.xy;
      float t = clamp(dot(pEval - qa.xy, ba) / max(dot(ba, ba), 1e-3), 0.0, 1.0);
      float r = mix(qa.w, qb.w, t), z = mix(qa.z, qb.z, t);
      if (d < nearest) { nearest = d; near = i; nt = t; }
      if (d < 0.0) {
        vec2 off = pEval - mix(qa.xy, qb.xy, t);
        float h = sqrt(max(r * r - dot(off, off), 0.0));
        float zz = z + h;
        if (zz > best) { best = zz; win = i; wt = t; nrm = vec3(off, h) / max(r, 1e-3); }
      }
      if (part == 2 && d < dh) { dh = d; headZ = z; }
      if ((part == 4 || part == 6) && d > 0.0 && d < dl) { dl = d; legZ = z; }
      if (part == 8) { if (qin.w > 0.0) dEar = min(dEar, d); else dEar2 = min(dEar2, d); }
      vec2 gy = vec2(1.0, 2.1);
      float ds = cone(p * gy, qsh.xy * gy, qsh.zw * gy, qa.w * 0.85, qb.w * 0.85);
      S = smin(S, ds, 6.0);
      if (part == 7) contact = min(contact, ds);
    }

    if (D > uP1.y + 8.0 && S > 10.0) { fragColor = vec4(0.0); return; }
    if (best < -9e3) { win = near; wt = nt; }
    vec4 wup = texelFetch(uPrims, ivec2(3, win), 0);
    vec4 winf = texelFetch(uPrims, ivec2(4, win), 0);
    int part = int(winf.x + 0.5), pat = int(uP1.x + 0.5), animal = int(uP3.z + 0.5);
    float T = mix(winf.y, winf.z, wt), dorsal = dot(nrm, wup.xyz);
    vec3 vF = uHeadF.xyz, vL = uHeadL.xyz, vU = uHeadU.xyz;
    vec2 hq = (p - uHeadC.xy) / uHeadC.w;
    vec2 hqWarp = (pHead - uHeadC.xy) / uHeadC.w;
    float hh = 1.0 - dot(hqWarp, hqWarp);
    vec3 hv = vec3(hq, sqrt(max(1.0 - dot(hq, hq), 0.0)));
    float f = dot(hv, vF), l = dot(hv, vL), uu = dot(hv, vU);
    float lWarp = dot(vec3(hqWarp, sqrt(max(hh, 0.0))), vL);
    bool isHead = (part == 2 || part == 12);

    vec3 col = uFur.rgb;
    float m = 0.0;
    if (part <= 9 || part == 12) {
      if (pat == 1 || pat == 6) {
        float wv = 0.04 * sin(dorsal * 5.0);
        if (part == 0 || part == 1) { float b = abs(fract((T + (part == 1 ? 0.1 : 0.0) + wv) * 3.4) - 0.5) * 2.0; m = smoothstep(0.0, 0.12, b - mix(1.02, 0.60, clamp(dorsal * 0.75 + 0.55, 0.0, 1.0))); }
        else if (part == 9) { float b = abs(fract(T * 5.5) - 0.5) * 2.0; m = smoothstep(0.0, 0.15, b - 0.5); }
        else if (part >= 3 && part <= 6) { float b = abs(fract(T * 4.0 + 0.2) - 0.5) * 2.0; m = smoothstep(0.0, 0.15, b - 0.72) * step(0.2, T); }
        else if (part == 2 && hh > 0.0) {
          for (int k = -1; k <= 1; k++) { float len = (k == 0 ? 0.30 : 0.42); m = max(m, (1.0 - smoothstep(0.03, 0.065, abs(l - float(k) * 0.2))) * smoothstep(len, len + 0.08, uu)); }
          if (abs(l) > 0.72) m = max(m, 1.0 - smoothstep(0.03, 0.06, min(abs(uu - 0.02), abs(uu + 0.24))));
        }
        col = mix(col, uFur2.rgb, clamp(m, 0.0, 1.0));
        if (pat == 6) {
          float wm = 0.0;
          if (part == 0) wm = smoothstep(0.04, 0.18, -dorsal - 0.04);
          if (part == 1) wm = smoothstep(-0.10, 0.06, -dorsal - 0.02);
          if (part == 7) wm = 1.0;
          if (part == 4 || part == 6) wm = smoothstep(0.28, 0.48, T);
          if (part == 2 && hh > 0.0 && f > 0.0) wm = smoothstep(0.0, 0.06, 0.58 - length(vec2(l * 0.82, uu + 0.46)));
          col = mix(col, uFur3.rgb, clamp(wm, 0.0, 1.0));
        }
      } else if (pat == 2) {
        if (part == 0) m = smoothstep(0.12, 0.20, -dorsal - 0.10);
        if (part == 1) m = smoothstep(0.0, 0.10, -dorsal - 0.15);
        if (part == 7) m = 1.0;
        if (part == 4 || part == 6) m = smoothstep(0.72, 0.76, T);
        if (part == 9) m = smoothstep(0.74, 0.76, T);
        if (part == 2 && hh > 0.0 && f > 0.0) m = smoothstep(0.0, 0.06, 0.50 - length(vec2(l * 0.95, uu + 0.52)));
        col = mix(col, uFur2.rgb, clamp(m, 0.0, 1.0));
      } else if (pat == 7 || pat == 8) {
        float grain = (hash2(floor(p * 4.5)) - 0.5) * 0.035 + sin(l * 26.0 + uu * 14.0) * 0.016;
        float tip = 0.0;
        if (part == 0 || part == 1) {
          float cloud = (sin(T * 10.5 + dorsal * 3.2 + grain * 8.0) * 0.5 + 0.5) * 0.28;
          tip = smoothstep(0.04, 0.82, dorsal + grain) * 0.58 + cloud * smoothstep(-0.1, 0.5, dorsal);
        } else if (part == 9) {
          tip = smoothstep(0.12, 0.76, abs(fract(T * 4.2) - 0.5) * 2.0) * 0.52 + smoothstep(0.2, 0.85, dorsal) * 0.25;
        } else if (part >= 3 && part <= 6) {
          tip = smoothstep(0.10, 0.72, dorsal) * 0.34;
        } else if (part == 2 && hh > 0.0) {
          float crown = smoothstep(0.15, 0.80, uu) * 0.45;
          float mFore = 0.0;
          for (int k = -1; k <= 1; k++) {
            float curve = float(k) * (0.14 + max(0.0, uu - 0.34) * 0.22);
            float len = (k == 0 ? 0.34 : 0.40);
            float tap = smoothstep(len, len + 0.12, uu) * (1.0 - smoothstep(0.78, 0.92, uu));
            mFore = max(mFore, (1.0 - smoothstep(0.015, 0.062, abs(l - curve))) * tap);
          }
          float cWave = (abs(lWarp) - 0.52) * 0.28;
          float cheek = (1.0 - smoothstep(0.015, 0.072, min(abs(uu - 0.02 + cWave), abs(uu + 0.15 + cWave)))) * smoothstep(0.52, 0.78, abs(lWarp)) * (1.0 - smoothstep(0.82, 0.96, abs(lWarp)));
          tip = clamp(crown + max(mFore * 0.56, cheek * 0.46) + grain * 0.6, 0.0, 0.86);
        }
        col = mix(uFur.rgb, uFur2.rgb, clamp(tip, 0.0, 1.0));
        float cream = 0.0;
        if (part == 0) cream = smoothstep(-0.12, 0.38, -dorsal + grain);
        else if (part == 1) cream = smoothstep(-0.22, 0.25, -dorsal + grain);
        else if (part == 3) cream = smoothstep(-0.08, 0.38, -dorsal) * smoothstep(0.18, 0.68, T);
        else if (part == 7) cream = 0.96;
        else if (part == 4 || part == 6) cream = smoothstep(0.14, 0.64, T) * 0.94;
        else if (part == 9) cream = max(smoothstep(-0.06, 0.38, -dorsal) * 0.52, smoothstep(0.78, 0.95, T) * 0.52);
        else if (part == 2 && hh > 0.0 && f > 0.0) {
          float muz = smoothstep(0.0, 0.28, 0.70 - length(vec2(lWarp * 0.66, uu + 0.44)) + grain * 0.5);
          float bridge = smoothstep(0.0, 0.14, 0.14 - abs(l) - max(0.0, uu) * 0.16) * step(uu, 0.32) * step(-0.55, uu) * 0.74;
          cream = max(muz, bridge);
        }
        col = mix(col, uFur3.rgb, clamp(cream, 0.0, 1.0));
      } else if (pat == 4) {
        if (part >= 7 && part <= 9) m = part == 9 ? smoothstep(0.18, 0.62, T) : 1.0;
        if (part == 4 || part == 6) m = smoothstep(0.32, 0.88, T);
        if (part == 2 && hh > 0.0) m = (1.0 - smoothstep(0.34, 0.82, length(vec2(lWarp * 0.80, (uu + 0.14) * 1.18)))) * smoothstep(-0.2, 0.25, f);
        col = mix(col, uFur2.rgb, clamp(m, 0.0, 1.0));
      } else if (pat == 9 || pat == 10) {
        float sd = 1.4;
        col = (pat == 10) ? uFur.rgb : vec3(0.988, 0.982, 0.968);
        float a1 = 0.0, a2 = 0.0;
        if (part == 0 || part == 1) {
          a1 = smoothstep(0.16, 0.26, sin(T * 5.2 + sd + dorsal * 2.4) + cos(dorsal * 3.1) * 0.6) * smoothstep(-0.25, 0.15, dorsal);
          a2 = smoothstep(0.30, 0.40, cos(T * 4.6 - sd * 1.3 + dorsal * 2.9)) * smoothstep(-0.15, 0.25, dorsal);
        } else if (part == 2 && hh > 0.0) {
          a1 = smoothstep(0.14, 0.24, sin((l + 0.2) * 3.1 + uu * 2.4 + sd)) * smoothstep(-0.35, 0.1, uu);
          a2 = smoothstep(0.22, 0.32, cos((l - 0.3) * 2.8 - uu * 2.9 + sd * 1.4)) * smoothstep(-0.15, 0.25, uu);
        } else if (part == 8) { a1 = winf.w > 0.0 ? 1.0 : 0.0; a2 = winf.w < 0.0 ? (pat == 9 ? 1.0 : 0.0) : 0.0; }
        else if (part == 9) { a1 = smoothstep(0.20, 0.30, sin(T * 5.0 + sd)); a2 = smoothstep(0.30, 0.40, cos(T * 4.2 - sd)); }
        col = mix(col, pat == 10 ? uFur2.rgb : uFur.rgb, clamp(a1, 0.0, 1.0));
        if (pat == 9) col = mix(col, uFur3.rgb, clamp(a2, 0.0, 1.0));
      } else if (pat == 11) {
        if (part == 8 || part == 9) m = 1.0;
        else if (part == 0) m = smoothstep(0.15, 0.55, dorsal) * smoothstep(0.15, 0.45, T) * 0.62;
        else if (part == 2 && hh > 0.0) {
          float mask = smoothstep(-0.10, 0.18, uu + 0.15);
          float invV = smoothstep(0.0, 0.06, (0.24 - uu * 0.38) - abs(lWarp)) * step(uu, 0.48) * step(-0.65, uu);
          m = clamp(mask - invV, 0.0, 1.0);
        }
        col = mix(uFur.rgb, uFur2.rgb, clamp(m, 0.0, 1.0));
      }
      if (animal == 1) {
        if (part == 7) col = uInner.rgb;
        if (part == 8) col = mix(col, uInner.rgb, smoothstep(0.56, 0.88, T));
        if (part == 9) col = mix(col, uFur2.rgb, smoothstep(0.66, 0.82, T));
        if (part == 2 && hh > 0.0 && f > 0.0) col = mix(col, uFur2.rgb, smoothstep(0.58, 0.32, length(vec2(lWarp * 0.72, (uu + 0.44) * 0.95))) * 0.92);
      } else if (animal == 5) {
        col = uFur.rgb;
        if (part == 8 || part == 9 || (part >= 3 && part <= 7) || part == 1) col = uFur2.rgb;
        else if (part == 0) col = mix(col, uFur2.rgb, smoothstep(0.56, 0.84, T + 0.14 * (1.0 - dorsal * dorsal)));
      } else if (animal == 6) {
        if (part == 12 || part == 7) col = vec3(1.0, 0.60, 0.12);
        if ((part == 0 || part == 1 || part == 2) && (part != 2 || f > 0.0)) col = mix(col, uFur3.rgb, part == 2 ? smoothstep(0.8, 0.4, length(vec2(lWarp, uu + 0.3))) : smoothstep(-0.15, 0.25, -dorsal));
      } else if (animal == 3) {
        if ((part == 2 || part == 12) && f > -0.15) col = mix(col, uFur2.rgb, smoothstep(0.44, 0.18, length(vec2(lWarp * 0.78, (uu + 0.34) * 1.12))));
        if (part == 0 || part == 1) col = mix(col, uFur2.rgb, smoothstep(-0.02, 0.26, -dorsal) * 0.68);
      }
      if (part == 8 && animal != 4 && animal != 5) {
        float dE = winf.w > 0.0 ? dEar : dEar2;
        float low = animal == 3 ? 0.65 : (animal == 2 ? 0.25 : smoothstep(0.12, 0.5, T));
        col = mix(col, uInner.rgb, cover(dE + 2.9, aa * 2.0) * smoothstep(0.15, 0.4, vF.z) * low);
      }
      if (uHasCoat == 1 && uP4.w > 0.01 && part != 8) {
        vec2 cuv = isHead
          ? vec2(clamp(l * 0.40 + 0.5, 0.04, 0.96), clamp(0.26 - uu * 0.22, 0.03, 0.47))
          : vec2(clamp(0.5 + dorsal * 0.35, 0.06, 0.94), clamp(0.54 + T * 0.40, 0.52, 0.96));
        vec4 tc = texture(uCoatTex, cuv);
        col = mix(col, tc.rgb, clamp(uP4.w * tc.a, 0.0, 1.0));
      }
    } else if (part == 10) col = uAcc.rgb * mix(0.86, 1.0, clamp(nrm.y + 0.7, 0.0, 1.0));
    else if (part == 13) col = vec3(1.0, 0.50, 0.08);
    else if (part == 14) col = vec3(0.36, 0.72, 0.19);
    else if (part == 11) col = vec3(0.985, 0.98, 0.96) * mix(0.9, 1.0, clamp(nrm.y + 0.8, 0.0, 1.0));

    // Plush 3D soft wrap lighting & subsurface warmth
    bool shaded = (pat == 7 || pat == 8);
    float pl = uP7.y;
    vec3 nLit = nrm;
    if (pl > 0.05 && part <= 9) {
      vec2 fp = p * 0.9;
      float tuft = sin(fp.x * 2.3 + sin(fp.y * 1.9) * 1.6) * cos(fp.y * 2.1 - cos(fp.x * 1.7) * 1.6);
      nLit = normalize(nrm + vec3(tuft, cos(fp.x + fp.y), 0.0) * (0.025 * pl));
      col *= 1.0 + tuft * 0.014 * pl;
    }
    float wrapK = 0.42 * pl;
    float key = clamp((dot(nLit, normalize(vec3(-0.30, 0.54, 0.78))) + wrapK) / (1.0 + wrapK), 0.0, 1.0);
    float rimFur = pow(1.0 - clamp(nLit.z, 0.0, 1.0), 2.1) * clamp(nLit.y * 0.45 + 0.55, 0.0, 1.0);
    col *= mix(0.86, 1.07, key);
    if (pl > 0.05 && (part == 2 || part == 8 || part == 7 || part == 12)) {
      float sss = pow(1.0 - clamp(nLit.z, 0.0, 1.0), 1.8) * clamp(nLit.y * 0.4 + 0.65, 0.0, 1.0) * (part == 8 ? 0.26 : 0.15) * pl;
      col = mix(col, max(col, uInner.rgb * 0.62 + uFur.rgb * 0.38), sss);
    }
    col += (uFur.rgb * 0.30 + 0.20) * rimFur * (shaded ? 0.045 : 0.06);
    float furLum = dot(uFur.rgb, vec3(0.299, 0.587, 0.114));
    if (furLum < 0.12 && part <= 9) {
      float darkAmt = clamp((0.12 - furLum) / 0.12, 0.0, 1.0);
      float velvetRim = pow(1.0 - clamp(nLit.z, 0.0, 1.0), 1.9) * clamp(nLit.y * 0.45 + 0.65, 0.0, 1.0);
      col += vec3(0.36, 0.41, 0.50) * velvetRim * 0.32 * darkAmt;
    }
    col *= mix(0.91, 1.0, clamp(nLit.z * 1.4, 0.0, 1.0));
    col *= mix(vec3(0.935, 0.915, 0.89), vec3(1.0), smoothstep(-3.0, -0.55, (p.y - uHeadC.y) / uHeadC.w));

    float crAmt = shaded ? 0.40 : mix(0.82, 0.38, pl);
    if (!isHead && part != 8 && part < 10 && headZ > best && dh > 0.0) {
      col = mix(col, uLineC.rgb, cover(abs(dh - 0.5) - 0.3, aa) * crAmt * smoothstep(0.12, 0.4, vF.z));
    }

    // Face: eyes, boba-eye dilation, blush, whiskers, mouth, nose
    if (isHead && hh > 0.0 && f > 0.0) {
      int mode = int(uP1.z + 0.5);
      float open = uP1.w;
      float es = 0.245 * uP2.w, ex = shaded ? 0.45 : 0.43, ey = shaded ? -0.01 : 0.03;
      vec2 e = vec2(abs(l) - ex, uu - ey) / es;
      float fw = max(aa / uHeadC.w / es * 1.1 / max(0.3, abs(f)), 0.02);
      vec3 eyeCol = l < 0.0 ? uEye.rgb : uEye2.rgb;
      if (animal == 5) {
        float px = abs(l) - (ex + 0.085), py = uu - (ey - 0.065);
        vec2 pr = vec2(0.883 * px + 0.469 * py, 0.883 * py - 0.469 * px);
        float taper = mix  (0.78, 1.17, clamp(0.5 - pr.y / 0.70, 0.0, 1.0));
        float patchD = (length(vec2(pr.x / (0.34 * taper), pr.y / 0.40)) - 1.0) * 0.34;
        col = mix(col, uFur2.rgb * 0.92, cover(patchD, max(aa / uHeadC.w * 1.4, 0.012)));
      }
      if (abs(l) < 1.0) {
        if (mode == 0 && open < 0.25) mode = 2;
        if (mode == 0 || mode == 4 || mode == 5) {
          float openScale = (mode == 5) ? 0.62 : (mode == 4 ? 1.08 : mix(0.4, 1.0, open));
          vec2 g = vec2(e.x, e.y / openScale); float r = length(g);
          col = mix(col, (animal == 5 ? vec3(0.015, 0.016, 0.019) : vec3(0.18, 0.11, 0.07)), cover(r - 1.06, fw));
          vec3 iris = mix(eyeCol * 1.20, eyeCol * 0.68, clamp(g.y * 0.5 + 0.5, 0.0, 1.0));
          if (animal == 5) iris = mix(vec3(0.018, 0.020, 0.024), vec3(0.005, 0.006, 0.008), clamp(g.y * 0.5 + 0.5, 0.0, 1.0));
          col = mix(col, iris, cover(r - 1.0, fw));
          float sideSign = l >= 0.0 ? 1.0 : -1.0;
          vec2 pg = vec2(g.x - uP7.z * sideSign, g.y - uP7.w);
          float pr = (mode == 4) ? length(vec2(pg.x * 2.5, pg.y * 0.85)) : length(pg);
          float pSize = (mode == 4) ? min(uP3.y, 0.52) : uP3.y;
          col = mix(col, animal == 5 ? vec3(0.003, 0.004, 0.005) : uPupil.rgb, cover(max(pr - pSize, r - 0.97), fw));
          if (mode == 5) {
            float lid = step(0.16, e.y) * smoothstep(0.10, 0.25, e.y);
            col = mix(col, uFur.rgb, cover(r - 1.08, fw) * lid);
            col = mix(col, vec3(0.18, 0.11, 0.08), cover(abs(e.y - 0.16) - 0.07, fw) * cover(r - 1.08, fw));
          } else {
            float gl = uP3.y > 0.78 ? 0.27 : 0.21;
            vec2 gShift = vec2(uP7.z * sideSign, uP7.w) * 0.45;
            col = mix(col, vec3(1.0), cover(max(length(g - gShift - vec2(-0.22, 0.26)) - gl, r - 0.95), fw));
            col = mix(col, vec3(1.0), cover(max(length(g - gShift - vec2(0.24, -0.24)) - gl * 0.46, r - 0.95), fw) * 0.88);
          }
        } else {
          float sg = (mode == 1) ? 1.0 : -1.0;
          vec2 g = vec2(e.x, e.y * sg + 0.45);
          float arc = max(abs(length(g) - 1.0) - 0.17, -(g.y - 0.25));
          col = mix(col, uPupil.rgb, cover(arc, fw));
        }
      }
      if (uP4.z > 0.5 || mode == 1) {
        vec2 bg = animal == 5 ? vec2((abs(l) - 0.62) / 0.18, (uu + 0.26) / 0.10) : vec2((abs(l) - 0.58) / 0.18, (uu + 0.21) / 0.10);
        col = mix(col, vec3(0.96, 0.58, 0.58), smoothstep(1.1, 0.15, length(bg)) * (animal == 5 ? 0.16 : (mode == 1 ? 0.36 : 0.24)));
      }
      float fa = aa / uHeadC.w * 1.2;
      if (uP4.y > 0.5) {
        float wh = 0.0;
        for (int k = 0; k < 3; k++) {
          float y0 = -0.23 - float(k) * 0.075, slant = (1.0 - float(k)) * 0.045;
          float dW = abs(uu - y0 - (abs(l) - 0.48) * slant) - 0.007;
          wh = max(wh, cover(max(dW, max(0.48 - abs(l), abs(l) - 0.94)), fa));
        }
        col = mix(col, vec3(0.42, 0.30, 0.22), wh * 0.45);
      }
      if (uP2.x > 0.03) {
        float k = uP2.x; vec2 g = vec2(l, uu + 0.42);
        float mth = max(length(g / vec2(0.20, 0.30 * k)) - 1.0, (g.y - 0.12 * k) / 0.2) * 0.2;
        col = mix(col, vec3(0.66, 0.13, 0.18), cover(mth, fa));
        col = mix(col, vec3(0.95, 0.50, 0.52), cover(max(mth, (length((g + vec2(0.0, 0.22 * k)) / vec2(0.13, 0.12)) - 1.0) * 0.12), fa));
      } else if (vF.z > 0.05) {
        vec2 wg = vec2(abs(l) - 0.075, uu + 0.40);
        float arc = max(abs(length(wg) - 0.075) - 0.015, wg.y - 0.01);
        col = mix(col, vec3(0.30, 0.16, 0.10), cover(arc, fa) * 0.9);
        if (animal == 5) col = mix(col, vec3(0.20, 0.14, 0.13), cover(max(abs(l) - 0.010, abs(uu + 0.33) - 0.06), fa));
      }
    }
    if (isHead && vF.z > -0.25) {
      float reach = animal == 1 ? 1.32 : (animal == 3 ? 1.12 : 0.97);
      vec2 c = uHeadC.xy + (vF.xy * reach - vU.xy * (reach > 1.05 ? 0.23 : 0.26)) * uHeadC.w;
      vec2 g = (p - c) / uHeadC.w;
      vec3 nc = animal == 5 ? vec3(0.12, 0.09, 0.09) : reach > 1.05 ? vec3(0.10, 0.07, 0.07) : vec3(0.93, 0.50, 0.55);
      float w2 = (reach > 1.05 ? 0.145 : 0.085) * max(0.55, abs(vF.z)), h2 = reach > 1.05 ? 0.105 : 0.06;
      col = mix(col, nc, cover((length(g / vec2(w2, h2)) - 1.0) * h2, aa / uHeadC.w));
    }

    float aaEdge = aa * 1.38;
    float inside = cover(D, aaEdge), ow = uP1.y, rim = cover(D - ow, aaEdge);
    float shadow = uP3.x * (0.85 * smoothstep(9.0, -12.0, S) + 0.75 * smoothstep(8.0, -5.0, contact));
    vec4 outC = vec4(0.0, 0.0, 0.0, shadow);
    outC = outC * (1.0 - rim) + vec4(uOutline.rgb, 1.0) * rim;
    outC = outC * (1.0 - inside) + vec4(col, 1.0) * inside;
    fragColor = outC;
  }`;

  function footOff(p, amp, lift) {
    p = frac(p);
    if (p < 0.55) return [amp * (1 - 2 * p / 0.55), 0, 0];
    const q = (p - 0.55) / 0.45;
    return [amp * (-1 + 2 * smooth(q)), 0, lift * Math.sin(PI * q)];
  }

  function makeRestPose() {
    return {
      hip: [-17, 0, 33], chest: [11, 0, 34], head: [23, 0, 58],
      fl: [13, 7, 5], fr: [13, -7, 5], hl: [-20, 7.5, 5], hr: [-20, -7.5, 5],
      tailBase: [-11, 0, 7],
      headYaw: 0, headPitch: 0.24, headRoll: 0, earBack: 0,
      tailUp: 0.98, tailCurl: 0.135, tailSide: 0, tailSideCurl: 0,
      rollX: 0, rollY: 0, lift: 0, hipR: 14.5, chestR: 13.5,
      eyeOpen: 1, mouth: 0, tuck: 0, squash: 0, tailWave: 0.1
    };
  }

  function sitPose(p, time) {
    const b = Math.sin(time * 2.1);
    p.hip = [-8, 0, 17]; p.chest = [4, 0, 38 + b * 0.5]; p.head = [9, 0, 63 + b * 0.8];
    p.hipR = 18.5 + b * 0.2; p.chestR = 14.5;
    p.fl = [12, 5, 5]; p.fr = [12, -5, 5]; p.hl = [5, 11, 5]; p.hr = [5, -11, 5];
    p.tailBase = [-13, 0, -10]; p.tailUp = -0.1; p.tailCurl = 0.07 + Math.max(0, Math.sin(time * 1.3)) * 0.09;
    p.tailSide = 0.85 + Math.sin(time * 0.9) * 0.12; p.tailSideCurl = 0.25; p.tailWave = 0;
  }

  function loafPose(p, time) {
    const b = Math.sin(time * 1.6);
    p.hip = [-12, 0, 15 + b * 0.5]; p.chest = [6, 0, 14]; p.head = [17, 3, 22 + b * 0.5];
    p.hipR = 16 + b * 0.5; p.chestR = 14;
    p.fl = [14, 7, 5]; p.fr = [14, -7, 5]; p.hl = [-6, 11, 5]; p.hr = [-6, -11, 5];
    p.headPitch = 0.12; p.headRoll = 0.1; p.tailBase = [-13, 0, -9];
    p.tailUp = 0; p.tailCurl = 0; p.tailSide = 1; p.tailSideCurl = 0.42; p.tailWave = 0;
  }

  function evalPose(act, t, time, heading, phase, trackYaw, trackPitch) {
    const p = makeRestPose();
    const viewSide = Math.cos(heading) <= 0 ? 1 : -1;
    const breathe = Math.sin(time * 2.4);
    let eyeMode = 0;

    if (act === "idle") {
      p.head[2] += breathe * 0.7; p.chest[2] += breathe * 0.4;
      p.tailUp += Math.sin(time * 1.7) * 0.14; p.tailSide = Math.sin(time * 1.1) * 0.3;
    } else if (act === "walk") {
      const a = 11, w = phase * 2 * PI;
      p.fl = add(p.fl, footOff(phase, a, 8)); p.hr = add(p.hr, footOff(phase + 0.08, a, 7));
      p.fr = add(p.fr, footOff(phase + 0.5, a, 8)); p.hl = add(p.hl, footOff(phase + 0.58, a, 7));
      const bob = Math.sin(w * 2) * 1.6;
      p.hip[2] += bob; p.chest[2] -= bob * 0.6; p.head[2] -= bob * 0.5;
      p.tailSide = Math.sin(w) * 0.32; p.headRoll = Math.sin(w) * 0.045;
    } else if (act === "run") {
      const w = phase * 2 * PI, s = Math.sin(w), c = Math.cos(w);
      p.hip = [-18 - s * 4, 0, 29 + c * 4]; p.chest = [12 + s * 4, 0, 30 - c * 3]; p.head = [27 + s * 3, 0, 50 - c * 2.5];
      p.lift = Math.max(0, s) * 7;
      p.fl = [14 + s * 20, 6, 5 + Math.max(0, c) * 9]; p.fr = [14 + Math.sin(w - 0.5) * 20, -6, 5 + Math.max(0, Math.cos(w - 0.5)) * 9];
      p.hl = [-17 - s * 19, 6.5, 5 + Math.max(0, -c) * 7]; p.hr = [-17 - Math.sin(w - 0.4) * 19, -6.5, 5 + Math.max(0, -Math.cos(w - 0.4)) * 7];
      p.squash = s * 0.05; p.tailUp = 0.6 + c * 0.2; p.earBack = 0.32;
    } else if (act === "sit") {
      sitPose(p, time);
    } else if (act === "headTilt") {
      sitPose(p, time);
      p.headRoll = Math.sin(time * 2.3) * 0.28; p.headPitch = 0.26; p.earBack = -0.10;
    } else if (act === "lickPaw") {
      sitPose(p, time);
      const rub = Math.sin(time * 9.5);
      p.fl = [16, 1.8, 36 + rub * 3.2]; p.headPitch = 0.02; p.headYaw = -0.22; p.headRoll = 0.16 + rub * 0.08;
      p.mouth = Math.max(0, 0.32 + 0.32 * rub); eyeMode = 1;
    } else if (act === "knead") {
      sitPose(p, time);
      p.hip = [-9, 0, 19]; p.chest = [7, 0, 31]; p.head = [14, 0, 56];
      const kL = Math.max(0, Math.sin(time * 7.5)), kR = Math.max(0, -Math.sin(time * 7.5));
      p.fl = [15 + kL * 3, 5.5, 5 + kL * 8.5]; p.fr = [15 + kR * 3, -5.5, 5 + kR * 8.5];
      p.headRoll = Math.sin(time * 3.2) * 0.1; p.tailUp = 0.6; eyeMode = 1;
    } else if (act === "yawn") {
      sitPose(p, time);
      const k = Math.pow(Math.sin(frac(time * 0.5) * PI), 1.3);
      p.chest[2] += 2.5 * k; p.head[2] += 3.0 * k; p.headPitch = 0.24 + 0.38 * k; p.mouth = 1.2 * k; p.earBack = 0.34 * k;
      eyeMode = k > 0.3 ? 1 : 5;
    } else if (act === "wave") {
      sitPose(p, time);
      const wag = Math.sin(time * 11.5);
      p.fr = [20, -6.5 + wag * 5.2, 39 + Math.cos(time * 11.5) * 3.0];
      p.headRoll = -0.15 + wag * 0.07; p.headPitch = 0.26; p.earBack = -0.08; eyeMode = 1;
    } else if (act === "bellyUp") {
      const wig = Math.sin(time * 7.2);
      p.rollX = PI * 0.90; p.lift = 3.2;
      p.hip = [-14, 0, 31]; p.chest = [11, 0, 32]; p.head = [26, 0, 42];
      p.headPitch = -0.34; p.headYaw = 0.26 * viewSide; p.headRoll = wig * 0.14;
      p.fl = [16 + wig * 2.5, 7.5, 11 + wig * 3.5]; p.fr = [16 - wig * 2.5, -7.5, 11 - wig * 3.5];
      p.hl = [-15 - wig * 2, 8.5, 9 + wig * 2.5]; p.hr = [-15 + wig * 2, -8.5, 9 - wig * 2.5];
      p.tailUp = 0.35; p.tailSide = Math.sin(time * 4.5) * 0.45; eyeMode = 1;
    } else if (act === "happyHop") {
      const hop = Math.abs(Math.sin(time * PI / 0.84));
      p.lift = hop * 20; p.squash = (hop - 0.35) * 0.15;
      p.chest[2] = 35 + hop * 3; p.head[2] = 59 + hop * 3.5;
      p.fl = [17, 6.5, 5 + hop * 14]; p.fr = [17, -6.5, 5 + hop * 14];
      p.hl = [-18, 7.5, 5 + hop * 9]; p.hr = [-18, -7.5, 5 + hop * 9];
      p.headRoll = Math.sin(time * 7.5) * 0.18; p.tailUp = 1.38; p.tailSide = Math.sin(time * 14) * 0.55; eyeMode = 1;
    } else if (act === "studyNap") {
      loafPose(p, time);
      p.head = [16.5, 1.2, 26 + Math.sin(time * 1.45) * 0.5]; p.headPitch = 0.14; p.headRoll = 0.08; eyeMode = 5;
    } else if (act === "nuzzle") {
      sitPose(p, time);
      const sw = Math.sin(time * 6.2);
      p.head = [18.5, sw * 4.8, 58 + Math.cos(time * 6.2) * 1.8];
      p.headRoll = sw * 0.25; p.headPitch = 0.20; p.tailUp = 0.82; p.tailSide = sw * 0.42; eyeMode = 1;
    } else if (act === "pounce") {
      const cyc = frac(t / 1.15);
      if (cyc < 0.44) {
        const wig = Math.sin(cyc * 34) * 4.0;
        p.hip = [-15, wig, 32]; p.chest = [11, -wig * 0.35, 17.5]; p.head = [22, 0, 32.5];
        p.headPitch = 0.08; p.earBack = 0.22; p.tailUp = 0.28; p.tailSide = Math.sin(cyc * 28) * 0.65;
        p.fl = [16, 6.8, 5]; p.fr = [16, -6.8, 5]; p.squash = -0.07; eyeMode = 4;
      } else if (cyc < 0.78) {
        const k = (cyc - 0.44) / 0.34, arc = Math.sin(k * PI);
        p.lift = 18 * arc; p.squash = 0.11 * arc;
        p.chest = [16, 0, 29 + arc * 4]; p.head = [30, 0, 48 + arc * 3];
        p.fl = [37, 4.5, 8 + arc * 8]; p.fr = [37, -4.5, 8 + arc * 8];
        p.hl = [-26, 7.5, 5 + arc * 4]; p.hr = [-26, -7.5, 5 + arc * 4]; p.tailUp = 1.4; eyeMode = 1;
      } else {
        p.chest = [14, 0, 23]; p.head = [25, 0, 42]; p.fl = [33, 3.8, 5]; p.fr = [33, -3.8, 5]; eyeMode = 1;
      }
    } else if (act === "leftPaw" || act === "rightPaw") {
      const k = clamp(t / 0.36, 0, 1);
      if (k < 0.28) {
        p.chest[2] += 4; p.head[2] += 4;
        if (act === "leftPaw") p.fl = [25, 7, 32]; else p.fr = [25, -7, 32];
      } else {
        p.chest = [16, 0, 26]; p.head = [28, 0, 45]; p.headPitch = 0.05;
        if (act === "leftPaw") p.fl = [32, 4, 5]; else p.fr = [32, -4, 5];
        p.tailUp = 1.45; p.squash = -0.07;
      }
    }

    const look = wrapAngle(-PI / 2 - heading);
    if (act === "sit" || act === "headTilt" || act === "lickPaw" || act === "knead" || act === "yawn" || act === "wave" || act === "nuzzle" || act === "studyNap") {
      p.headYaw = clamp(look + p.headYaw + trackYaw * 0.5, -0.82, 0.82);
      p.tailSide *= viewSide; p.tailSideCurl *= viewSide;
    } else if (act === "idle" || act === "happyHop") {
      p.headYaw = clamp(look + trackYaw, -0.78, 0.78);
    } else if (act !== "bellyUp") {
      p.headYaw += trackYaw;
    }
    p.headPitch = clamp(p.headPitch + trackPitch, -0.45, 0.50);
    // Natural blink
    if (eyeMode === 0 && (time % 3.4) > 3.26) p.eyeOpen = 0;
    return { pose: p, eyeMode };
  }

  function buildRig(pose, s, heading, eyeMode, time, shadow, eyeLookX, eyeLookY, preyFocus) {
    const camS = 0.42, camC = 0.9075, OX = 120, OY = 58;
    const ch = Math.cos(heading), sh = Math.sin(heading);
    const cx = Math.cos(pose.rollX), sx = Math.sin(pose.rollX);
    const cy = Math.cos(pose.rollY), sy = Math.sin(pose.rollY);
    const rolling = Math.abs(pose.rollX) > 0.01 || Math.abs(pose.rollY) > 0.01;

    function rot(v) {
      if (!rolling) return v;
      const a = [v[0] * cy + v[2] * sy, v[1], -v[0] * sy + v[2] * cy];
      return [a[0], a[1] * cx - a[2] * sx, a[1] * sx + a[2] * cx];
    }
    function world(q) {
      let r = [q[0], q[1], q[2] - 23];
      r = rot(r); r[2] += 23;
      r[0] *= 1 - pose.squash * 0.5; r[1] *= 1 - pose.squash * 0.5;
      r[2] = r[2] * (1 + pose.squash) + pose.lift;
      return [r[0] * ch - r[1] * sh, r[0] * sh + r[1] * ch, r[2]];
    }
    function viewDir(d) {
      const q = rot(d);
      const w = [q[0] * ch - q[1] * sh, q[0] * sh + q[1] * ch, q[2]];
      return [w[0], w[1] * camS + w[2] * camC, -w[1] * camC + w[2] * camS];
    }
    const proj = w => [w[0] + OX, w[1] * camS + w[2] * camC + OY, -w[1] * camC + w[2] * camS];
    const ground = w => [w[0] + w[2] * 0.24 + OX, (w[1] - w[2] * 0.02) * camS + OY - 1];

    const prims = [];
    function addPrim(a, ra, b, rb, part, k, up, t0 = 0, t1 = 1, side = 0) {
      const wa = world(a), wb = world(b), pa = proj(wa), pb = proj(wb), ga = ground(wa), gb = ground(wb);
      const vu = viewDir(up || [0, 0, 1]);
      prims.push([pa[0], pa[1], pa[2], ra, pb[0], pb[1], pb[2], rb, ga[0], ga[1], gb[0], gb[1], vu[0], vu[1], vu[2], k, part, t0, t1, side]);
    }
    function leg(root, paw, front) {
      const knee = add(mix3(root, paw, 0.52), [front ? -2 : 4, 0, 0]);
      const foot = add(paw, [3.2, 0, 0]);
      addPrim(root, front ? 8 : 9.4, knee, 6.7, front ? 3 : 5, 6, null, 0, 0.5);
      addPrim(knee, 6.7, paw, 6, front ? 4 : 6, 4, null, 0.5, 1);
      addPrim(paw, 6.2, foot, 6, 7, 2);
    }

    const animal = typeof s.animal === "number" ? s.animal : (ANIMAL_MAP[s.animal || "cat"] || 0);
    const pat = typeof s.pattern === "number" ? s.pattern : (PAT_MAP[s.pattern || "goldenShaded"] || 0);
    const chub = s.chub || 1.1;
    const chubbyBsh = (animal === 0 && (s.earType === "round" || pat === 7 || pat === 8 || chub > 1.18)) || animal === 3 || animal === 2 || animal >= 5;
    const axis = unit(sub(pose.chest, pose.hip));
    const dorsal = unit([-axis[2], 0, axis[0] + 0.001]);
    const hr = pose.hipR * chub * (animal === 2 ? 1.14 : (chubbyBsh ? 1.12 : 1));
    const cr = pose.chestR * chub * (animal === 3 ? 1.10 : (chubbyBsh ? 1.06 : 1));
    addPrim(pose.hip, hr, pose.chest, cr, 0, 0, dorsal);

    const cyaw = Math.cos(pose.headYaw), syaw = Math.sin(pose.headYaw);
    const cp = Math.cos(pose.headPitch), sp = Math.sin(pose.headPitch);
    const cr2 = Math.cos(pose.headRoll), sr = Math.sin(pose.headRoll);
    const F = [cyaw * cp, syaw * cp, sp], L0 = [-syaw, cyaw, 0], U0 = cross3(F, L0);
    const L = add(mul(L0, cr2), mul(U0, sr)), U = sub(mul(U0, cr2), mul(L0, sr));
    const hs = (s.head || 1.05) * 1.1;
    const H = (ff, ll, uu) => add(pose.head, mul(add(add(mul(F, ff), mul(L, ll)), mul(U, uu)), hs));

    const neckEnd = mix3(pose.chest, pose.head, chubbyBsh ? 0.52 : 0.6);
    addPrim(pose.chest, cr * 0.94, neckEnd, (chubbyBsh ? 15.2 : 13) * hs, 1, 9, dorsal);
    const R = 19 * hs;
    addPrim(H(-1.2, 0, 1.2), 18 * hs, H(3, 0, -3), 16.5 * hs, 2, 8, U);
    if (animal === 1) addPrim(H(7.5, 0, -5), 10.5 * hs, H(21.5, 0, -6.5), 3.6 * hs, 12, 5.5, U);
    else if (animal === 8) addPrim(H(6, 0, -4), 12 * hs, H(18, 0, -5), 10 * hs, 12, 7, U);
    else if (animal === 6) addPrim(H(9, 0, -5), 4 * hs, H(13, 0, -6), 3 * hs, 12, 4, U);
    else if (animal === 3) addPrim(H(6.5, 0, -6.2), 9.6 * hs, H(14.5, 0, -6.6), 7.2 * hs, 12, 6, U);

    const e = s.ears || 1.0, back = pose.earBack;
    for (const side of [1, -1]) {
      if (animal === 6) { continue;
      } else if (animal === 2) {
        // Clean straight upright bunny ears (single capsule = zero mid-bulge, matches Rust client!)
        const base = H(-1.0, side * 8.0, 12.8);
        const tip = H(-1.2 - 2.0 * back, side * 9.4, 12.8 + 23.0 * e);
        addPrim(base, 6.2, tip, 4.8, 8, 4.0, F, 0, 1, side);
      } else if ([3, 5, 7, 8].includes(animal)) {
        const er = (animal === 8 || animal === 7 ? 5.2 : 8.4) * e;
        addPrim(H(-1.2, side * 12.6, 15.6), er, H(-1.5, side * 13.0, 16.2), er * 0.98, 8, 3.6, F, 0, 1, side);
        if (animal === 7) addPrim(H(3, side * 7, -5), 8, H(4, side * 8, -5), 8, 2, 9, F);
      } else if (s.earType === "folded") {
        const tall = (15 - 3 * back) * e;
        const mid = H(1.5 - 2 * back, side * (13.5 + 2 * back), 8 + tall * 0.5);
        const tip = H(6.5 - 4 * back, side * (15.5 + 3 * back), 3.5 + tall * 0.15);
        addPrim(H(-1, side * 11, 7), 9.5, mid, 7.2, 8, 6, F, 0, 0.5, side);
        addPrim(mid, 7.2, tip, 4.8, 8, 5, F, 0.5, 1, side);
      } else if (s.earType === "round") {
        const fw = Math.max(0, (s.faceWidth || 1.15) - 1) * 4;
        const tall = (13.2 - 3 * back) * clamp(e, 0.65, 1.05);
        const mid = H(-2.2 - 2.5 * back, side * (15.5 + fw + 1.5 * back), 6 + tall * 0.48);
        const tip = H(-3.2 - 5 * back, side * (17.8 + fw + 2.5 * back), 6.2 + tall);
        addPrim(H(-1.5, side * (12.5 + fw), 5.6), 8.0, mid, 6.0, 8, 6, F, 0, 0.5, side);
        addPrim(mid, 6.0, tip, 3.8, 8, 5, F, 0.5, 1, side);
      } else {
        const tall = (16 - 4 * back) * e;
        const mid = H(-2.5 - 4 * back, side * (11 + 2 * back), 9 + tall * 0.5);
        const tip = H(-4 - 11 * back, side * (13 + 6 * back), 9 + tall);
        addPrim(H(-2, side * 9, 7), 10.5, mid, 6.9, 8, 6, F, 0, 0.5, side);
        addPrim(mid, 6.9, tip, 4.8, 8, 5, F, 0.5, 1, side);
      }
    }

    if (animal === 8) {
      addPrim(H(0, 0, 21), 6, H(0, 0, 22), 5.8, 13, 0);
      addPrim(H(0, 0, 27), 1.5, H(0, 5, 29), 2.4, 14, 0);
    }
    if (animal === 6) {
      for (const side of [1, -1]) {
        addPrim(add(pose.chest, [0, side * 13, 1]), 5.5, add(pose.hip, [2, side * 15, -4]), 4.2, 3, 5);
        const paw = side > 0 ? pose.hl : pose.hr;
        addPrim(paw, 3.5, add(paw, [4, 0, 0]), 3.5, 7, 2);
      }
    } else {
    leg(add(pose.chest, [0, 6, -3]), pose.fl, true);
    leg(add(pose.chest, [0, -6, -3]), pose.fr, true);
    leg(add(pose.hip, [-1, 7, -3]), pose.hl, false);
    leg(add(pose.hip, [-1, -7, -3]), pose.hr, false);

    }

    // Tail (12 crisp segments -> total ~33 prims)
    if ([2, 3, 5, 6, 7, 8].includes(animal)) {
      const n = add(pose.hip, [-hr * 0.95, 0, 4]);
      const tr = (animal === 2 ? 8.2 : 6.8) * (s.tail || 1);
      addPrim(n, tr, add(n, [-1, 0, 1]), tr, animal === 2 ? 11 : 9, 1);
    } else {
      let tp = add(pose.hip, pose.tailBase), el = pose.tailUp, sd = pose.tailSide;
      const N = 12, seg = 60 * (s.tail || 1) / N, flf = s.fluff || 1.25;
      const rad = t => 5.2 - 2.2 * t + (flf - 1) * 4.2 * Math.sin(PI * Math.min(1, 0.12 + t * 0.86)) + (t === 0 ? 0.8 : 0);
      for (let i = 0; i < N; i++) {
        const q = add(tp, [-Math.cos(el) * Math.cos(sd) * seg, Math.cos(el) * Math.sin(sd) * seg, Math.sin(el) * seg]);
        if (!rolling) q[2] = Math.max(q[2], 4.5);
        addPrim(tp, rad(i / N), q, rad((i + 1) / N), 9, i === 0 ? 7 : 1.5, [-1, 0, 0], i / N, (i + 1) / N);
        tp = q;
        const w = i / (N - 1), share = 7 / N * (0.55 + 0.9 * w);
        el += pose.tailCurl * 1.16 * share;
        sd += (pose.tailSideCurl + pose.tailWave * Math.sin(time * 3.2 - w * 3.4)) * share;
      }
    }

    const hc = proj(world(H(1.2, 0, 0)));
    const fur = hexRgb(s.fur), fur2 = hexRgb(s.fur2), fur3 = hexRgb(s.fur3 || "#FFF6E8");
    const eye = hexRgb(s.eye), eye2 = s.eye2 ? hexRgb(s.eye2) : eye, pupil = hexRgb(s.pupil || "#111111");
    let outHex = s.outline || "#2B1B12";
    const lum = fur[0] * 0.3 + fur[1] * 0.59 + fur[2] * 0.11;
    if (lum < 0.10 && String(outHex).replace("#", "").toUpperCase() === "6B3E23") outHex = "#3E4554";
    const outline = hexRgb(outHex);
    const inner = hexRgb(s.inner || "#F4A6A6"), acc = hexRgb(s.accent || "#E03E5A");
    const lineC = fur.map(c => lum < 0.25 ? c + (1 - c) * 0.26 : c * 0.72);
    const basePup = s.pupilSize || 0.62;
    const pf = clamp(preyFocus, 0, 1);
    const pupDil = basePup + (Math.min(0.92, basePup + 0.28) - basePup) * pf;
    const outW = s.outlineWidth != null ? Math.max(0.4, s.outlineWidth * 3.4) : 3.3;

    return {
      prims,
      u: {
        headC: [hc[0], hc[1], hc[2], R],
        headF: [...viewDir(F), 0], headL: [...viewDir(L), 0], headU: [...viewDir(U), 0],
        fur: [...fur, 1], fur2: [...fur2, 1], fur3: [...fur3, 1],
        eye: [...eye, 1], eye2: [...eye2, 1], pupil: [...pupil, 1],
        outline: [...outline, 1], lineC: [...lineC, 1], inner: [...inner, 1], acc: [...acc, 1],
        p1: [pat, outW, eyeMode, pose.eyeOpen],
        p2: [pose.mouth, -1, 1, s.eyeSize || 1.06],
        p3: [0.16 * shadow, pupDil, animal, s.fluff || 1.25],
        p4: [1, s.whiskers === false ? 0 : 1, s.blush ? 1 : 0, s.coatPngBase64 ? (s.photoBlend != null ? s.photoBlend : 0.75) : 0],
        p5: [s.seed || 1.0, s.faceWidth || 1.18, s.jawChub != null ? s.jawChub : 0.85, s.eyeSpacing || 1.0],
        p7: [s.earNotch || 0, s.plush != null ? s.plush : 0.78, clamp(eyeLookX, -0.32, 0.32), clamp(eyeLookY, -0.28, 0.24)],
        p8: [0, 0, 0, 0]
      }
    };
  }

  class Cat3DRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
      this.gl = gl;
      this.ok = !!gl;
      if (!gl) return;

      const compile = (type, src) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          console.error("Cat3D shader error:", gl.getShaderInfoLog(sh));
          return null;
        }
        return sh;
      };
      const vs = compile(gl.VERTEX_SHADER, VS_SRC), fs = compile(gl.FRAGMENT_SHADER, FS_SRC);
      if (!vs || !fs) { this.ok = false; return; }
      const prog = gl.createProgram();
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); this.ok = false; return; }
      this.prog = prog;
      this.vao = gl.createVertexArray();
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.primBuf = new Float32Array(5 * 64 * 4);
      this.coatTex = gl.createTexture();
      this.coatKey = "";
      this.coatReady = false;

      this.loc = {};
      ["uPrims", "uCoatTex", "uHasCoat", "uView", "uHeadC", "uHeadF", "uHeadL", "uHeadU", "uFur", "uFur2", "uFur3", "uEye", "uEye2", "uPupil", "uOutline", "uLineC", "uInner", "uAcc", "uP1", "uP2", "uP3", "uP4", "uP5", "uP7", "uP8"]
        .forEach(k => this.loc[k] = gl.getUniformLocation(prog, k));
    }

    _syncCoat(b64) {
      if (!b64) { this.coatKey = ""; this.coatReady = false; return; }
      if (b64 === this.coatKey) return;
      this.coatKey = b64; this.coatReady = false;
      const img = new Image();
      img.onload = () => {
        if (!this.gl || this.coatKey !== b64) return;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.coatTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.coatReady = true;
      };
      img.src = "data:image/png;base64," + b64;
    }

    render(opts) {
      if (!this.ok) return;
      const gl = this.gl;
      const { style, act = "idle", t = 0, time = 0, heading = -2.05, phase = 0, shadow = 1, eyeLookX = 0, eyeLookY = 0, trackYaw = 0, trackPitch = 0, preyFocus = 0, instant = false } = opts;
      const { pose, eyeMode } = evalPose(act, t, time, heading, phase, trackYaw, trackPitch);
      // Smooth pose transitions (especially headYaw/headPitch & neck/head) so stopping never twitches like a robot!
      if (!instant && this._lastPose && this._lastTime != null) {
        const dt = clamp(time - this._lastTime, 0.001, 0.05);
        const kHead = 1 - Math.exp(-10.0 * dt);
        const kBody = 1 - Math.exp(-14.0 * dt);
        const lp = this._lastPose;
        pose.headYaw = lp.headYaw + (pose.headYaw - lp.headYaw) * kHead;
        pose.headPitch = lp.headPitch + (pose.headPitch - lp.headPitch) * kHead;
        pose.headRoll = lp.headRoll + (pose.headRoll - lp.headRoll) * kHead;
        pose.head = mix3(lp.head, pose.head, kBody);
        pose.chest = mix3(lp.chest, pose.chest, kBody);
        pose.hip = mix3(lp.hip, pose.hip, kBody);
        pose.fl = mix3(lp.fl, pose.fl, kBody);
        pose.fr = mix3(lp.fr, pose.fr, kBody);
        pose.hl = mix3(lp.hl, pose.hl, kBody);
        pose.hr = mix3(lp.hr, pose.hr, kBody);
      }
      if (!instant) {
        this._lastPose = {
          headYaw: pose.headYaw, headPitch: pose.headPitch, headRoll: pose.headRoll,
          head: [...pose.head], chest: [...pose.chest], hip: [...pose.hip],
          fl: [...pose.fl], fr: [...pose.fr], hl: [...pose.hl], hr: [...pose.hr]
        };
        this._lastTime = time;
      }
      const rig = buildRig(pose, style, heading, eyeMode, time, shadow, eyeLookX, eyeLookY, preyFocus);

      const n = Math.min(64, rig.prims.length);
      for (let i = 0; i < n; i++) {
        const p = rig.prims[i];
        this.primBuf.set(p, i * 20);
      }

      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.bindVertexArray(this.vao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 5, 64, 0, gl.RGBA, gl.FLOAT, this.primBuf);
      gl.uniform1i(this.loc.uPrims, 0);

      this._syncCoat(style.coatPngBase64 || "");
      gl.uniform1i(this.loc.uHasCoat, this.coatReady ? 1 : 0);
      if (this.coatReady) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.coatTex);
        gl.uniform1i(this.loc.uCoatTex, 1);
      }

      const scale = Math.min(this.canvas.width / 240, this.canvas.height / 220);
      gl.uniform4f(this.loc.uView, scale, this.canvas.height, n, time);
      const u = rig.u;
      gl.uniform4fv(this.loc.uHeadC, u.headC);
      gl.uniform4fv(this.loc.uHeadF, u.headF);
      gl.uniform4fv(this.loc.uHeadL, u.headL);
      gl.uniform4fv(this.loc.uHeadU, u.headU);
      gl.uniform4fv(this.loc.uFur, u.fur);
      gl.uniform4fv(this.loc.uFur2, u.fur2);
      gl.uniform4fv(this.loc.uFur3, u.fur3);
      gl.uniform4fv(this.loc.uEye, u.eye);
      gl.uniform4fv(this.loc.uEye2, u.eye2);
      gl.uniform4fv(this.loc.uPupil, u.pupil);
      gl.uniform4fv(this.loc.uOutline, u.outline);
      gl.uniform4fv(this.loc.uLineC, u.lineC);
      gl.uniform4fv(this.loc.uInner, u.inner);
      gl.uniform4fv(this.loc.uAcc, u.acc);
      gl.uniform4fv(this.loc.uP1, u.p1);
      gl.uniform4fv(this.loc.uP2, u.p2);
      gl.uniform4fv(this.loc.uP3, u.p3);
      gl.uniform4fv(this.loc.uP4, u.p4);
      gl.uniform4fv(this.loc.uP5, u.p5);
      gl.uniform4fv(this.loc.uP7, u.p7);
      if (this.loc.uP8) gl.uniform4fv(this.loc.uP8, u.p8);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    snapshot(style, act = "sit", heading = -2.02) {
      if (!this.ok) return "";
      this.render({ style, act, t: 0.4, time: 0.4, heading, phase: 0, shadow: 0.85, preyFocus: 0.25, instant: true });
      return this.canvas.toDataURL("image/png");
    }
  }

  global.Cat3DRenderer = Cat3DRenderer;
})(window);

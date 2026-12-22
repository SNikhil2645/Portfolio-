/**
 * Procedural 3D Point Cloud Generator — Exactly 66,000 dots
 * Generates matched anatomical point clouds for:
 *   1. Kawasaki Z900 (Sugomi streetfighter, green exposed trellis frame, twin-LED mask)
 *   2. Triumph Tiger 900 (Adventure rally, gold crash bars, iconic beak, tall windscreen)
 *
 * Coordinate convention:
 *   +X = forward (front wheel +X, rear wheel -X)
 *   +Y = up (ground plane at y = -0.90)
 *   +Z = rider's right
 *
 * Role values (per dot, per bike):
 *   0.0 = base sculpture dot (--color-dots #c9d4b8)
 *   1.0 = signature accent structure (Z900: #69b83d trellis/accents, Tiger: #c9a25b crash bars/beak/rack)
 *   2.0 = crisp illumination / LED DRL / taillight / windscreen edge (--color-paper #f0e5c8)
 *   3.0 = dark mechanical / subtle depth dot (tires, engine recesses, spokes)
 */

export const TOTAL_DOTS = 66000;

// Deterministic fast PRNG (Mulberry32)
function createRng(seed = 20260900) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Helper writer for appending points directly into typed arrays.
 */
class PointWriter {
  constructor(count) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.role = new Float32Array(count);
    this.size = new Float32Array(count);
    this.idx = 0;
  }

  push(x, y, z, role = 0, size = 1.0) {
    if (this.idx >= this.count) return;
    const i3 = this.idx * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.role[this.idx] = role;
    this.size[this.idx] = size;
    this.idx++;
  }

  /** Sample a cylindrical tube between two 3D points */
  tube(a, b, radius, n, rng, role = 0, size = 1.05, rEnd = radius) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len, uy = dy / len, uz = dz / len;

    // Build orthonormal basis
    const refX = Math.abs(ux) < 0.85 ? 1 : 0;
    const refY = Math.abs(ux) < 0.85 ? 0 : 1;
    let nx = uy * 0 - uz * refY;
    let ny = uz * refX - ux * 0;
    let nz = ux * refY - uy * refX;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;

    const bx = uy * nz - uz * ny;
    const by = uz * nx - ux * nz;
    const bz = ux * ny - uy * nx;

    for (let i = 0; i < n; i++) {
      const t = rng();
      const ang = rng() * Math.PI * 2;
      const r = lerp(radius, rEnd, t) * (0.86 + 0.14 * rng());
      const c = Math.cos(ang), s = Math.sin(ang);
      this.push(
        lerp(a[0], b[0], t) + r * (c * nx + s * bx),
        lerp(a[1], b[1], t) + r * (c * ny + s * by),
        lerp(a[2], b[2], t) + r * (c * nz + s * bz),
        role,
        size * (0.88 + 0.24 * rng())
      );
    }
  }

  /** Sample a smooth polyline of tubes */
  polyline(pts, radius, totalN, rng, role = 0, size = 1.05, rEnd = radius) {
    if (pts.length < 2) return;
    const segLens = [];
    let totalLen = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const l = Math.hypot(
        pts[i + 1][0] - pts[i][0],
        pts[i + 1][1] - pts[i][1],
        pts[i + 1][2] - pts[i][2]
      );
      segLens.push(l);
      totalLen += l;
    }
    let used = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const n = i === pts.length - 2
        ? totalN - used
        : Math.max(1, Math.round((segLens[i] / (totalLen || 1)) * totalN));
      used += n;
      const r0 = lerp(radius, rEnd, i / (pts.length - 1));
      const r1 = lerp(radius, rEnd, (i + 1) / (pts.length - 1));
      this.tube(pts[i], pts[i + 1], r0, n, rng, role, size, r1);
    }
  }

  /** Sample a rounded surface box / shell */
  boxShell(cx, cy, cz, sx, sy, sz, n, rng, role = 0, size = 0.95) {
    const aXY = sx * sy, aXZ = sx * sz, aYZ = sy * sz;
    const sum = aXY + aXZ + aYZ;
    for (let i = 0; i < n; i++) {
      const p = rng() * sum;
      let x = (rng() - 0.5) * sx;
      let y = (rng() - 0.5) * sy;
      let z = (rng() - 0.5) * sz;
      if (p < aXY) {
        z = (rng() < 0.5 ? -0.5 : 0.5) * sz;
      } else if (p < aXY + aXZ) {
        y = (rng() < 0.5 ? -0.5 : 0.5) * sy;
      } else {
        x = (rng() < 0.5 ? -0.5 : 0.5) * sx;
      }
      // slight chamfer
      const jitter = (rng() - 0.5) * 0.012;
      this.push(cx + x + jitter, cy + y + jitter, cz + z + jitter, role, size * (0.85 + 0.3 * rng()));
    }
  }

  /** Sample a complete motorcycle wheel: tire, treads, rim, pinstripe, brake disc(s), spokes/hub */
  wheel(opts, n, rng) {
    const {
      cx, cy, outerR, rimR, halfW,
      spokes = 10,
      crossWire = false,
      knobby = false,
      dualDisc = false,
      rimRole = 1.0,
      discR = rimR * 0.72,
      sprocket = false,
    } = opts;

    const tireN = Math.round(n * 0.54);
    const rimN = Math.round(n * 0.16);
    const spokeN = Math.round(n * 0.14);
    const discN = Math.round(n * (dualDisc ? 0.10 : 0.06));
    const hubN = n - tireN - rimN - spokeN - discN;

    const tubeR = (outerR - rimR) * 0.55;
    const majorR = outerR - tubeR;

    // Tire torus with optional street sipes or ADV knobby blocks
    for (let i = 0; i < tireN; i++) {
      const u = rng() * Math.PI * 2;
      const v = (rng() - 0.5) * Math.PI * 1.48; // cover tread & sidewalls
      let rr = majorR + Math.cos(v) * tubeR;
      const zz = Math.sin(v) * halfW;

      if (knobby && Math.abs(v) < 0.95) {
        const blockU = Math.sin(u * 26) > 0.18;
        const blockV = Math.cos(v * 7.5) > -0.15;
        if (blockU && blockV) rr += 0.028;
        else rr -= 0.008;
      } else if (!knobby && Math.abs(v) < 0.85) {
        // Subtle street tread grooves
        const groove = Math.sin(u * 18 + Math.abs(v) * 6);
        if (groove > 0.88) rr -= 0.012;
      }

      const role = Math.abs(v) > 1.15 ? 3.0 : (rng() < 0.12 ? 0.0 : 3.0);
      this.push(
        cx + Math.cos(u) * rr,
        cy + Math.sin(u) * rr,
        zz,
        role,
        0.92 + 0.34 * rng()
      );
    }

    // Rim barrel + glowing pinstripe rings on both edges
    for (let i = 0; i < rimN; i++) {
      const u = rng() * Math.PI * 2;
      const isStripe = i < rimN * 0.42;
      if (isStripe) {
        const side = i % 2 === 0 ? 1 : -1;
        const r = rimR + 0.006 + (rng() - 0.5) * 0.012;
        this.push(
          cx + Math.cos(u) * r,
          cy + Math.sin(u) * r,
          side * (halfW * 0.84 + (rng() - 0.5) * 0.01),
          rimRole,
          1.15 + 0.25 * rng()
        );
      } else {
        const z = (rng() - 0.5) * halfW * 1.48;
        const r = rimR - 0.025 + rng() * 0.032;
        this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, z, 0.0, 0.88 + 0.2 * rng());
      }
    }

    // Spokes: sport cast Y-spokes vs ADV crossed wire spokes
    if (crossWire) {
      const wireCount = 36;
      const perWire = Math.max(1, Math.floor(spokeN / wireCount));
      let used = 0;
      for (let s = 0; s < wireCount; s++) {
        const a0 = (s / wireCount) * Math.PI * 2;
        const dir = s % 2 === 0 ? 1 : -1;
        const a1 = a0 + dir * 0.42;
        const side = (s % 4 < 2 ? 1 : -1) * 0.055;
        const zRim = (s % 2 === 0 ? 1 : -1) * 0.015;
        const cnt = s === wireCount - 1 ? spokeN - used : perWire;
        used += cnt;
        this.tube(
          [cx + Math.cos(a0) * 0.085, cy + Math.sin(a0) * 0.085, side],
          [cx + Math.cos(a1) * (rimR - 0.02), cy + Math.sin(a1) * (rimR - 0.02), zRim],
          0.006,
          cnt,
          rng,
          s % 3 === 0 ? 0.0 : 3.0,
          0.78
        );
      }
    } else {
      // Split 5-pair cast alloy spokes
      const pairs = Math.max(5, Math.floor(spokes / 2));
      const perSpoke = Math.floor(spokeN / (pairs * 2));
      let used = 0;
      for (let p = 0; p < pairs; p++) {
        const base = (p / pairs) * Math.PI * 2;
        for (let k = -1; k <= 1; k += 2) {
          const isLast = p === pairs - 1 && k === 1;
          const cnt = isLast ? spokeN - used : perSpoke;
          used += cnt;
          const aHub = base + k * 0.09;
          const aRim = base + k * 0.25;
          this.tube(
            [cx + Math.cos(aHub) * 0.095, cy + Math.sin(aHub) * 0.095, 0],
            [cx + Math.cos(aRim) * (rimR - 0.02), cy + Math.sin(aRim) * (rimR - 0.02), 0],
            0.018,
            cnt,
            rng,
            0.0,
            0.95,
            0.014
          );
        }
      }
    }

    // Brake disc rotor(s)
    const sides = dualDisc ? [-1, 1] : [1];
    const perSide = Math.floor(discN / sides.length);
    for (const side of sides) {
      const zDisc = side * (halfW * 0.72 + 0.015);
      for (let i = 0; i < perSide; i++) {
        const u = rng() * Math.PI * 2;
        const r = discR * (0.64 + 0.36 * rng());
        const isEdge = r > discR * 0.94;
        // subtle petal wave on sport discs
        const petal = dualDisc && !crossWire ? Math.sin(u * 10) * 0.012 : 0;
        this.push(
          cx + Math.cos(u) * (r + petal),
          cy + Math.sin(u) * (r + petal),
          zDisc + (rng() - 0.5) * 0.008,
          isEdge ? 0.0 : 3.0,
          isEdge ? 1.0 : 0.78
        );
      }
    }

    // Hub + axle + optional rear chain sprocket
    for (let i = 0; i < hubN; i++) {
      if (sprocket && i < hubN * 0.5) {
        const u = rng() * Math.PI * 2;
        const r = 0.06 + rng() * 0.145;
        this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, -halfW - 0.028, 0.0, 0.85);
      } else {
        const u = rng() * Math.PI * 2;
        const r = rng() * 0.095;
        const z = (rng() - 0.5) * (halfW * 1.55);
        this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, z, 0.0, 0.9);
      }
    }
  }

  /** Sample a sculpted parametric hull (for tanks, fairings, seats, tail cowls) */
  sculptSurface(profileFn, n, rng, roleFn, size = 1.0) {
    for (let i = 0; i < n; i++) {
      const u = rng();
      const v = rng();
      const pt = profileFn(u, v, rng);
      const role = typeof roleFn === 'function' ? roleFn(u, v, pt, rng) : roleFn;
      this.push(pt[0], pt[1], pt[2], role, size * (0.82 + 0.36 * rng()));
    }
  }

  /** Fill any tiny remainder to reach exact count */
  padRemaining(rng) {
    if (this.idx === 0) return;
    while (this.idx < this.count) {
      const src = Math.floor(rng() * this.idx);
      const s3 = src * 3;
      this.push(
        this.pos[s3] + (rng() - 0.5) * 0.015,
        this.pos[s3 + 1] + (rng() - 0.5) * 0.015,
        this.pos[s3 + 2] + (rng() - 0.5) * 0.015,
        this.role[src],
        this.size[src]
      );
    }
  }
}

/**
 * Generates the Kawasaki Z900 — Crouched Sugomi streetfighter
 * Dot budget: 8400 + 8400 + 4800 + 8200 + 10600 + 8600 + 5800 + 4800 + 3400 + 3000 = 66,000
 */
function buildZ900(rng) {
  const w = new PointWriter(TOTAL_DOTS);

  // 1. Rear Wheel (8,400) — fat 180mm street tire + lime rim pinstripe
  w.wheel({
    cx: -1.32, cy: -0.34, outerR: 0.56, rimR: 0.37, halfW: 0.20,
    spokes: 10, crossWire: false, knobby: false, dualDisc: false, rimRole: 1.0, sprocket: true,
  }, 8400, rng);

  // 2. Front Wheel (8,400) — 17" sport front + dual petal discs + lime pinstripe
  w.wheel({
    cx: 1.32, cy: -0.36, outerR: 0.54, rimR: 0.36, halfW: 0.135,
    spokes: 10, crossWire: false, knobby: false, dualDisc: true, rimRole: 1.0,
  }, 8400, rng);

  // 3. Suspension: USD forks, aluminum swingarm, chain, green monoshock coil (4,800)
  for (const s of [-1, 1]) {
    const zf = s * 0.16;
    // Upper USD gold/dark outer tube
    w.tube([0.84, 0.54, zf], [1.14, 0.02, zf], 0.042, 620, rng, 0.0, 1.0);
    // Lower inner fork leg
    w.tube([1.14, 0.02, zf], [1.32, -0.36, zf], 0.032, 420, rng, 0.0, 0.95);
    // Front radial brake caliper
    w.boxShell(1.16, -0.34, s * 0.12, 0.12, 0.14, 0.07, 130, rng, 3.0, 0.85);
    // Beefy rear aluminum swingarm
    w.tube([-0.46, -0.26, s * 0.17], [-1.32, -0.34, s * 0.23], 0.055, 680, rng, 0.0, 1.02, 0.038);
    // Sub-brace on swingarm
    w.tube([-0.68, -0.18, s * 0.19], [-1.18, -0.30, s * 0.22], 0.022, 160, rng, 0.0, 0.85);
  }
  // Drive chain (left side)
  w.tube([-0.36, -0.22, -0.23], [-1.32, -0.19, -0.23], 0.018, 220, rng, 3.0, 0.85);
  w.tube([-0.36, -0.34, -0.23], [-1.32, -0.49, -0.23], 0.018, 220, rng, 3.0, 0.85);
  // Iconic lime green rear monoshock spring coil!
  const shockPts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const ang = t * Math.PI * 12;
    shockPts.push([
      lerp(-0.50, -0.78, t) + Math.cos(ang) * 0.048,
      lerp(0.14, -0.28, t) + Math.sin(ang) * 0.048 * 0.3,
      Math.sin(ang) * 0.048,
    ]);
  }
  w.polyline(shockPts, 0.014, 340, rng, 1.0, 1.15);
  // Triple clamps
  w.boxShell(0.84, 0.54, 0, 0.18, 0.05, 0.38, 120, rng, 0.0, 0.9);
  w.boxShell(0.95, 0.30, 0, 0.16, 0.045, 0.38, 120, rng, 0.0, 0.9);

  // 4. SIGNATURE: Exposed Kawasaki Sugomi Green Steel Trellis Frame (8,200 — role = 1.0!)
  for (const s of [-1, 1]) {
    const zo = s * 0.25;
    const zn = s * 0.17;
    // Upper main trellis rail (sweeping outward around tank)
    w.tube([0.78, 0.50, zn], [0.36, 0.48, zo], 0.028, 480, rng, 1.0, 1.25);
    w.tube([0.36, 0.48, zo], [-0.14, 0.32, zo * 0.95], 0.028, 520, rng, 1.0, 1.25);
    w.tube([-0.14, 0.32, zo * 0.95], [-0.46, -0.24, s * 0.20], 0.032, 540, rng, 1.0, 1.25);
    // Lower trellis rail
    w.tube([0.74, 0.32, zn], [0.40, 0.04, zo], 0.024, 380, rng, 1.0, 1.2);
    w.tube([0.40, 0.04, zo], [-0.22, -0.10, zo * 0.92], 0.024, 480, rng, 1.0, 1.2);
    w.tube([-0.22, -0.10, zo * 0.92], [-0.46, -0.24, s * 0.20], 0.026, 300, rng, 1.0, 1.2);
    // Iconic diagonal triangulation struts!
    w.tube([0.52, 0.49, s * 0.22], [0.40, 0.04, zo], 0.018, 220, rng, 1.0, 1.18);
    w.tube([0.36, 0.48, zo], [0.06, -0.02, zo], 0.018, 260, rng, 1.0, 1.18);
    w.tube([0.08, 0.39, zo], [-0.22, -0.10, zo * 0.92], 0.018, 260, rng, 1.0, 1.18);
    w.tube([-0.14, 0.32, zo * 0.95], [-0.22, -0.10, zo * 0.92], 0.018, 220, rng, 1.0, 1.18);
    // Exposed green subframe trellis sweeping steeply up to sharp tail
    w.tube([-0.14, 0.32, s * 0.21], [-0.94, 0.56, s * 0.16], 0.020, 260, rng, 1.0, 1.15);
    w.tube([-0.42, 0.06, s * 0.20], [-0.98, 0.50, s * 0.15], 0.018, 240, rng, 1.0, 1.15);
  }
  // Cross brace at steering head & pivot
  w.tube([0.76, 0.44, -0.16], [0.76, 0.44, 0.16], 0.026, 90, rng, 1.0, 1.1);
  w.tube([-0.46, -0.24, -0.21], [-0.46, -0.24, 0.21], 0.028, 110, rng, 1.0, 1.1);

  // 5. 948cc Inline-4 Engine, Radiator, 4-into-1 Headers & Aggressive Exhaust (10,600)
  // Crankcase / clutch / alternator covers
  w.boxShell(0.10, -0.32, 0, 0.78, 0.36, 0.52, 2600, rng, 3.0, 0.96);
  // Broad Inline-4 cylinder bank tilted forward 22 deg
  for (let c = 0; c < 4; c++) {
    const cz = -0.21 + c * 0.14;
    w.tube([0.22, -0.18, cz], [0.36, 0.16, cz], 0.082, 420, rng, 0.0, 0.92);
  }
  // Valve cover
  w.boxShell(0.36, 0.18, 0, 0.26, 0.10, 0.58, 650, rng, 0.0, 0.96);
  // Round clutch cover right / alternator left
  for (let i = 0; i < 420; i++) {
    const u = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 0.145;
    w.push(-0.04 + Math.cos(u) * r, -0.36 + Math.sin(u) * r, 0.295, r > 0.125 ? 0.0 : 3.0, 0.95);
    w.push(0.06 + Math.cos(u) * r, -0.34 + Math.sin(u) * r, -0.285, r > 0.125 ? 0.0 : 3.0, 0.92);
  }
  // Wide front radiator with fin lines
  w.boxShell(0.68, -0.05, 0, 0.065, 0.36, 0.54, 980, rng, 3.0, 0.86);
  // Iconic 4-into-1 curved exhaust header pipes
  for (let c = 0; c < 4; c++) {
    const cz = -0.20 + c * 0.133;
    w.polyline([
      [0.44, 0.04, cz],
      [0.58, -0.14, cz],
      [0.56, -0.46, cz * 0.85],
      [0.36, -0.63, cz * 0.48],
      [-0.10, -0.64, 0.08 + cz * 0.16],
    ], 0.028, 420, rng, 0.0, 0.95);
  }
  // Collector box & mid pipe
  w.boxShell(-0.34, -0.58, 0.12, 0.44, 0.14, 0.22, 460, rng, 3.0, 0.9);
  w.polyline([
    [-0.50, -0.54, 0.18],
    [-0.78, -0.36, 0.27],
    [-0.96, -0.16, 0.30],
  ], 0.042, 420, rng, 0.0, 1.0);
  // Aggressive angular upswept right muffler canister
  w.tube([-0.94, -0.16, 0.30], [-1.36, 0.18, 0.34], 0.068, 1280, rng, 0.0, 1.04, 0.082);
  // End cap accent
  for (let i = 0; i < 190; i++) {
    const u = rng() * Math.PI * 2;
    const r = rng() * 0.072;
    w.push(-1.37, 0.18 + Math.sin(u) * r, 0.34 + Math.cos(u) * r, r > 0.055 ? 1.0 : 3.0, 1.0);
  }

  // 6. Muscular Hunched Sugomi Fuel Tank, Forward Shrouds & Lower Belly Pan (8,600)
  w.sculptSurface((u, v, r) => {
    const x = lerp(-0.26, 0.68, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2; // 0 = center spine, 1 = lower outer edge
    // Classic crouched bulldog profile: peaks steeply around u=0.58
    const spineY = 0.44 + Math.sin(Math.pow(u, 0.72) * Math.PI) * 0.42;
    const halfWidth = 0.08 + Math.sin(Math.pow(u, 0.65) * Math.PI) * 0.29;
    const kneeScallop = (u < 0.46 && vt > 0.55) ? -0.055 * (1 - u / 0.46) : 0;
    const z = side * (Math.sin(vt * Math.PI * 0.5) * halfWidth + kneeScallop);
    const y = spineY - Math.pow(vt, 1.75) * 0.38;
    return [x, y, z];
  }, 4700, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    // Crisp Sugomi green accent crease along tank side!
    if (Math.abs(vt - 0.52) < 0.05 && u > 0.25 && u < 0.85) return 1.0;
    return 0.0;
  }, 0.98);

  // Sharp forward-thrusting radiator shrouds (classic Z900 dagger ears!)
  for (const s of [-1, 1]) {
    w.sculptSurface((u, v) => {
      const x = lerp(0.46, 0.96, u);
      const yTop = lerp(0.62, 0.34, u);
      const yBot = lerp(0.18, 0.02, Math.pow(u, 0.8));
      const y = lerp(yBot, yTop, v);
      const z = s * lerp(0.35, 0.27, u * 0.7 + (1 - v) * 0.3);
      return [x, y, z];
    }, 1250, rng, (u, v) => (v > 0.88 || (u > 0.86 && v > 0.3)) ? 1.0 : 0.0, 1.02);
  }

  // Aggressive lower belly pan / chin spoiler
  w.sculptSurface((u, v) => {
    const x = lerp(-0.24, 0.58, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const y = lerp(-0.62, -0.44, vt) + (u > 0.7 ? (u - 0.7) * 0.35 : 0);
    const z = side * lerp(0.10, 0.28, vt) * (0.65 + 0.35 * Math.sin(u * Math.PI));
    return [x, y, z];
  }, 1400, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return vt > 0.85 ? 1.0 : 3.0;
  }, 0.95);

  // 7. Crouched Sugomi Twin-LED Headlight Cowling, DRL Eyebrows & Front Hugger Fender (5,800)
  // Low aggressive mask housing
  w.sculptSurface((u, v) => {
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const y = lerp(0.16, 0.64, u);
    const noseCurve = Math.sin(u * Math.PI * 0.88);
    const x = 0.96 + noseCurve * 0.38 - vt * 0.26;
    const z = side * (vt * lerp(0.24, 0.19, u));
    return [x, y, z];
  }, 2400, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return (u > 0.88 && vt < 0.6) ? 1.0 : 0.0;
  }, 1.0);

  // Menacing twin LED headlight eyes & razor eyebrow DRLs (role = 2.0 ivory glow!)
  for (const s of [-1, 1]) {
    // Upper sharp eyebrow DRL slashing downward inward
    w.polyline([
      [1.30, 0.44, s * 0.04],
      [1.26, 0.49, s * 0.14],
      [1.18, 0.56, s * 0.22],
    ], 0.015, 360, rng, 2.0, 1.38);
    // Recessed projector eye
    for (let i = 0; i < 320; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.062;
      w.push(1.31 - r * 0.22, 0.35 + Math.sin(a) * r, s * 0.105 + Math.cos(a) * r, 2.0, 1.25);
    }
  }
  // Tiny aggressive meter visor
  w.sculptSurface((u, v) => {
    const x = lerp(1.06, 0.90, u);
    const y = lerp(0.60, 0.80, u);
    const z = (v - 0.5) * lerp(0.28, 0.18, u);
    return [x, y, z];
  }, 440, rng, (u) => (u > 0.88 ? 2.0 : 0.0), 0.9);
  // Tight hugger front fender hugging the 17" wheel
  w.sculptSurface((u, v) => {
    const ang = lerp(Math.PI * 0.24, Math.PI * 0.82, u);
    const r = 0.575;
    const z = (v - 0.5) * 0.24;
    return [1.32 + Math.cos(ang) * r, -0.36 + Math.sin(ang) * r, z];
  }, 1600, rng, (u) => (u < 0.08 || u > 0.92) ? 1.0 : 0.0, 0.94);

  // 8. Stepped Sport Seat, Upswept Sugomi Tail & Z-Shaped LED Taillight (4,800)
  // Rider seat
  w.sculptSurface((u, v) => {
    const x = lerp(-0.24, -0.78, u);
    const z = (v - 0.5) * lerp(0.26, 0.31, Math.sin(u * Math.PI));
    const y = 0.45 + Math.pow(u, 1.8) * 0.08 - Math.pow(Math.abs(v - 0.5) * 2, 2) * 0.04;
    return [x, y, z];
  }, 1350, rng, 3.0, 0.92);
  // Upswept sharp rear tail cowling & pillion seat
  w.sculptSurface((u, v) => {
    const x = lerp(-0.74, -1.52, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const topY = lerp(0.60, 0.86, u);
    const botY = lerp(0.42, 0.78, u);
    const halfW = lerp(0.24, 0.055, Math.pow(u, 0.85));
    const y = lerp(topY, botY, vt);
    const z = side * halfW * Math.sin(vt * Math.PI * 0.85);
    return [x, y, z];
  }, 2150, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return (vt > 0.78 && u < 0.75) ? 1.0 : 0.0;
  }, 1.0);
  // Iconic Z-shaped LED taillight!
  w.polyline([
    [-1.49, 0.83, -0.07],
    [-1.51, 0.83, 0.07],
    [-1.47, 0.76, -0.07],
    [-1.49, 0.76, 0.07],
  ], 0.012, 420, rng, 2.0, 1.35);
  // Minimalist tail tidy license stalk
  w.tube([-1.28, 0.60, 0], [-1.56, 0.30, 0], 0.022, 340, rng, 3.0, 0.88);
  w.boxShell(-1.58, 0.28, 0, 0.02, 0.16, 0.20, 260, rng, 0.0, 0.85);
  // Rear tire hugger
  w.sculptSurface((u, v) => {
    const ang = lerp(Math.PI * 0.20, Math.PI * 0.52, u);
    return [-1.32 + Math.cos(ang) * 0.59, -0.34 + Math.sin(ang) * 0.59, (v - 0.5) * 0.25];
  }, 280, rng, 3.0, 0.85);

  // 9. Low Wide Streetfighter Fatbar, Mirrors, Dash & Rearsets (3,400)
  // Handlebar risers + swept wide bar
  w.tube([0.78, 0.56, -0.08], [0.76, 0.68, -0.08], 0.02, 90, rng, 0.0, 0.9);
  w.tube([0.78, 0.56, 0.08], [0.76, 0.68, 0.08], 0.02, 90, rng, 0.0, 0.9);
  w.polyline([
    [0.64, 0.72, -0.62],
    [0.72, 0.71, -0.34],
    [0.76, 0.68, 0.0],
    [0.72, 0.71, 0.34],
    [0.64, 0.72, 0.62],
  ], 0.022, 980, rng, 0.0, 1.04);
  // Mirrors + stalks
  for (const s of [-1, 1]) {
    w.tube([0.71, 0.73, s * 0.44], [0.76, 0.94, s * 0.58], 0.011, 200, rng, 0.0, 0.85);
    w.boxShell(0.76, 0.96, s * 0.63, 0.04, 0.11, 0.19, 320, rng, 0.0, 0.95);
    // Levers
    w.tube([0.74, 0.71, s * 0.46], [0.80, 0.70, s * 0.62], 0.01, 110, rng, 0.0, 0.85);
    // Footpeg rearsets
    w.tube([-0.54, -0.28, s * 0.28], [-0.54, -0.28, s * 0.42], 0.015, 110, rng, 0.0, 0.95);
    w.tube([-0.44, -0.24, s * 0.24], [-0.62, -0.28, s * 0.28], 0.02, 110, rng, 0.0, 0.9);
    // Pillion pegs
    w.tube([-0.82, 0.36, s * 0.20], [-0.94, 0.14, s * 0.30], 0.014, 120, rng, 0.0, 0.88);
  }
  // Compact TFT dash screen glowing faintly ivory
  w.boxShell(0.88, 0.72, 0, 0.03, 0.11, 0.20, 420, rng, 2.0, 0.95);
  // Rider brake reservoir & subtle controls
  w.boxShell(0.74, 0.78, 0.38, 0.05, 0.06, 0.05, 100, rng, 0.0, 0.9);

  // 10. Precision Structural Contour Rim Lines (3,000)
  // Crisp silhouette spines tracing the crouched Sugomi posture
  for (let i = 0; i < 900; i++) {
    const u = rng();
    const x = lerp(-1.50, 1.30, u);
    const y = x < -0.74 ? lerp(0.86, 0.56, (x + 1.50) / 0.76)
      : x < -0.24 ? lerp(0.56, 0.45, (x + 0.74) / 0.50)
      : x < 0.68 ? 0.44 + Math.sin(Math.pow((x + 0.26) / 0.94, 0.72) * Math.PI) * 0.42
      : lerp(0.78, 0.42, (x - 0.68) / 0.62);
    w.push(x, y + 0.01, (rng() - 0.5) * 0.02, x > -0.2 && x < 0.7 ? 1.0 : 0.0, 1.15);
  }
  // Trellis joint accent glints
  const trellisNodes = [
    [0.78, 0.50], [0.36, 0.48], [-0.14, 0.32], [-0.46, -0.24],
    [0.40, 0.04], [-0.22, -0.10], [0.08, 0.39], [0.52, 0.49],
  ];
  for (let i = 0; i < 900; i++) {
    const node = trellisNodes[i % trellisNodes.length];
    const side = i % 2 === 0 ? 1 : -1;
    const a = rng() * Math.PI * 2;
    const r = rng() * 0.055;
    w.push(node[0] + Math.cos(a) * r, node[1] + Math.sin(a) * r, side * 0.24, 1.0, 1.32);
  }
  // Fine ground-shadow reflection edge line under wheels (very quiet calm anchor)
  for (let i = 0; i < 1200; i++) {
    const x = lerp(-1.75, 1.75, rng());
    const z = (rng() - 0.5) * 0.42;
    const dFront = Math.hypot(x - 1.32, z);
    const dRear = Math.hypot(x + 1.32, z);
    if (dFront < 0.55 || dRear < 0.55 || rng() < 0.22) {
      w.push(x, -0.90 + (rng() - 0.5) * 0.01, z, 3.0, 0.8);
    } else {
      const side = rng() < 0.5 ? 1 : -1;
      w.push(lerp(-1.1, 1.1, rng()), -0.895, side * (0.18 + rng() * 0.16), 3.0, 0.62);
    }
  }

  w.padRemaining(rng);
  return w;
}

/**
 * Generates the Triumph Tiger 900 — Tall rally adventure motorcycle
 * Dot budget: 8400 + 8400 + 4800 + 8200 + 10600 + 8600 + 5800 + 4800 + 3400 + 3000 = 66,000
 */
function buildTiger900(rng) {
  const w = new PointWriter(TOTAL_DOTS);

  // 1. Rear Wheel (8,400) — knobby dual-sport ADV tire + crossed wire spokes + gold pinstripe
  w.wheel({
    cx: -1.42, cy: -0.32, outerR: 0.58, rimR: 0.38, halfW: 0.165,
    crossWire: true, knobby: true, dualDisc: false, rimRole: 1.0, sprocket: true,
  }, 8400, rng);

  // 2. Front Wheel (8,400) — tall 21"/19" ADV front wheel + knobby tread + wire spokes + dual discs
  w.wheel({
    cx: 1.42, cy: -0.26, outerR: 0.64, rimR: 0.44, halfW: 0.115,
    crossWire: true, knobby: true, dualDisc: true, rimRole: 1.0,
  }, 8400, rng);

  // 3. Long-Travel Upright ADV Forks, Fork Guards & Extended Swingarm (4,800)
  for (const s of [-1, 1]) {
    const zf = s * 0.155;
    // Tall upright USD forks
    w.tube([0.84, 0.72, zf], [1.19, 0.12, zf], 0.044, 620, rng, 0.0, 1.02);
    w.tube([1.19, 0.12, zf], [1.42, -0.26, zf], 0.036, 460, rng, 0.0, 0.96);
    // Lower plastic fork guard
    w.boxShell(1.36, -0.05, zf * 1.12, 0.09, 0.28, 0.06, 150, rng, 0.0, 0.88);
    // Extended adventure swingarm
    w.tube([-0.48, -0.20, s * 0.17], [-1.42, -0.32, s * 0.21], 0.052, 660, rng, 0.0, 1.0, 0.038);
    w.tube([-0.74, -0.11, s * 0.18], [-1.24, -0.25, s * 0.20], 0.020, 140, rng, 0.0, 0.86);
  }
  // Drive chain
  w.tube([-0.38, -0.18, -0.20], [-1.42, -0.16, -0.20], 0.017, 220, rng, 3.0, 0.85);
  w.tube([-0.38, -0.30, -0.20], [-1.42, -0.47, -0.20], 0.017, 220, rng, 3.0, 0.85);
  // Gold-sprung long-travel rear adventure shock
  const shockPts = [];
  for (let i = 0; i <= 42; i++) {
    const t = i / 42;
    const ang = t * Math.PI * 13;
    shockPts.push([
      lerp(-0.56, -0.82, t) + Math.cos(ang) * 0.050,
      lerp(0.28, -0.24, t) + Math.sin(ang) * 0.05 * 0.28,
      Math.sin(ang) * 0.050,
    ]);
  }
  w.polyline(shockPts, 0.015, 360, rng, 1.0, 1.15);
  // Triple clamps
  w.boxShell(0.84, 0.72, 0, 0.18, 0.05, 0.36, 120, rng, 0.0, 0.9);
  w.boxShell(0.98, 0.44, 0, 0.16, 0.05, 0.36, 120, rng, 0.0, 0.9);

  // 4. SIGNATURE: Gold Tubular Crash Bars, Upper Tank Cage, Rear Pannier Frame & Luggage Rack (8,200 — role = 1.0!)
  for (const s of [-1, 1]) {
    // Bold sweeping lower engine crash bar loop
    w.polyline([
      [0.44, 0.24, s * 0.24],
      [0.54, 0.04, s * 0.43],
      [0.24, -0.38, s * 0.44],
      [-0.24, -0.36, s * 0.40],
      [-0.36, -0.06, s * 0.28],
    ], 0.025, 1180, rng, 1.0, 1.26);
    // Upper radiator / tank protection crash bar
    w.polyline([
      [0.54, 0.04, s * 0.43],
      [0.74, 0.38, s * 0.43],
      [0.64, 0.54, s * 0.38],
      [0.14, 0.48, s * 0.34],
      [-0.08, 0.16, s * 0.32],
    ], 0.023, 1080, rng, 1.0, 1.25);
    // Cross strut bracing crash bar
    w.tube([0.62, 0.24, s * 0.42], [0.22, -0.06, s * 0.39], 0.018, 280, rng, 1.0, 1.18);
    // Exposed inner frame rails
    w.tube([0.78, 0.62, s * 0.17], [-0.48, -0.18, s * 0.21], 0.022, 340, rng, 0.0, 0.96);
    // Auxiliary LED fog lamps mounted on crash bars!
    for (let i = 0; i < 190; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.055;
      w.push(0.75, 0.34 + Math.sin(a) * r, s * 0.46 + Math.cos(a) * r, r > 0.036 ? 1.0 : 2.0, 1.22);
    }
    // Rear adventure pannier / grab-rail rack frame
    w.polyline([
      [-0.58, 0.36, s * 0.24],
      [-1.02, 0.58, s * 0.28],
      [-1.54, 0.68, s * 0.26],
      [-1.54, 0.30, s * 0.32],
      [-1.02, 0.22, s * 0.32],
      [-1.02, 0.58, s * 0.28],
    ], 0.020, 740, rng, 1.0, 1.20);
  }
  // Front crash-bar cross bridge under beak
  w.tube([0.74, 0.38, -0.43], [0.84, 0.38, 0.0], 0.020, 160, rng, 1.0, 1.2);
  w.tube([0.84, 0.38, 0.0], [0.74, 0.38, 0.43], 0.020, 160, rng, 1.0, 1.2);
  // Flat rear top-box luggage rack plate
  w.boxShell(-1.58, 0.72, 0, 0.36, 0.035, 0.40, 320, rng, 1.0, 1.16);

  // 5. 888cc Inline-3 Engine, Aluminum Bash/Skid Plate, Radiator & High Rally Exhaust (10,600)
  // Crankcase / tall triple block
  w.boxShell(0.10, -0.24, 0, 0.76, 0.42, 0.46, 2600, rng, 3.0, 0.96);
  for (let c = 0; c < 3; c++) {
    const cz = -0.14 + c * 0.14;
    w.tube([0.20, -0.10, cz], [0.34, 0.28, cz], 0.085, 520, rng, 0.0, 0.92);
  }
  w.boxShell(0.35, 0.29, 0, 0.25, 0.10, 0.48, 600, rng, 0.0, 0.96);
  // Brushed aluminum bash / skid plate beneath engine!
  w.sculptSurface((u, v) => {
    const x = lerp(-0.34, 0.62, u);
    const z = (v - 0.5) * 0.46;
    const curve = u > 0.68 ? Math.pow((u - 0.68) / 0.32, 1.5) * 0.30 : 0;
    const edgeUp = Math.pow(Math.abs(v - 0.5) * 2, 2.2) * 0.12;
    return [x, -0.58 + curve + edgeUp, z];
  }, 1480, rng, (u, v) => (Math.abs(v - 0.5) > 0.43 || u > 0.92) ? 1.0 : 0.0, 0.96);
  // Twin-radiator cowled front
  w.boxShell(0.68, 0.08, 0, 0.075, 0.40, 0.48, 900, rng, 3.0, 0.86);
  // 3-into-1 curved exhaust headers sweeping above skid plate
  for (let c = 0; c < 3; c++) {
    const cz = -0.14 + c * 0.14;
    w.polyline([
      [0.42, 0.12, cz],
      [0.54, -0.06, cz],
      [0.52, -0.34, cz * 0.85],
      [0.30, -0.49, cz * 0.5],
      [-0.18, -0.50, 0.08 + cz * 0.2],
    ], 0.029, 440, rng, 0.0, 0.96);
  }
  // High-swept rally exhaust mid-pipe & tall silencer
  w.polyline([
    [-0.22, -0.49, 0.16],
    [-0.64, -0.26, 0.25],
    [-0.90, 0.06, 0.30],
  ], 0.042, 540, rng, 0.0, 1.0);
  w.tube([-0.88, 0.06, 0.30], [-1.42, 0.40, 0.33], 0.072, 1680, rng, 0.0, 1.04, 0.080);
  for (let i = 0; i < 200; i++) {
    const u = rng() * Math.PI * 2;
    const r = rng() * 0.072;
    w.push(-1.43, 0.40 + Math.sin(u) * r, 0.33 + Math.cos(u) * r, r > 0.055 ? 1.0 : 3.0, 1.0);
  }

  // 6. Tall 20L Adventure Fuel Tank & Shouldered Rally Fairing Panels (8,600)
  w.sculptSurface((u, v) => {
    const x = lerp(-0.24, 0.72, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const spineY = 0.58 + Math.sin(Math.pow(u, 0.85) * Math.PI) * 0.36;
    const halfWidth = 0.10 + Math.sin(Math.pow(u, 0.68) * Math.PI) * 0.31;
    const z = side * Math.sin(vt * Math.PI * 0.5) * halfWidth;
    const y = spineY - Math.pow(vt, 1.6) * 0.40;
    return [x, y, z];
  }, 4800, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    // Subtle Tiger ivory/gold rally graphic stripe
    if (Math.abs(u - 0.55) < 0.05 && vt > 0.2 && vt < 0.8) return 2.0;
    if (Math.abs(vt - 0.58) < 0.04 && u > 0.2) return 1.0;
    return 0.0;
  }, 0.98);

  // High rally radiator shrouds flaring forward to beak base
  for (const s of [-1, 1]) {
    w.sculptSurface((u, v) => {
      const x = lerp(0.46, 1.06, u);
      const yTop = lerp(0.84, 0.68, u);
      const yBot = lerp(0.16, 0.44, Math.pow(u, 0.8));
      const y = lerp(yBot, yTop, v);
      const z = s * lerp(0.36, 0.26, u);
      return [x, y, z];
    }, 1900, rng, (u, v) => (v > 0.90 || u > 0.90) ? 1.0 : 0.0, 1.02);
  }

  // 7. SIGNATURE: Iconic Triumph Front Beak, Tall Adventure Windscreen & Eyebrow DRLs (5,800)
  // Sharp sculpted front rally beak projecting over the tall wheel!
  w.sculptSurface((u, v) => {
    const x = lerp(0.96, 1.78, u);
    const z = (v - 0.5) * lerp(0.44, 0.085, Math.pow(u, 0.92));
    const arch = Math.sin(u * Math.PI * 0.62) * 0.07 - Math.pow(u, 1.4) * 0.16;
    const crown = (1 - Math.pow((v - 0.5) * 2, 2)) * 0.075 * (1 - u * 0.4);
    return [x, 0.56 + arch + crown, z];
  }, 1900, rng, (u, v) => (Math.abs(v - 0.5) > 0.39 || u > 0.84) ? 1.0 : 0.0, 1.12);

  // Tall upright curved Adventure Windscreen! (glowing ivory edges + fine dot mesh)
  w.sculptSurface((u, v) => {
    const y = lerp(0.82, 1.54, u);
    const x = lerp(1.06, 0.80, u) + (1 - Math.pow((v - 0.5) * 2, 2)) * 0.09;
    const z = (v - 0.5) * lerp(0.54, 0.38, Math.pow(u, 1.2));
    return [x, y, z];
  }, 1750, rng, (u, v) => {
    // Crisp frosted rally ivory border along entire windscreen rim!
    if (u > 0.90 || u < 0.06 || Math.abs(v - 0.5) > 0.44) return 2.0;
    return 1.0; // warm gold subtle glass glint
  }, 1.05);

  // Tiger 900 Signature DRL Eyebrows & Dual Headlight Projectors (role = 2.0 ivory!)
  for (const s of [-1, 1]) {
    w.polyline([
      [1.18, 0.72, s * 0.03],
      [1.16, 0.77, s * 0.14],
      [1.08, 0.79, s * 0.25],
    ], 0.015, 360, rng, 2.0, 1.38);
    for (let i = 0; i < 280; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.06;
      w.push(1.18 - r * 0.15, 0.67 + Math.sin(a) * r, s * 0.11 + Math.cos(a) * r, 2.0, 1.24);
    }
  }
  // Low tight secondary wheel fender beneath beak
  w.sculptSurface((u, v) => {
    const ang = lerp(Math.PI * 0.28, Math.PI * 0.78, u);
    return [1.42 + Math.cos(ang) * 0.675, -0.26 + Math.sin(ang) * 0.675, (v - 0.5) * 0.20];
  }, 870, rng, 0.0, 0.9);

  // 8. Plush Two-Piece Adventure Seat, High Tail & Mudguard (4,800)
  // Rider seat
  w.sculptSurface((u, v) => {
    const x = lerp(-0.22, -0.84, u);
    const z = (v - 0.5) * lerp(0.28, 0.36, Math.sin(u * Math.PI * 0.9));
    const y = 0.57 + Math.pow(u, 2.1) * 0.06 - Math.pow(Math.abs(v - 0.5) * 2, 2.2) * 0.04;
    return [x, y, z];
  }, 1550, rng, 3.0, 0.94);
  // Broad flat touring pillion seat + side tail panels
  w.sculptSurface((u, v) => {
    const x = lerp(-0.82, -1.48, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const topY = lerp(0.70, 0.74, u);
    const botY = lerp(0.50, 0.60, u);
    const halfW = lerp(0.26, 0.18, u);
    return [x, lerp(topY, botY, vt), side * halfW * Math.sin(vt * Math.PI * 0.85)];
  }, 1900, rng, (u, v) => (v > 0.4 && v < 0.6) ? 0.0 : 3.0, 0.96);
  // Taillight block
  w.boxShell(-1.52, 0.67, 0, 0.04, 0.09, 0.24, 380, rng, 2.0, 1.32);
  // Adventure rear fender & license guard
  w.polyline([
    [-1.44, 0.58, 0],
    [-1.66, 0.36, 0],
    [-1.74, 0.16, 0],
  ], 0.032, 470, rng, 3.0, 0.9);
  w.boxShell(-1.74, 0.16, 0, 0.02, 0.17, 0.21, 240, rng, 0.0, 0.85);
  w.sculptSurface((u, v) => {
    const ang = lerp(Math.PI * 0.16, Math.PI * 0.55, u);
    return [-1.42 + Math.cos(ang) * 0.615, -0.32 + Math.sin(ang) * 0.615, (v - 0.5) * 0.23];
  }, 260, rng, 3.0, 0.85);

  // 9. High Wide Touring Handlebars, Knuckle Handguards, Tall Mirrors & Rally TFT Dash (3,400)
  w.tube([0.82, 0.74, -0.09], [0.76, 0.92, -0.09], 0.022, 100, rng, 0.0, 0.92);
  w.tube([0.82, 0.74, 0.09], [0.76, 0.92, 0.09], 0.022, 100, rng, 0.0, 0.92);
  w.polyline([
    [0.62, 0.99, -0.70],
    [0.72, 0.97, -0.38],
    [0.76, 0.92, 0.0],
    [0.72, 0.97, 0.38],
    [0.62, 0.99, 0.70],
  ], 0.024, 920, rng, 0.0, 1.05);
  // Sculpted knuckle handguards!
  for (const s of [-1, 1]) {
    w.sculptSurface((u, v) => {
      const z = s * lerp(0.45, 0.72, u);
      const y = 0.99 + (v - 0.5) * 0.13;
      const x = 0.71 - u * 0.08 + Math.sin(u * Math.PI) * 0.06;
      return [x, y, z];
    }, 340, rng, (u, v) => (v > 0.82 || v < 0.18) ? 1.0 : 0.0, 1.0);
    // Tall touring mirrors
    w.tube([0.72, 0.99, s * 0.48], [0.72, 1.28, s * 0.62], 0.012, 190, rng, 0.0, 0.88);
    w.boxShell(0.72, 1.32, s * 0.68, 0.04, 0.13, 0.21, 310, rng, 0.0, 0.95);
    // Wide ADV footpegs
    w.tube([-0.40, -0.24, s * 0.26], [-0.40, -0.24, s * 0.44], 0.018, 120, rng, 0.0, 0.95);
    // Pillion peg brackets
    w.tube([-0.92, 0.32, s * 0.22], [-0.98, 0.08, s * 0.33], 0.015, 110, rng, 0.0, 0.88);
  }
  // Larger upright rally TFT dash sitting behind windscreen
  w.boxShell(0.92, 0.96, 0, 0.035, 0.15, 0.26, 360, rng, 2.0, 0.98);

  // 10. Structural Contour Edges & Quiet Anchor Reflection (3,000)
  // Signature spine line emphasizing windscreen → tank → flat seat → rear rack
  for (let i = 0; i < 900; i++) {
    const u = rng();
    const x = lerp(-1.74, 1.78, u);
    const y = x < -1.48 ? 0.72
      : x < -0.82 ? lerp(0.74, 0.68, (x + 1.48) / 0.66)
      : x < -0.24 ? 0.57
      : x < 0.72 ? 0.58 + Math.sin(Math.pow((x + 0.24) / 0.96, 0.85) * Math.PI) * 0.36
      : x < 1.06 ? lerp(0.84, 1.50, (x - 0.72) / 0.34)
      : lerp(0.56, 0.42, (x - 1.06) / 0.72);
    w.push(x, y + 0.01, (rng() - 0.5) * 0.025, x > 0.72 && x < 1.1 ? 2.0 : (x > 1.1 ? 1.0 : 0.0), 1.16);
  }
  // Gold crash-bar joint glints
  const goldNodes = [
    [0.54, 0.04], [0.24, -0.38], [-0.24, -0.36],
    [0.74, 0.38], [0.64, 0.54], [0.14, 0.48],
    [1.76, 0.43], [-1.58, 0.72],
  ];
  for (let i = 0; i < 900; i++) {
    const node = goldNodes[i % goldNodes.length];
    const side = i % 2 === 0 ? 1 : -1;
    const z = node[0] > 1.6 || node[0] < -1.4 ? (rng() - 0.5) * 0.14 : side * 0.43;
    const a = rng() * Math.PI * 2;
    const r = rng() * 0.05;
    w.push(node[0] + Math.cos(a) * r, node[1] + Math.sin(a) * r, z, 1.0, 1.3);
  }
  // Quiet ground anchor under wheels
  for (let i = 0; i < 1200; i++) {
    const x = lerp(-1.85, 1.85, rng());
    const z = (rng() - 0.5) * 0.42;
    const dFront = Math.hypot(x - 1.42, z);
    const dRear = Math.hypot(x + 1.42, z);
    if (dFront < 0.6 || dRear < 0.55 || rng() < 0.22) {
      w.push(x, -0.90 + (rng() - 0.5) * 0.01, z, 3.0, 0.8);
    } else {
      const side = rng() < 0.5 ? 1 : -1;
      w.push(lerp(-1.2, 1.2, rng()), -0.895, side * (0.18 + rng() * 0.16), 3.0, 0.62);
    }
  }

  w.padRemaining(rng);
  return w;
}

/**
 * Generates paired buffers ready for custom Three.js ShaderMaterial.
 */
export function generateMotorcycleClouds() {
  const rngZ = createRng(9002026);
  const rngT = createRng(9002027);
  const rngMeta = createRng(6600042);

  const z900 = buildZ900(rngZ);
  const tiger = buildTiger900(rngT);

  const aSeed = new Float32Array(TOTAL_DOTS);
  const aRingPos = new Float32Array(TOTAL_DOTS * 3);

  // Starting ring matches the centered 96-dot SVG loader circle in 3D space
  for (let i = 0; i < TOTAL_DOTS; i++) {
    aSeed[i] = rngMeta();
    const ang = (i % 96) / 96 * Math.PI * 2 + (rngMeta() - 0.5) * 0.04;
    const rad = 0.66 + (rngMeta() - 0.5) * 0.06;
    const i3 = i * 3;
    aRingPos[i3] = Math.cos(ang) * rad;
    aRingPos[i3 + 1] = Math.sin(ang) * rad;
    aRingPos[i3 + 2] = (rngMeta() - 0.5) * 0.12;
  }

  return {
    count: TOTAL_DOTS,
    z900Pos: z900.pos,
    z900Role: z900.role,
    z900Size: z900.size,
    tigerPos: tiger.pos,
    tigerRole: tiger.role,
    tigerSize: tiger.size,
    seed: aSeed,
    ringPos: aRingPos,
  };
}

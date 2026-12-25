/**
 * Procedural 3D Point Cloud & Blueprint Wireframe Generator — Exactly 66,000 dots
 *
 * Splits BOTH Kawasaki Z900 and Triumph Tiger 900 into 8 identical, mathematically
 * grouped mechanical sub-assemblies (matched index-for-index for silky morphing at
 * ANY scroll state — exploded, mid-assembly, or locked):
 *
 *   0 = Front wheel, tire, spokes & dual brake rotors        ( 9,200 pts)
 *   1 = Inverted front forks, fender, calipers & triple clamp( 5,200 pts)
 *   2 = Headlight housing, handlebars, mirrors & dash/screen ( 7,800 pts)
 *   3 = Exposed trellis frame / Tiger crash bars & cage      ( 8,800 pts)
 *   4 = Sculpted fuel tank & side shrouds                    ( 9,200 pts)
 *   5 = Engine block, cooling fins, radiator & exhaust       (11,000 pts)
 *   6 = Seat, subframe, sharp tail section & taillight       ( 5,600 pts)
 *   7 = Rear swingarm, shock, chain & rear wheel assembly    ( 9,200 pts)
 *                                                     Total = 66,000 pts
 *
 * Coordinate convention:
 *   +X = forward (front wheel +X, rear wheel -X)
 *   +Y = up (ground plane at y = -0.90)
 *   +Z = rider's right
 *
 * Roles:
 *   0.0 = metallic chassis / contour dot (#c9d4b8)
 *   1.0 = signature accent (Z900: #4dff4d trellis, Tiger: #d8a350 amber/titanium cage)
 *   2.0 = crisp LED DRL / headlight / dash / windscreen rim (#f0e5c8)
 *   3.0 = matte tire / dark mechanical (balanced luminance so always readable!)
 */

export const TOTAL_DOTS = 66000;
export const PART_COUNT = 8;

export const PART_BUDGETS = [
  9200,  // 0: Front wheel, tire, spokes & brake rotor
  5200,  // 1: Inverted front forks, fender & triple clamp
  7800,  // 2: Headlight housing, handlebars & mirrors
  8800,  // 3: Exposed trellis frame / crash cage
  9200,  // 4: Sculpted fuel tank & side shrouds
  11000, // 5: Engine block, radiator & exhaust headers/muffler
  5600,  // 6: Seat, subframe & sharp tail section
  9200,  // 7: Rear swingarm, shock & rear wheel assembly
];

/**
 * Exploded isometric/side-profile offsets + full-document staggered assembly windows (0 -> 1):
 *   0.00-0.15 (Hero):       Wide exploded blueprint view floating cleanly in 3D space
 *   0.15-0.35 (About):      Core trellis frame (3) & engine/exhaust (5) lock in
 *   0.35-0.55 (Experience): Fuel tank/shrouds (4) & seat/tail (6) lock in
 *   0.55-0.75 (Projects):   Rear wheel/swingarm (7), forks (1), cockpit (2), front wheel (0) converge
 *   0.75-0.90 (Skills):     Flowing micro-parts (nuts, bolts, washers, chain links, plate, levers, mirrors) snap in
 *   0.90-1.00 (Contact):    100% locked sharp and cleanly illuminated behind Contact
 */
export const PART_DEFS = [
  { id: 0, name: 'Front Wheel',      offset: [ 1.18, -0.44,  0.34], win: [0.60, 0.75], anchor: [ 1.34, -0.34, 0.0] },
  { id: 1, name: 'Front Forks',      offset: [ 0.68,  0.48,  0.18], win: [0.57, 0.72], anchor: [ 1.08,  0.12, 0.0] },
  { id: 2, name: 'Cockpit & Lights', offset: [ 0.66,  0.98, -0.28], win: [0.59, 0.74], anchor: [ 0.96,  0.66, 0.0] },
  { id: 3, name: 'Trellis Frame',    offset: [ 0.00,  0.16,  0.00], win: [0.15, 0.30], anchor: [ 0.16,  0.18, 0.0] },
  { id: 4, name: 'Fuel Tank',        offset: [ 0.10,  0.92,  0.22], win: [0.35, 0.50], anchor: [ 0.24,  0.56, 0.0] },
  { id: 5, name: 'Engine & Exhaust', offset: [ 0.04, -0.78, -0.20], win: [0.18, 0.35], anchor: [ 0.08, -0.28, 0.0] },
  { id: 6, name: 'Seat & Tail',      offset: [-0.82,  0.72, -0.18], win: [0.38, 0.55], anchor: [-0.94,  0.58, 0.0] },
  { id: 7, name: 'Rear Assembly',    offset: [-1.06, -0.46,  0.26], win: [0.55, 0.70], anchor: [-1.18, -0.30, 0.0] },
];

// Deterministic Mulberry32 PRNG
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

function norm3(x, y, z) {
  const l = Math.hypot(x, y, z);
  if (l < 1e-6) return [0, 1, 0];
  return [x / l, y / l, z / l];
}

/**
 * Structured point writer partitioned cleanly by sub-assembly part budgets.
 * Stores exact outward normals for realistic dynamic spotlight rim lighting.
 */
class StructuredPointWriter {
  constructor(budgets) {
    this.budgets = budgets;
    this.total = budgets.reduce((a, b) => a + b, 0);
    this.pos = new Float32Array(this.total * 3);
    this.normal = new Float32Array(this.total * 3);
    this.role = new Float32Array(this.total);
    this.size = new Float32Array(this.total);
    this.partId = new Float32Array(this.total);

    this.partStart = [];
    this.partEnd = [];
    let cursor = 0;
    for (const b of budgets) {
      this.partStart.push(cursor);
      cursor += b;
      this.partEnd.push(cursor);
    }

    this.activePart = 0;
    this.idx = 0;
    this.end = this.partEnd[0];
  }

  beginPart(id) {
    this.activePart = id;
    this.idx = this.partStart[id];
    this.end = this.partEnd[id];
  }

  endPart(rng) {
    const start = this.partStart[this.activePart];
    const written = this.idx - start;
    if (written <= 0) return;
    while (this.idx < this.end) {
      const src = start + Math.floor(rng() * written);
      const s3 = src * 3;
      const d3 = this.idx * 3;
      this.pos[d3] = this.pos[s3] + (rng() - 0.5) * 0.008;
      this.pos[d3 + 1] = this.pos[s3 + 1] + (rng() - 0.5) * 0.008;
      this.pos[d3 + 2] = this.pos[s3 + 2] + (rng() - 0.5) * 0.008;
      this.normal[d3] = this.normal[s3];
      this.normal[d3 + 1] = this.normal[s3 + 1];
      this.normal[d3 + 2] = this.normal[s3 + 2];
      this.role[this.idx] = this.role[src];
      this.size[this.idx] = this.size[src];
      this.partId[this.idx] = this.activePart;
      this.idx++;
    }
  }

  push(x, y, z, role = 0, size = 0.92, nx = 0, ny = 0.4, nz = 0.9) {
    if (this.idx >= this.end) return;
    const i3 = this.idx * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;

    const nl = Math.hypot(nx, ny, nz) || 1;
    this.normal[i3] = nx / nl;
    this.normal[i3 + 1] = ny / nl;
    this.normal[i3 + 2] = nz / nl;

    this.role[this.idx] = role;
    this.size[this.idx] = size;
    this.partId[this.idx] = this.activePart;
    this.idx++;
  }

  /** Structured ring/tube sampling (razor-crisp cylinders, forks, trellis struts, exhausts) */
  tube(a, b, radius, n, rng, role = 0, size = 0.96, rEnd = radius) {
    if (n <= 0) return;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len, uy = dy / len, uz = dz / len;

    const refX = Math.abs(ux) < 0.85 ? 1 : 0;
    const refY = Math.abs(ux) < 0.85 ? 0 : 1;
    let nx = -uz * refY;
    let ny = uz * refX;
    let nz = ux * refY - uy * refX;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;

    const bx = uy * nz - uz * ny;
    const by = uz * nx - ux * nz;
    const bz = ux * ny - uy * nx;

    // Quasi-structured rings + crisp axial contour lines (zero muddy scatter)
    const contourCount = Math.min(Math.floor(n * 0.28), Math.max(24, Math.floor(n / 6)));
    const ringCount = n - contourCount;

    const rings = Math.max(6, Math.round(Math.sqrt(ringCount * (len / (radius * 5 + 0.05)))));
    const perRing = Math.max(4, Math.floor(ringCount / rings));

    let emitted = 0;
    for (let ri = 0; ri < rings && emitted < ringCount; ri++) {
      const t = rings > 1 ? ri / (rings - 1) : 0.5;
      const r = lerp(radius, rEnd, t);
      const px = lerp(a[0], b[0], t);
      const py = lerp(a[1], b[1], t);
      const pz = lerp(a[2], b[2], t);
      const phase = (ri % 2) * (Math.PI / perRing);
      for (let ai = 0; ai < perRing && emitted < ringCount; ai++) {
        const ang = phase + (ai / perRing) * Math.PI * 2;
        const c = Math.cos(ang), s = Math.sin(ang);
        const rx = c * nx + s * bx;
        const ry = c * ny + s * by;
        const rz = c * nz + s * bz;
        this.push(px + r * rx, py + r * ry, pz + r * rz, role, size * (0.94 + 0.12 * rng()), rx, ry, rz);
        emitted++;
      }
    }

    // Axial crisp edge ribs along the tube (top/bottom/sides)
    const ribs = 4;
    const perRib = Math.max(1, Math.floor((n - emitted) / ribs));
    for (let k = 0; k < ribs; k++) {
      const ang = (k / ribs) * Math.PI * 2 + 0.35;
      const c = Math.cos(ang), s = Math.sin(ang);
      const rx = c * nx + s * bx;
      const ry = c * ny + s * by;
      const rz = c * nz + s * bz;
      const cnt = k === ribs - 1 ? (n - emitted) : Math.min(perRib, n - emitted);
      for (let j = 0; j < cnt; j++) {
        const t = cnt > 1 ? j / (cnt - 1) : 0.5;
        const r = lerp(radius, rEnd, t);
        this.push(
          lerp(a[0], b[0], t) + r * rx,
          lerp(a[1], b[1], t) + r * ry,
          lerp(a[2], b[2], t) + r * rz,
          role,
          size * 1.04,
          rx, ry, rz
        );
        emitted++;
      }
    }
  }

  /** Smooth polyline of structured tubes */
  polyline(pts, radius, totalN, rng, role = 0, size = 0.96, rEnd = radius) {
    if (pts.length < 2) return;
    const segLens = [];
    let totalLen = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]);
      segLens.push(l);
      totalLen += l;
    }
    let used = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const n = i === pts.length - 2
        ? totalN - used
        : Math.max(4, Math.round((segLens[i] / (totalLen || 1)) * totalN));
      used += n;
      const r0 = lerp(radius, rEnd, i / (pts.length - 1));
      const r1 = lerp(radius, rEnd, (i + 1) / (pts.length - 1));
      this.tube(pts[i], pts[i + 1], r0, n, rng, role, size, r1);
    }
  }

  /** Crisp chamfered box shell with emphasized edges */
  boxShell(cx, cy, cz, sx, sy, sz, n, rng, role = 0, size = 0.9) {
    const edgeN = Math.round(n * 0.32);
    const faceN = n - edgeN;
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;

    // 12 crisp wireframe edges sampled uniformly
    const edges = [
      [[-hx,-hy,-hz],[ hx,-hy,-hz],[0,-1,-1]], [[ hx,-hy,-hz],[ hx, hy,-hz],[1,0,-1]],
      [[ hx, hy,-hz],[-hx, hy,-hz],[0,1,-1]],  [[-hx, hy,-hz],[-hx,-hy,-hz],[-1,0,-1]],
      [[-hx,-hy, hz],[ hx,-hy, hz],[0,-1,1]],  [[ hx,-hy, hz],[ hx, hy, hz],[1,0,1]],
      [[ hx, hy, hz],[-hx, hy, hz],[0,1,1]],   [[-hx, hy, hz],[-hx,-hy, hz],[-1,0,1]],
      [[-hx,-hy,-hz],[-hx,-hy, hz],[-1,-1,0]], [[ hx,-hy,-hz],[ hx,-hy, hz],[1,-1,0]],
      [[ hx, hy,-hz],[ hx, hy, hz],[1,1,0]],   [[-hx, hy,-hz],[-hx, hy, hz],[-1,1,0]],
    ];
    const perEdge = Math.max(2, Math.floor(edgeN / 12));
    for (let e = 0; e < 12; e++) {
      const [a, b, nn] = edges[e];
      for (let i = 0; i < perEdge; i++) {
        const t = perEdge > 1 ? i / (perEdge - 1) : 0.5;
        this.push(
          cx + lerp(a[0], b[0], t),
          cy + lerp(a[1], b[1], t),
          cz + lerp(a[2], b[2], t),
          role === 3.0 ? 0.0 : role,
          size * 1.04,
          nn[0], nn[1], nn[2]
        );
      }
    }

    // Structured face grid
    const aXY = sx * sy, aXZ = sx * sz, aYZ = sy * sz;
    const sum = aXY + aXZ + aYZ || 1;
    for (let i = 0; i < faceN; i++) {
      const p = rng() * sum;
      let x = (rng() - 0.5) * sx;
      let y = (rng() - 0.5) * sy;
      let z = (rng() - 0.5) * sz;
      let nx = 0, ny = 0, nz = 0;
      if (p < aXY) {
        const s = rng() < 0.5 ? -1 : 1;
        z = s * hz; nz = s;
      } else if (p < aXY + aXZ) {
        const s = rng() < 0.5 ? -1 : 1;
        y = s * hy; ny = s;
      } else {
        const s = rng() < 0.5 ? -1 : 1;
        x = s * hx; nx = s;
      }
      this.push(cx + x, cy + y, cz + z, role, size * (0.86 + 0.2 * rng()), nx, ny, nz);
    }
  }

  /** Structured parametric hull with crisp perimeter contours + ordered interior lattice */
  sculptSurface(profileFn, n, rng, roleFn, size = 0.92) {
    const contourN = Math.round(n * 0.24);
    const bodyN = n - contourN;

    // 1. Razor-crisp contour lines along u=0, u=1, v=0, v=0.5, v=1
    const lines = 5;
    const perLine = Math.max(8, Math.floor(contourN / lines));
    for (let l = 0; l < lines; l++) {
      for (let i = 0; i < perLine; i++) {
        const t = i / (perLine - 1);
        let u, v;
        if (l === 0) { u = t; v = 0.02; }
        else if (l === 1) { u = t; v = 0.98; }
        else if (l === 2) { u = 0.02; v = t; }
        else if (l === 3) { u = 0.98; v = t; }
        else { u = t; v = 0.5; }
        const pt = profileFn(u, v, rng);
        const ptU = profileFn(Math.min(1, u + 0.015), v, rng);
        const ptV = profileFn(u, Math.min(1, v + 0.015), rng);
        const du = [ptU[0] - pt[0], ptU[1] - pt[1], ptU[2] - pt[2]];
        const dv = [ptV[0] - pt[0], ptV[1] - pt[1], ptV[2] - pt[2]];
        let nx = du[1] * dv[2] - du[2] * dv[1];
        let ny = du[2] * dv[0] - du[0] * dv[2];
        let nz = du[0] * dv[1] - du[1] * dv[0];
        if (pt[2] < 0 && nz > 0) { nx = -nx; ny = -ny; nz = -nz; }
        if (pt[2] > 0 && nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const role = typeof roleFn === 'function' ? roleFn(u, v, pt, rng) : roleFn;
        this.push(pt[0], pt[1], pt[2], role, size * 1.04, nx, ny, nz);
      }
    }

    // 2. Stratified surface grid (zero clumping!)
    const cols = Math.max(12, Math.round(Math.sqrt(bodyN * 1.35)));
    const rows = Math.max(8, Math.ceil(bodyN / cols));
    let emitted = 0;
    for (let r = 0; r < rows && emitted < bodyN; r++) {
      const vBase = (r + 0.5) / rows;
      for (let c = 0; c < cols && emitted < bodyN; c++) {
        const u = Math.min(1, Math.max(0, (c + 0.2 + rng() * 0.6) / cols));
        const v = Math.min(1, Math.max(0, vBase + (rng() - 0.5) * (0.45 / rows)));
        const pt = profileFn(u, v, rng);
        // Outward normal approximate via radial/z vector
        const nx = (pt[0] - 0.2) * 0.12;
        const ny = (pt[1] - 0.15) * 0.45 + 0.25;
        const nz = pt[2] * 2.2;
        const role = typeof roleFn === 'function' ? roleFn(u, v, pt, rng) : roleFn;
        this.push(pt[0], pt[1], pt[2], role, size * (0.86 + 0.18 * rng()), nx, ny, nz);
        emitted++;
      }
    }
  }

  /**
   * Razor-sharp motorcycle wheel: crisp tread rings, dual sidewall contours,
   * gleaming pinstripe rim circles, unmistakably defined spokes, petal/round rotors,
   * hub & optional rear chain sprocket.
   */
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

    const tireN = Math.round(n * 0.46);
    const rimN = Math.round(n * 0.20);
    const spokeN = Math.round(n * 0.16);
    const discN = Math.round(n * (dualDisc ? 0.12 : 0.08));
    const hubN = n - tireN - rimN - spokeN - discN;

    const tubeR = (outerR - rimR) * 0.56;
    const majorR = outerR - tubeR;

    // 1. Structured tire carcass: staggered concentric rings (eliminates radial moiré banding)
    const uRings = 160;
    const vSteps = Math.max(12, Math.floor(tireN / uRings));
    for (let ui = 0; ui < uRings; ui++) {
      const uBase = (ui / uRings) * Math.PI * 2;
      for (let vi = 0; vi < vSteps; vi++) {
        const vt = vSteps > 1 ? vi / (vSteps - 1) : 0.5;
        const v = (vt - 0.5) * Math.PI * 1.48;
        const u = uBase + (vi % 2) * (Math.PI / uRings) + (rng() - 0.5) * 0.012;
        const cu = Math.cos(u), su = Math.sin(u);
        let rr = majorR + Math.cos(v) * tubeR;
        const zz = Math.sin(v) * halfW;

        let isRidge = false;
        if (knobby && Math.abs(v) < 0.96) {
          const blockU = Math.sin(u * 24) > 0.16;
          const blockV = Math.cos(v * 7.2) > -0.15;
          if (blockU && blockV) { rr += 0.028; isRidge = true; }
          else rr -= 0.006;
        } else if (!knobby && Math.abs(v) < 0.85) {
          const groove = Math.sin(u * 18 + Math.abs(v) * 6);
          if (groove > 0.86) rr -= 0.011;
          else if (Math.abs(v) < 0.12 || Math.abs(Math.abs(v) - 0.72) < 0.08) isRidge = true;
        }

        const onSilhouette = vi === 0 || vi === vSteps - 1 || Math.abs(v) < 0.09;
        const role = (onSilhouette || isRidge) ? 0.0 : 3.0;
        const size = onSilhouette ? 1.0 : (isRidge ? 0.94 : 0.86);
        const nx = cu * Math.cos(v);
        const ny = su * Math.cos(v);
        const nz = Math.sin(v);
        this.push(cx + cu * rr, cy + su * rr, zz, role, size, nx, ny, nz);
      }
    }

    // 2. Crisp rim barrel + razor-bright dual accent pinstripe rings
    const stripeN = Math.round(rimN * 0.52);
    const barrelN = rimN - stripeN;
    for (let i = 0; i < stripeN; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const u = (Math.floor(i / 2) / (stripeN / 2)) * Math.PI * 2;
      const cu = Math.cos(u), su = Math.sin(u);
      const r = rimR + 0.005;
      this.push(cx + cu * r, cy + su * r, side * (halfW * 0.84), rimRole, 1.06, cu * 0.5, su * 0.5, side * 0.86);
    }
    for (let i = 0; i < barrelN; i++) {
      const u = (i / barrelN) * Math.PI * 2;
      const row = (i % 5) / 4 - 0.5;
      const z = row * halfW * 1.48;
      const r = rimR - 0.022 + (i % 2) * 0.014;
      this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, z, 0.0, 0.86, Math.cos(u) * 0.4, Math.sin(u) * 0.4, z * 4);
    }

    // 3. Unmistakably sharp spokes (cast Y-spokes vs ADV crossed wire spokes)
    if (crossWire) {
      const wireCount = 36;
      const perWire = Math.max(8, Math.floor(spokeN / wireCount));
      for (let s = 0; s < wireCount; s++) {
        const a0 = (s / wireCount) * Math.PI * 2;
        const dir = s % 2 === 0 ? 1 : -1;
        const a1 = a0 + dir * 0.42;
        const side = (s % 4 < 2 ? 1 : -1) * 0.056;
        const zRim = (s % 2 === 0 ? 1 : -1) * 0.014;
        const ax = cx + Math.cos(a0) * 0.09, ay = cy + Math.sin(a0) * 0.09;
        const bx = cx + Math.cos(a1) * (rimR - 0.018), by = cy + Math.sin(a1) * (rimR - 0.018);
        for (let k = 0; k < perWire; k++) {
          const t = k / (perWire - 1);
          this.push(lerp(ax, bx, t), lerp(ay, by, t), lerp(side, zRim, t), 0.0, 0.84, 0, 0, side > 0 ? 1 : -1);
        }
      }
    } else {
      const pairs = Math.max(5, Math.floor(spokes / 2));
      const perSpoke = Math.floor(spokeN / (pairs * 2));
      for (let p = 0; p < pairs; p++) {
        const base = (p / pairs) * Math.PI * 2;
        for (let k = -1; k <= 1; k += 2) {
          const aHub = base + k * 0.09;
          const aRim = base + k * 0.26;
          this.tube(
            [cx + Math.cos(aHub) * 0.095, cy + Math.sin(aHub) * 0.095, 0],
            [cx + Math.cos(aRim) * (rimR - 0.018), cy + Math.sin(aRim) * (rimR - 0.018), 0],
            0.018,
            perSpoke,
            rng,
            0.0,
            0.94,
            0.014
          );
        }
      }
    }

    // 4. Crisp brake disc rotor(s) with outer petal ring & drilled carrier
    const sides = dualDisc ? [-1, 1] : [1];
    const perSide = Math.floor(discN / sides.length);
    for (const side of sides) {
      const zDisc = side * (halfW * 0.72 + 0.016);
      const ringCount = Math.round(perSide * 0.45);
      const fillCount = perSide - ringCount;
      // Razor-sharp outer rotor circumference
      for (let i = 0; i < ringCount; i++) {
        const u = (i / ringCount) * Math.PI * 2;
        const petal = dualDisc && !crossWire ? Math.sin(u * 10) * 0.013 : 0;
        const r = discR + petal;
        this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, zDisc, 0.0, 0.98, 0, 0, side);
      }
      // Inner drilled carrier & braking track
      for (let i = 0; i < fillCount; i++) {
        const u = (i / fillCount) * Math.PI * 2 * 3;
        const r = discR * lerp(0.56, 0.95, (i % 5) / 4);
        const hole = Math.sin(u * 12) > 0.72 && r < discR * 0.85;
        if (hole) continue;
        this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, zDisc, r < discR * 0.68 ? 3.0 : 0.0, 0.80, 0, 0, side);
      }
    }

    // 5. Hub, axle & optional rear sprocket with teeth
    for (let i = 0; i < hubN; i++) {
      if (sprocket && i < hubN * 0.56) {
        const u = (i / (hubN * 0.56)) * Math.PI * 2;
        const tooth = (i % 2 === 0) ? 0.014 : 0;
        const r = i % 3 === 0 ? (0.14 + tooth) : (0.075 + (i % 4) * 0.018);
        this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, -halfW - 0.028, 0.0, 0.88, 0, 0, -1);
      } else {
        const u = (i / hubN) * Math.PI * 2;
        const z = ((i % 9) / 8 - 0.5) * (halfW * 1.5);
        const r = 0.088;
        this.push(cx + Math.cos(u) * r, cy + Math.sin(u) * r, z, 0.0, 0.90, Math.cos(u), Math.sin(u), 0);
      }
    }
  }
}

/**
 * Helper to append structural wireframe line segments tagged with partId & role.
 */
class WireframeBuilder {
  constructor() {
    this.pos = [];
    this.role = [];
    this.partId = [];
  }

  segment(a, b, partId, role = 0.0) {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    this.role.push(role, role);
    this.partId.push(partId, partId);
  }

  polyline(pts, partId, role = 0.0, closed = false) {
    for (let i = 0; i < pts.length - 1; i++) {
      this.segment(pts[i], pts[i + 1], partId, role);
    }
    if (closed && pts.length > 2) {
      this.segment(pts[pts.length - 1], pts[0], partId, role);
    }
  }

  circle(cx, cy, z, r, segs, partId, role = 0.0) {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      this.segment(
        [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z],
        [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z],
        partId,
        role
      );
    }
  }
}

/* ============================================================================
   KAWASAKI Z900 — Crouched Sugomi Streetfighter (8 sub-assemblies, 66,000 pts)
   ============================================================================ */
function buildZ900(rng) {
  const w = new StructuredPointWriter(PART_BUDGETS);
  const wf = new WireframeBuilder();

  // --- PART 0: Front wheel, tire, spokes & dual petal brake rotors (9,200) ---
  w.beginPart(0);
  w.wheel({
    cx: 1.32, cy: -0.36, outerR: 0.54, rimR: 0.36, halfW: 0.135,
    spokes: 10, crossWire: false, knobby: false, dualDisc: true, rimRole: 1.0,
  }, 9200, rng);
  w.endPart(rng);

  wf.circle(1.32, -0.36, 0.115, 0.54, 48, 0, 0.0);
  wf.circle(1.32, -0.36, -0.115, 0.54, 48, 0, 0.0);
  wf.circle(1.32, -0.36, 0.114, 0.36, 40, 0, 1.0);
  wf.circle(1.32, -0.36, -0.114, 0.36, 40, 0, 1.0);
  wf.circle(1.32, -0.36, 0.114, 0.258, 32, 0, 0.0);
  wf.circle(1.32, -0.36, -0.114, 0.258, 32, 0, 0.0);
  for (let p = 0; p < 5; p++) {
    const b = (p / 5) * Math.PI * 2;
    for (const k of [-1, 1]) {
      wf.segment(
        [1.32 + Math.cos(b + k * 0.09) * 0.09, -0.36 + Math.sin(b + k * 0.09) * 0.09, 0],
        [1.32 + Math.cos(b + k * 0.26) * 0.35, -0.36 + Math.sin(b + k * 0.26) * 0.35, 0],
        0, 0.0
      );
    }
  }

  // --- PART 1: Inverted front forks, fender, calipers & triple clamp (5,200) ---
  w.beginPart(1);
  for (const s of [-1, 1]) {
    const zf = s * 0.16;
    w.tube([0.84, 0.54, zf], [1.14, 0.02, zf], 0.044, 760, rng, 0.0, 0.98);
    w.tube([1.14, 0.02, zf], [1.32, -0.36, zf], 0.032, 540, rng, 0.0, 0.95);
    w.boxShell(1.16, -0.34, s * 0.125, 0.12, 0.15, 0.075, 220, rng, 0.0, 0.88);
    wf.segment([0.84, 0.54, zf], [1.32, -0.36, zf], 1, 0.0);
  }
  w.boxShell(0.84, 0.54, 0, 0.18, 0.05, 0.39, 260, rng, 0.0, 0.92);
  w.boxShell(0.95, 0.30, 0, 0.16, 0.045, 0.39, 260, rng, 0.0, 0.92);
  w.sculptSurface((u, v) => {
    const ang = lerp(Math.PI * 0.22, Math.PI * 0.84, u);
    const r = 0.575;
    return [1.32 + Math.cos(ang) * r, -0.36 + Math.sin(ang) * r, (v - 0.5) * 0.24];
  }, 1640, rng, (u) => (u < 0.08 || u > 0.92) ? 1.0 : 0.0, 0.94);
  wf.segment([0.84, 0.54, -0.19], [0.84, 0.54, 0.19], 1, 0.0);
  wf.segment([0.95, 0.30, -0.19], [0.95, 0.30, 0.19], 1, 0.0);
  w.endPart(rng);

  // --- PART 2: Headlight housing, handlebars, mirrors & TFT dash (7,800) ---
  w.beginPart(2);
  w.sculptSurface((u, v) => {
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const y = lerp(0.16, 0.64, u);
    const noseCurve = Math.sin(u * Math.PI * 0.88);
    const x = 0.96 + noseCurve * 0.38 - vt * 0.26;
    const z = side * (vt * lerp(0.24, 0.19, u));
    return [x, y, z];
  }, 2800, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return (u > 0.88 && vt < 0.6) ? 1.0 : 0.0;
  }, 0.96);

  // Twin LED eyebrow DRLs + projector eyes (crisp controlled ivory)
  for (const s of [-1, 1]) {
    const drl = [
      [1.30, 0.44, s * 0.04],
      [1.26, 0.49, s * 0.14],
      [1.18, 0.56, s * 0.22],
    ];
    w.polyline(drl, 0.013, 380, rng, 2.0, 1.08);
    wf.polyline(drl, 2, 2.0);
    for (let i = 0; i < 260; i++) {
      const a = (i / 260) * Math.PI * 2;
      const r = Math.sqrt((i % 13) / 12) * 0.058;
      w.push(1.31 - r * 0.22, 0.35 + Math.sin(a) * r, s * 0.105 + Math.cos(a) * r, 2.0, 1.0, 0.95, 0.1, s * 0.2);
    }
  }
  w.sculptSurface((u, v) => {
    const x = lerp(1.06, 0.90, u);
    const y = lerp(0.60, 0.80, u);
    const z = (v - 0.5) * lerp(0.28, 0.18, u);
    return [x, y, z];
  }, 620, rng, (u) => (u > 0.88 ? 2.0 : 0.0), 0.90);

  // Wide streetfighter handlebars + risers + mirrors + levers + TFT dash
  w.tube([0.78, 0.56, -0.08], [0.76, 0.68, -0.08], 0.02, 130, rng, 0.0, 0.9);
  w.tube([0.78, 0.56, 0.08], [0.76, 0.68, 0.08], 0.02, 130, rng, 0.0, 0.9);
  const barPts = [
    [0.64, 0.72, -0.62],
    [0.72, 0.71, -0.34],
    [0.76, 0.68, 0.0],
    [0.72, 0.71, 0.34],
    [0.64, 0.72, 0.62],
  ];
  w.polyline(barPts, 0.022, 1180, rng, 0.0, 0.98);
  wf.polyline(barPts, 2, 0.0);
  for (const s of [-1, 1]) {
    w.tube([0.71, 0.73, s * 0.44], [0.76, 0.94, s * 0.58], 0.011, 220, rng, 0.0, 0.86);
    wf.segment([0.71, 0.73, s * 0.44], [0.76, 0.94, s * 0.58], 2, 0.0);
    w.boxShell(0.76, 0.96, s * 0.63, 0.04, 0.11, 0.19, 360, rng, 0.0, 0.92);
    w.tube([0.74, 0.71, s * 0.46], [0.80, 0.70, s * 0.62], 0.01, 130, rng, 0.0, 0.85);
  }
  w.boxShell(0.88, 0.72, 0, 0.03, 0.11, 0.20, 440, rng, 2.0, 0.92);
  w.boxShell(0.74, 0.78, 0.38, 0.05, 0.06, 0.05, 110, rng, 0.0, 0.90);
  w.endPart(rng);

  // --- PART 3: SIGNATURE Exposed Kawasaki Green Steel Trellis Frame (8,800) ---
  w.beginPart(3);
  for (const s of [-1, 1]) {
    const zo = s * 0.255;
    const zn = s * 0.17;
    const struts = [
      [[0.78, 0.50, zn], [0.36, 0.48, zo], 0.030, 560],
      [[0.36, 0.48, zo], [-0.14, 0.32, zo * 0.95], 0.030, 580],
      [[-0.14, 0.32, zo * 0.95], [-0.46, -0.24, s * 0.20], 0.032, 600],
      [[0.74, 0.32, zn], [0.40, 0.04, zo], 0.025, 440],
      [[0.40, 0.04, zo], [-0.22, -0.10, zo * 0.92], 0.025, 520],
      [[-0.22, -0.10, zo * 0.92], [-0.46, -0.24, s * 0.20], 0.027, 340],
      [[0.52, 0.49, s * 0.22], [0.40, 0.04, zo], 0.020, 260],
      [[0.36, 0.48, zo], [0.06, -0.02, zo], 0.020, 280],
      [[0.08, 0.39, zo], [-0.22, -0.10, zo * 0.92], 0.020, 280],
      [[-0.14, 0.32, zo * 0.95], [-0.22, -0.10, zo * 0.92], 0.020, 220],
    ];
    for (const [a, b, r, cnt] of struts) {
      w.tube(a, b, r, cnt, rng, 1.0, 1.08);
      wf.segment(a, b, 3, 1.0);
    }
    // Exposed diagonal gusset weld nodes
    for (const node of [[0.78, 0.50, zn], [0.36, 0.48, zo], [-0.14, 0.32, zo * 0.95], [-0.46, -0.24, s * 0.20], [0.40, 0.04, zo], [-0.22, -0.10, zo * 0.92]]) {
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        w.push(node[0] + Math.cos(a) * 0.036, node[1] + Math.sin(a) * 0.036, node[2], 1.0, 1.15, Math.cos(a), Math.sin(a), s * 0.5);
      }
    }
  }
  w.tube([0.76, 0.44, -0.16], [0.76, 0.44, 0.16], 0.026, 180, rng, 1.0, 1.04);
  w.tube([-0.46, -0.24, -0.21], [-0.46, -0.24, 0.21], 0.028, 220, rng, 1.0, 1.04);
  wf.segment([0.76, 0.44, -0.16], [0.76, 0.44, 0.16], 3, 1.0);
  wf.segment([-0.46, -0.24, -0.21], [-0.46, -0.24, 0.21], 3, 1.0);
  w.endPart(rng);

  // --- PART 4: Sculpted fuel tank & forward Sugomi radiator shrouds (9,200) ---
  w.beginPart(4);
  w.sculptSurface((u, v) => {
    const x = lerp(-0.26, 0.68, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const spineY = 0.44 + Math.sin(Math.pow(u, 0.72) * Math.PI) * 0.42;
    const halfWidth = 0.08 + Math.sin(Math.pow(u, 0.65) * Math.PI) * 0.29;
    const kneeScallop = (u < 0.46 && vt > 0.55) ? -0.055 * (1 - u / 0.46) : 0;
    const z = side * (Math.sin(vt * Math.PI * 0.5) * halfWidth + kneeScallop);
    const y = spineY - Math.pow(vt, 1.75) * 0.38;
    return [x, y, z];
  }, 5400, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    if (Math.abs(vt - 0.52) < 0.045 && u > 0.22 && u < 0.86) return 1.0;
    return 0.0;
  }, 0.94);

  // Crisp tank center spine wireframe
  const spinePts = [];
  for (let i = 0; i <= 18; i++) {
    const u = i / 18;
    spinePts.push([lerp(-0.26, 0.68, u), 0.44 + Math.sin(Math.pow(u, 0.72) * Math.PI) * 0.42, 0]);
  }
  wf.polyline(spinePts, 4, 0.0);

  for (const s of [-1, 1]) {
    w.sculptSurface((u, v) => {
      const x = lerp(0.46, 0.96, u);
      const yTop = lerp(0.62, 0.34, u);
      const yBot = lerp(0.18, 0.02, Math.pow(u, 0.8));
      const y = lerp(yBot, yTop, v);
      const z = s * lerp(0.35, 0.27, u * 0.7 + (1 - v) * 0.3);
      return [x, y, z];
    }, 1900, rng, (u, v) => (v > 0.88 || (u > 0.86 && v > 0.3)) ? 1.0 : 0.0, 0.96);
    wf.polyline([[0.46, 0.62, s * 0.35], [0.96, 0.34, s * 0.27], [0.96, 0.02, s * 0.27], [0.46, 0.18, s * 0.35]], 4, 1.0, true);
  }
  w.endPart(rng);

  // --- PART 5: 948cc Inline-4 engine, cooling fins, radiator & 4-into-1 exhaust (11,000) ---
  w.beginPart(5);
  w.boxShell(0.10, -0.32, 0, 0.78, 0.36, 0.52, 2300, rng, 3.0, 0.90);
  // Broad Inline-4 cylinder bank with horizontal cooling fin ribs!
  for (let c = 0; c < 4; c++) {
    const cz = -0.21 + c * 0.14;
    w.tube([0.22, -0.18, cz], [0.36, 0.16, cz], 0.082, 420, rng, 0.0, 0.90);
    // crisp cooling fin rings
    for (let f = 0; f < 5; f++) {
      const ft = f / 4;
      const fx = lerp(0.24, 0.34, ft);
      const fy = lerp(-0.12, 0.11, ft);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        w.push(fx + Math.cos(a) * 0.095, fy, cz + Math.sin(a) * 0.068, 0.0, 0.88, Math.cos(a), 0.2, Math.sin(a));
      }
    }
  }
  w.boxShell(0.36, 0.18, 0, 0.26, 0.10, 0.58, 620, rng, 0.0, 0.94);
  // Clutch & alternator circular covers (raised readability!)
  for (let i = 0; i < 360; i++) {
    const u = (i / 360) * Math.PI * 2;
    const r = Math.sqrt((i % 15) / 14) * 0.145;
    w.push(-0.04 + Math.cos(u) * r, -0.36 + Math.sin(u) * r, 0.295, r > 0.115 ? 0.0 : 3.0, 0.92, 0, 0, 1);
    w.push(0.06 + Math.cos(u) * r, -0.34 + Math.sin(u) * r, -0.285, r > 0.115 ? 0.0 : 3.0, 0.90, 0, 0, -1);
  }
  wf.circle(-0.04, -0.36, 0.30, 0.145, 24, 5, 0.0);
  wf.circle(0.06, -0.34, -0.29, 0.145, 24, 5, 0.0);

  // Radiator + horizontal fin grid
  w.boxShell(0.68, -0.05, 0, 0.065, 0.36, 0.54, 960, rng, 0.0, 0.86);

  // 4-into-1 sweeping exhaust headers
  for (let c = 0; c < 4; c++) {
    const cz = -0.20 + c * 0.133;
    const pts = [
      [0.44, 0.04, cz],
      [0.58, -0.14, cz],
      [0.56, -0.46, cz * 0.85],
      [0.36, -0.63, cz * 0.48],
      [-0.10, -0.64, 0.08 + cz * 0.16],
    ];
    w.polyline(pts, 0.028, 430, rng, 0.0, 0.94);
    wf.polyline(pts, 5, 0.0);
  }
  // Collector, mid-pipe & crisp upswept muffler canister
  w.boxShell(-0.34, -0.58, 0.12, 0.44, 0.14, 0.22, 480, rng, 0.0, 0.90);
  const midPts = [
    [-0.50, -0.54, 0.18],
    [-0.78, -0.36, 0.27],
    [-0.96, -0.16, 0.30],
  ];
  w.polyline(midPts, 0.042, 440, rng, 0.0, 0.96);
  wf.polyline(midPts, 5, 0.0);
  w.tube([-0.94, -0.16, 0.30], [-1.36, 0.18, 0.34], 0.070, 1280, rng, 0.0, 1.0, 0.084);
  wf.segment([-0.94, -0.16, 0.30], [-1.36, 0.18, 0.34], 5, 0.0);
  for (let i = 0; i < 200; i++) {
    const u = (i / 200) * Math.PI * 2;
    const r = (i % 4 === 0 ? 0.078 : 0.056);
    w.push(-1.37, 0.18 + Math.sin(u) * r, 0.34 + Math.cos(u) * r, r > 0.065 ? 1.0 : 3.0, 0.96, -1, 0, 0);
  }
  // Lower belly pan chin spoiler
  w.sculptSurface((u, v) => {
    const x = lerp(-0.24, 0.58, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const y = lerp(-0.62, -0.44, vt) + (u > 0.7 ? (u - 0.7) * 0.35 : 0);
    const z = side * lerp(0.10, 0.28, vt) * (0.65 + 0.35 * Math.sin(u * Math.PI));
    return [x, y, z];
  }, 1100, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return vt > 0.85 ? 1.0 : 3.0;
  }, 0.90);
  w.endPart(rng);

  // --- PART 6: Seat, exposed green subframe, sharp tail section & Z taillight (5,600) ---
  w.beginPart(6);
  for (const s of [-1, 1]) {
    const sub1 = [[-0.14, 0.32, s * 0.21], [-0.94, 0.56, s * 0.16]];
    const sub2 = [[-0.42, 0.06, s * 0.20], [-0.98, 0.50, s * 0.15]];
    w.tube(sub1[0], sub1[1], 0.021, 340, rng, 1.0, 1.05);
    w.tube(sub2[0], sub2[1], 0.019, 320, rng, 1.0, 1.05);
    wf.segment(sub1[0], sub1[1], 6, 1.0);
    wf.segment(sub2[0], sub2[1], 6, 1.0);
    w.tube([-0.82, 0.36, s * 0.20], [-0.94, 0.14, s * 0.30], 0.014, 150, rng, 0.0, 0.88);
  }
  w.sculptSurface((u, v) => {
    const x = lerp(-0.24, -0.78, u);
    const z = (v - 0.5) * lerp(0.26, 0.31, Math.sin(u * Math.PI));
    const y = 0.45 + Math.pow(u, 1.8) * 0.08 - Math.pow(Math.abs(v - 0.5) * 2, 2) * 0.04;
    return [x, y, z];
  }, 1280, rng, 3.0, 0.90);
  w.sculptSurface((u, v) => {
    const x = lerp(-0.74, -1.52, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const topY = lerp(0.60, 0.86, u);
    const botY = lerp(0.42, 0.78, u);
    const halfW = lerp(0.24, 0.055, Math.pow(u, 0.85));
    return [x, lerp(topY, botY, vt), side * halfW * Math.sin(vt * Math.PI * 0.85)];
  }, 2000, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return (vt > 0.78 && u < 0.75) ? 1.0 : 0.0;
  }, 0.94);
  const zTail = [
    [-1.49, 0.83, -0.07],
    [-1.51, 0.83, 0.07],
    [-1.47, 0.76, -0.07],
    [-1.49, 0.76, 0.07],
  ];
  w.polyline(zTail, 0.012, 360, rng, 2.0, 1.06);
  wf.polyline(zTail, 6, 2.0);
  w.tube([-1.28, 0.60, 0], [-1.56, 0.30, 0], 0.022, 340, rng, 0.0, 0.88);
  w.boxShell(-1.58, 0.28, 0, 0.02, 0.16, 0.20, 260, rng, 0.0, 0.86);
  w.endPart(rng);

  // --- PART 7: Rear swingarm, green monoshock, chain & rear wheel (9,200) ---
  w.beginPart(7);
  w.wheel({
    cx: -1.32, cy: -0.34, outerR: 0.56, rimR: 0.37, halfW: 0.20,
    spokes: 10, crossWire: false, knobby: false, dualDisc: false, rimRole: 1.0, sprocket: true,
  }, 6600, rng);
  wf.circle(-1.32, -0.34, 0.17, 0.56, 48, 7, 0.0);
  wf.circle(-1.32, -0.34, -0.17, 0.56, 48, 7, 0.0);
  wf.circle(-1.32, -0.34, 0.168, 0.37, 40, 7, 1.0);
  wf.circle(-1.32, -0.34, -0.168, 0.37, 40, 7, 1.0);
  for (let p = 0; p < 5; p++) {
    const b = (p / 5) * Math.PI * 2;
    for (const k of [-1, 1]) {
      wf.segment(
        [-1.32 + Math.cos(b + k * 0.09) * 0.09, -0.34 + Math.sin(b + k * 0.09) * 0.09, 0],
        [-1.32 + Math.cos(b + k * 0.26) * 0.36, -0.34 + Math.sin(b + k * 0.26) * 0.36, 0],
        7, 0.0
      );
    }
  }
  for (const s of [-1, 1]) {
    w.tube([-0.46, -0.26, s * 0.17], [-1.32, -0.34, s * 0.23], 0.056, 660, rng, 0.0, 0.98, 0.040);
    w.tube([-0.68, -0.18, s * 0.19], [-1.18, -0.30, s * 0.22], 0.024, 180, rng, 0.0, 0.90);
    wf.segment([-0.46, -0.26, s * 0.17], [-1.32, -0.34, s * 0.23], 7, 0.0);
    wf.segment([-0.68, -0.18, s * 0.19], [-1.18, -0.30, s * 0.22], 7, 0.0);
    // Footpeg rearsets
    w.tube([-0.54, -0.28, s * 0.28], [-0.54, -0.28, s * 0.42], 0.015, 110, rng, 0.0, 0.90);
  }
  w.tube([-0.36, -0.22, -0.23], [-1.32, -0.19, -0.23], 0.018, 220, rng, 0.0, 0.86);
  w.tube([-0.36, -0.34, -0.23], [-1.32, -0.49, -0.23], 0.018, 220, rng, 0.0, 0.86);
  const shockPts = [];
  for (let i = 0; i <= 38; i++) {
    const t = i / 38;
    const ang = t * Math.PI * 12;
    shockPts.push([
      lerp(-0.50, -0.78, t) + Math.cos(ang) * 0.048,
      lerp(0.14, -0.28, t) + Math.sin(ang) * 0.014,
      Math.sin(ang) * 0.048,
    ]);
  }
  w.polyline(shockPts, 0.014, 340, rng, 1.0, 1.06);
  wf.segment([-0.50, 0.14, 0], [-0.78, -0.28, 0], 7, 1.0);
  w.endPart(rng);

  return { writer: w, wf };
}

/* ============================================================================
   TRIUMPH TIGER 900 — Tall Rally Adventure (8 sub-assemblies, 66,000 pts)
   ============================================================================ */
function buildTiger900(rng) {
  const w = new StructuredPointWriter(PART_BUDGETS);
  const wf = new WireframeBuilder();

  // --- PART 0: Tall 21" ADV front wheel, knobby tire, crossed wire spokes & dual discs (9,200) ---
  w.beginPart(0);
  w.wheel({
    cx: 1.42, cy: -0.26, outerR: 0.64, rimR: 0.44, halfW: 0.115,
    crossWire: true, knobby: true, dualDisc: true, rimRole: 1.0,
  }, 9200, rng);
  w.endPart(rng);

  wf.circle(1.42, -0.26, 0.095, 0.64, 48, 0, 0.0);
  wf.circle(1.42, -0.26, -0.095, 0.64, 48, 0, 0.0);
  wf.circle(1.42, -0.26, 0.094, 0.44, 40, 0, 1.0);
  wf.circle(1.42, -0.26, -0.094, 0.44, 40, 0, 1.0);
  wf.circle(1.42, -0.26, 0.094, 0.315, 32, 0, 0.0);
  wf.circle(1.42, -0.26, -0.094, 0.315, 32, 0, 0.0);
  for (let s = 0; s < 10; s++) {
    const a = (s / 10) * Math.PI * 2;
    wf.segment([1.42 + Math.cos(a) * 0.085, -0.26 + Math.sin(a) * 0.085, 0.04], [1.42 + Math.cos(a + 0.42) * 0.43, -0.26 + Math.sin(a + 0.42) * 0.43, 0], 0, 0.0);
  }

  // --- PART 1: Long-travel upright ADV forks, fork guards & lower fender (5,200) ---
  w.beginPart(1);
  for (const s of [-1, 1]) {
    const zf = s * 0.155;
    w.tube([0.84, 0.72, zf], [1.19, 0.12, zf], 0.046, 780, rng, 0.0, 0.98);
    w.tube([1.19, 0.12, zf], [1.42, -0.26, zf], 0.036, 560, rng, 0.0, 0.95);
    w.boxShell(1.36, -0.05, zf * 1.12, 0.09, 0.28, 0.06, 220, rng, 0.0, 0.88);
    wf.segment([0.84, 0.72, zf], [1.42, -0.26, zf], 1, 0.0);
  }
  w.boxShell(0.84, 0.72, 0, 0.18, 0.05, 0.36, 260, rng, 0.0, 0.92);
  w.boxShell(0.98, 0.44, 0, 0.16, 0.05, 0.36, 260, rng, 0.0, 0.92);
  w.sculptSurface((u, v) => {
    const ang = lerp(Math.PI * 0.26, Math.PI * 0.80, u);
    return [1.42 + Math.cos(ang) * 0.675, -0.26 + Math.sin(ang) * 0.675, (v - 0.5) * 0.20];
  }, 1560, rng, 0.0, 0.90);
  wf.segment([0.84, 0.72, -0.18], [0.84, 0.72, 0.18], 1, 0.0);
  wf.segment([0.98, 0.44, -0.18], [0.98, 0.44, 0.18], 1, 0.0);
  w.endPart(rng);

  // --- PART 2: Iconic Tiger beak, tall windscreen, DRLs, handguards & tall mirrors (7,800) ---
  w.beginPart(2);
  // Sharp projecting rally beak
  w.sculptSurface((u, v) => {
    const x = lerp(0.96, 1.78, u);
    const z = (v - 0.5) * lerp(0.44, 0.085, Math.pow(u, 0.92));
    const arch = Math.sin(u * Math.PI * 0.62) * 0.07 - Math.pow(u, 1.4) * 0.16;
    const crown = (1 - Math.pow((v - 0.5) * 2, 2)) * 0.075 * (1 - u * 0.4);
    return [x, 0.56 + arch + crown, z];
  }, 1900, rng, (u, v) => (Math.abs(v - 0.5) > 0.39 || u > 0.84) ? 1.0 : 0.0, 0.98);
  wf.polyline([[0.96, 0.56, 0.22], [1.78, 0.47, 0.04], [1.78, 0.47, -0.04], [0.96, 0.56, -0.22]], 2, 1.0, true);

  // Tall upright adventure windscreen
  w.sculptSurface((u, v) => {
    const y = lerp(0.82, 1.54, u);
    const x = lerp(1.06, 0.80, u) + (1 - Math.pow((v - 0.5) * 2, 2)) * 0.09;
    const z = (v - 0.5) * lerp(0.54, 0.38, Math.pow(u, 1.2));
    return [x, y, z];
  }, 1900, rng, (u, v) => (u > 0.90 || u < 0.06 || Math.abs(v - 0.5) > 0.44) ? 2.0 : 1.0, 0.94);

  for (const s of [-1, 1]) {
    const drl = [
      [1.18, 0.72, s * 0.03],
      [1.16, 0.77, s * 0.14],
      [1.08, 0.79, s * 0.25],
    ];
    w.polyline(drl, 0.013, 360, rng, 2.0, 1.08);
    wf.polyline(drl, 2, 2.0);
    for (let i = 0; i < 240; i++) {
      const a = (i / 240) * Math.PI * 2;
      const r = Math.sqrt((i % 12) / 11) * 0.058;
      w.push(1.18 - r * 0.15, 0.67 + Math.sin(a) * r, s * 0.11 + Math.cos(a) * r, 2.0, 1.0, 0.95, 0.1, s * 0.2);
    }
  }
  w.tube([0.82, 0.74, -0.09], [0.76, 0.92, -0.09], 0.022, 120, rng, 0.0, 0.92);
  w.tube([0.82, 0.74, 0.09], [0.76, 0.92, 0.09], 0.022, 120, rng, 0.0, 0.92);
  const tBar = [
    [0.62, 0.99, -0.70],
    [0.72, 0.97, -0.38],
    [0.76, 0.92, 0.0],
    [0.72, 0.97, 0.38],
    [0.62, 0.99, 0.70],
  ];
  w.polyline(tBar, 0.024, 1080, rng, 0.0, 0.98);
  wf.polyline(tBar, 2, 0.0);
  for (const s of [-1, 1]) {
    w.sculptSurface((u, v) => {
      const z = s * lerp(0.45, 0.72, u);
      const y = 0.99 + (v - 0.5) * 0.13;
      const x = 0.71 - u * 0.08 + Math.sin(u * Math.PI) * 0.06;
      return [x, y, z];
    }, 360, rng, (u, v) => (v > 0.82 || v < 0.18) ? 1.0 : 0.0, 0.95);
    w.tube([0.72, 0.99, s * 0.48], [0.72, 1.28, s * 0.62], 0.012, 210, rng, 0.0, 0.88);
    wf.segment([0.72, 0.99, s * 0.48], [0.72, 1.28, s * 0.62], 2, 0.0);
    w.boxShell(0.72, 1.32, s * 0.68, 0.04, 0.13, 0.21, 340, rng, 0.0, 0.92);
  }
  w.boxShell(0.92, 0.96, 0, 0.035, 0.15, 0.26, 400, rng, 2.0, 0.94);
  w.endPart(rng);

  // --- PART 3: SIGNATURE Metallic Amber/Titanium Crash Bars, Frame Rails & Fog Lamps (8,800) ---
  w.beginPart(3);
  for (const s of [-1, 1]) {
    const lowBar = [
      [0.44, 0.24, s * 0.24],
      [0.54, 0.04, s * 0.43],
      [0.24, -0.38, s * 0.44],
      [-0.24, -0.36, s * 0.40],
      [-0.36, -0.06, s * 0.28],
    ];
    const upBar = [
      [0.54, 0.04, s * 0.43],
      [0.74, 0.38, s * 0.43],
      [0.64, 0.54, s * 0.38],
      [0.14, 0.48, s * 0.34],
      [-0.08, 0.16, s * 0.32],
    ];
    w.polyline(lowBar, 0.026, 1380, rng, 1.0, 1.08);
    w.polyline(upBar, 0.024, 1280, rng, 1.0, 1.06);
    wf.polyline(lowBar, 3, 1.0);
    wf.polyline(upBar, 3, 1.0);
    w.tube([0.62, 0.24, s * 0.42], [0.22, -0.06, s * 0.39], 0.020, 360, rng, 1.0, 1.02);
    wf.segment([0.62, 0.24, s * 0.42], [0.22, -0.06, s * 0.39], 3, 1.0);
    w.tube([0.78, 0.62, s * 0.17], [-0.48, -0.18, s * 0.21], 0.024, 480, rng, 1.0, 1.02);
    wf.segment([0.78, 0.62, s * 0.17], [-0.48, -0.18, s * 0.21], 3, 1.0);
    // Fog lamps
    for (let i = 0; i < 200; i++) {
      const a = (i / 200) * Math.PI * 2;
      const r = Math.sqrt((i % 10) / 9) * 0.055;
      w.push(0.75, 0.34 + Math.sin(a) * r, s * 0.46 + Math.cos(a) * r, r > 0.036 ? 1.0 : 2.0, 1.02, 0.9, 0.1, s * 0.3);
    }
  }
  w.tube([0.74, 0.38, -0.43], [0.84, 0.38, 0.0], 0.022, 240, rng, 1.0, 1.04);
  w.tube([0.84, 0.38, 0.0], [0.74, 0.38, 0.43], 0.022, 240, rng, 1.0, 1.04);
  wf.polyline([[0.74, 0.38, -0.43], [0.84, 0.38, 0.0], [0.74, 0.38, 0.43]], 3, 1.0);
  // Extra diagonal truss braces matching Z900 trellis silhouette energy
  for (const s of [-1, 1]) {
    w.tube([0.44, 0.24, s * 0.24], [0.14, 0.48, s * 0.34], 0.018, 280, rng, 1.0, 1.02);
    wf.segment([0.44, 0.24, s * 0.24], [0.14, 0.48, s * 0.34], 3, 1.0);
  }
  w.endPart(rng);

  // --- PART 4: Tall 20L Adventure fuel tank & rally radiator shrouds (9,200) ---
  w.beginPart(4);
  w.sculptSurface((u, v) => {
    const x = lerp(-0.24, 0.72, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    const spineY = 0.58 + Math.sin(Math.pow(u, 0.85) * Math.PI) * 0.36;
    const halfWidth = 0.10 + Math.sin(Math.pow(u, 0.68) * Math.PI) * 0.31;
    return [x, spineY - Math.pow(vt, 1.6) * 0.40, side * Math.sin(vt * Math.PI * 0.5) * halfWidth];
  }, 5400, rng, (u, v) => {
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    if (Math.abs(u - 0.55) < 0.05 && vt > 0.2 && vt < 0.8) return 2.0;
    if (Math.abs(vt - 0.58) < 0.04 && u > 0.2) return 1.0;
    return 0.0;
  }, 0.94);
  const tSpine = [];
  for (let i = 0; i <= 18; i++) {
    const u = i / 18;
    tSpine.push([lerp(-0.24, 0.72, u), 0.58 + Math.sin(Math.pow(u, 0.85) * Math.PI) * 0.36, 0]);
  }
  wf.polyline(tSpine, 4, 0.0);
  for (const s of [-1, 1]) {
    w.sculptSurface((u, v) => {
      const x = lerp(0.46, 1.06, u);
      const yTop = lerp(0.84, 0.68, u);
      const yBot = lerp(0.16, 0.44, Math.pow(u, 0.8));
      return [x, lerp(yBot, yTop, v), s * lerp(0.36, 0.26, u)];
    }, 1900, rng, (u, v) => (v > 0.90 || u > 0.90) ? 1.0 : 0.0, 0.96);
    wf.polyline([[0.46, 0.84, s * 0.36], [1.06, 0.68, s * 0.26], [1.06, 0.44, s * 0.26], [0.46, 0.16, s * 0.36]], 4, 1.0, true);
  }
  w.endPart(rng);

  // --- PART 5: 888cc Inline-3 Engine, skid plate, radiator & high rally exhaust (11,000) ---
  w.beginPart(5);
  w.boxShell(0.10, -0.24, 0, 0.76, 0.42, 0.46, 2500, rng, 3.0, 0.90);
  for (let c = 0; c < 3; c++) {
    const cz = -0.14 + c * 0.14;
    w.tube([0.20, -0.10, cz], [0.34, 0.28, cz], 0.085, 560, rng, 0.0, 0.90);
    for (let f = 0; f < 5; f++) {
      const ft = f / 4;
      const fx = lerp(0.22, 0.32, ft);
      const fy = lerp(-0.04, 0.22, ft);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        w.push(fx + Math.cos(a) * 0.098, fy, cz + Math.sin(a) * 0.068, 0.0, 0.88, Math.cos(a), 0.2, Math.sin(a));
      }
    }
  }
  w.boxShell(0.35, 0.29, 0, 0.25, 0.10, 0.48, 600, rng, 0.0, 0.94);
  wf.circle(-0.02, -0.28, 0.25, 0.135, 24, 5, 0.0);
  w.sculptSurface((u, v) => {
    const x = lerp(-0.34, 0.62, u);
    const z = (v - 0.5) * 0.46;
    const curve = u > 0.68 ? Math.pow((u - 0.68) / 0.32, 1.5) * 0.30 : 0;
    const edgeUp = Math.pow(Math.abs(v - 0.5) * 2, 2.2) * 0.12;
    return [x, -0.58 + curve + edgeUp, z];
  }, 1500, rng, (u, v) => (Math.abs(v - 0.5) > 0.43 || u > 0.92) ? 1.0 : 0.0, 0.92);
  w.boxShell(0.68, 0.08, 0, 0.075, 0.40, 0.48, 920, rng, 0.0, 0.86);
  for (let c = 0; c < 3; c++) {
    const cz = -0.14 + c * 0.14;
    const pts = [
      [0.42, 0.12, cz],
      [0.54, -0.06, cz],
      [0.52, -0.34, cz * 0.85],
      [0.30, -0.49, cz * 0.5],
      [-0.18, -0.50, 0.08 + cz * 0.2],
    ];
    w.polyline(pts, 0.029, 480, rng, 0.0, 0.94);
    wf.polyline(pts, 5, 0.0);
  }
  const tMid = [[-0.22, -0.49, 0.16], [-0.64, -0.26, 0.25], [-0.90, 0.06, 0.30]];
  w.polyline(tMid, 0.042, 580, rng, 0.0, 0.96);
  wf.polyline(tMid, 5, 0.0);
  w.tube([-0.88, 0.06, 0.30], [-1.42, 0.40, 0.33], 0.072, 1680, rng, 0.0, 1.0, 0.080);
  wf.segment([-0.88, 0.06, 0.30], [-1.42, 0.40, 0.33], 5, 0.0);
  for (let i = 0; i < 200; i++) {
    const u = (i / 200) * Math.PI * 2;
    const r = (i % 4 === 0 ? 0.076 : 0.056);
    w.push(-1.43, 0.40 + Math.sin(u) * r, 0.33 + Math.cos(u) * r, r > 0.065 ? 1.0 : 3.0, 0.96, -1, 0, 0);
  }
  w.endPart(rng);

  // --- PART 6: Plush seat, pannier rack frame, high tail & taillight (5,600) ---
  w.beginPart(6);
  for (const s of [-1, 1]) {
    const rack = [
      [-0.58, 0.36, s * 0.24],
      [-1.02, 0.58, s * 0.28],
      [-1.54, 0.68, s * 0.26],
      [-1.54, 0.30, s * 0.32],
      [-1.02, 0.22, s * 0.32],
      [-1.02, 0.58, s * 0.28],
    ];
    w.polyline(rack, 0.020, 620, rng, 1.0, 1.04);
    wf.polyline(rack, 6, 1.0);
  }
  w.boxShell(-1.58, 0.72, 0, 0.36, 0.035, 0.40, 320, rng, 1.0, 1.02);
  w.sculptSurface((u, v) => {
    const x = lerp(-0.22, -0.84, u);
    const z = (v - 0.5) * lerp(0.28, 0.36, Math.sin(u * Math.PI * 0.9));
    const y = 0.57 + Math.pow(u, 2.1) * 0.06 - Math.pow(Math.abs(v - 0.5) * 2, 2.2) * 0.04;
    return [x, y, z];
  }, 1480, rng, 3.0, 0.90);
  w.sculptSurface((u, v) => {
    const x = lerp(-0.82, -1.48, u);
    const side = v < 0.5 ? -1 : 1;
    const vt = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return [x, lerp(lerp(0.70, 0.74, u), lerp(0.50, 0.60, u), vt), side * lerp(0.26, 0.18, u) * Math.sin(vt * Math.PI * 0.85)];
  }, 1720, rng, (u, v) => (v > 0.4 && v < 0.6) ? 0.0 : 3.0, 0.94);
  w.boxShell(-1.52, 0.67, 0, 0.04, 0.09, 0.24, 340, rng, 2.0, 1.04);
  w.polyline([[-1.44, 0.58, 0], [-1.66, 0.36, 0], [-1.74, 0.16, 0]], 0.030, 340, rng, 0.0, 0.88);
  w.boxShell(-1.74, 0.16, 0, 0.02, 0.17, 0.21, 160, rng, 0.0, 0.86);
  w.endPart(rng);

  // --- PART 7: Rear swingarm, gold long-travel shock, chain & rear wheel (9,200) ---
  w.beginPart(7);
  w.wheel({
    cx: -1.42, cy: -0.32, outerR: 0.58, rimR: 0.38, halfW: 0.165,
    crossWire: true, knobby: true, dualDisc: false, rimRole: 1.0, sprocket: true,
  }, 6600, rng);
  wf.circle(-1.42, -0.32, 0.145, 0.58, 48, 7, 0.0);
  wf.circle(-1.42, -0.32, -0.145, 0.58, 48, 7, 0.0);
  wf.circle(-1.42, -0.32, 0.144, 0.38, 40, 7, 1.0);
  wf.circle(-1.42, -0.32, -0.144, 0.38, 40, 7, 1.0);
  for (let s = 0; s < 10; s++) {
    const a = (s / 10) * Math.PI * 2;
    wf.segment([-1.42 + Math.cos(a) * 0.085, -0.32 + Math.sin(a) * 0.085, 0.04], [-1.42 + Math.cos(a + 0.42) * 0.37, -0.32 + Math.sin(a + 0.42) * 0.37, 0], 7, 0.0);
  }
  for (const s of [-1, 1]) {
    w.tube([-0.48, -0.20, s * 0.17], [-1.42, -0.32, s * 0.21], 0.052, 660, rng, 0.0, 0.98, 0.040);
    w.tube([-0.74, -0.11, s * 0.18], [-1.24, -0.25, s * 0.20], 0.022, 180, rng, 0.0, 0.90);
    wf.segment([-0.48, -0.20, s * 0.17], [-1.42, -0.32, s * 0.21], 7, 0.0);
    wf.segment([-0.74, -0.11, s * 0.18], [-1.24, -0.25, s * 0.20], 7, 0.0);
    w.tube([-0.40, -0.24, s * 0.26], [-0.40, -0.24, s * 0.44], 0.018, 110, rng, 0.0, 0.90);
  }
  w.tube([-0.38, -0.18, -0.20], [-1.42, -0.16, -0.20], 0.017, 220, rng, 0.0, 0.86);
  w.tube([-0.38, -0.30, -0.20], [-1.42, -0.47, -0.20], 0.017, 220, rng, 0.0, 0.86);
  const shockPts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const ang = t * Math.PI * 13;
    shockPts.push([
      lerp(-0.56, -0.82, t) + Math.cos(ang) * 0.050,
      lerp(0.28, -0.24, t) + Math.sin(ang) * 0.014,
      Math.sin(ang) * 0.050,
    ]);
  }
  w.polyline(shockPts, 0.015, 340, rng, 1.0, 1.06);
  wf.segment([-0.56, 0.28, 0], [-0.82, -0.24, 0], 7, 1.0);
  w.endPart(rng);

  return { writer: w, wf };
}

/**
 * Dedicated flowing micro-parts layer:
 *   Hex nuts, bolts, washers, mirrors, license/number plate, brake & clutch levers,
 *   footpegs, radiator guard lattice, individual chain links, and small fairing plates.
 *
 * Each vertex carries its own local offset from its part centroid so the vertex shader
 * can tumble the real 3D mechanical part along a curved arc path from viewport edges
 * straight onto its exact mounting point between scroll 0.66-0.90 (and lightly earlier).
 */
function buildMicroParts() {
  const rng = createRng(7770900);
  const items = []; // { ptsZ, ptsT, centerZ, centerT, roleZ, roleT, scatter, arc, axis, win, size }

  const makeHexBolt = (radius = 0.032, length = 0.048) => {
    const pts = [];
    // Hexagonal head ring (front + back)
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2;
      const a1 = ((i + 1) / 6) * Math.PI * 2;
      for (let k = 0; k < 5; k++) {
        const t = k / 5;
        const x = lerp(Math.cos(a0), Math.cos(a1), t) * radius;
        const y = lerp(Math.sin(a0), Math.sin(a1), t) * radius;
        pts.push([x, y, length * 0.4]);
        pts.push([x, y, length * 0.1]);
      }
    }
    // Threaded shank rings
    for (let r = 0; r < 3; r++) {
      const z = lerp(-length * 0.55, 0, r / 2);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        pts.push([Math.cos(a) * radius * 0.56, Math.sin(a) * radius * 0.56, z]);
      }
    }
    return pts;
  };

  const makeWasher = (rOut = 0.040, rIn = 0.022) => {
    const pts = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      pts.push([Math.cos(a) * rOut, Math.sin(a) * rOut, 0]);
      pts.push([Math.cos(a) * rIn, Math.sin(a) * rIn, 0]);
    }
    return pts;
  };

  const makeChainLink = (len = 0.072, w = 0.024) => {
    const pts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const sx = Math.cos(a) * (len * 0.55);
      const sy = Math.sin(a) * (w * 0.55) * (0.72 + 0.28 * Math.abs(Math.cos(a)));
      pts.push([sx, sy, -0.012]);
      pts.push([sx, sy, 0.012]);
    }
    return pts;
  };

  const makePlate = (sx, sy, sz = 0.016, grid = 9) => {
    const pts = [];
    // Crisp border perimeter
    for (let i = 0; i <= grid; i++) {
      const t = i / grid - 0.5;
      pts.push([t * sx, -sy * 0.5, 0]);
      pts.push([t * sx, sy * 0.5, 0]);
      pts.push([-sx * 0.5, t * sy, 0]);
      pts.push([sx * 0.5, t * sy, 0]);
    }
    // Interior subtle mesh
    for (let ix = 1; ix < grid; ix += 2) {
      for (let iy = 1; iy < grid; iy += 2) {
        pts.push([(ix / grid - 0.5) * sx, (iy / grid - 0.5) * sy, (iy % 2 === 0 ? sz : -sz) * 0.35]);
      }
    }
    return pts;
  };

  const makeRadiatorGuard = () => {
    const pts = [];
    const cols = 12, rows = 8;
    const h = 0.34, w = 0.50;
    for (let r = 0; r <= rows; r++) {
      const y = (r / rows - 0.5) * h;
      for (let c = 0; c <= cols; c++) {
        const z = (c / cols - 0.5) * w;
        if (r === 0 || r === rows || c === 0 || c === cols || (r + c) % 2 === 0) {
          pts.push([0, y, z]);
        }
      }
    }
    return pts;
  };

  const makeLever = (side = 1) => {
    const pts = [];
    for (let i = 0; i < 22; i++) {
      const t = i / 21;
      const x = t * 0.14;
      const y = Math.sin(t * Math.PI) * 0.015;
      const z = side * (t * 0.16 + Math.pow(t, 2) * 0.04);
      pts.push([x, y, z]);
      pts.push([x, y + 0.012, z]);
    }
    return pts;
  };

  const makePeg = (side = 1) => {
    const pts = [];
    for (let r = 0; r < 6; r++) {
      const z = side * (r / 5) * 0.14;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        pts.push([Math.cos(a) * 0.022, Math.sin(a) * 0.022, z]);
      }
    }
    return pts;
  };

  const makeMirror = (side = 1) => {
    const pts = [];
    // Stalk
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      pts.push([t * 0.04, t * 0.22, side * t * 0.14]);
    }
    // Head perimeter + mirror face grid
    const head = makePlate(0.036, 0.11, 0.015, 7);
    for (const p of head) {
      pts.push([0.04 + p[0], 0.23 + p[1], side * 0.18 + p[2]]);
    }
    return pts;
  };

  const randomScatter = (idx, total, preferSide = 0) => {
    const ang = (idx / Math.max(1, total)) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const rad = 2.6 + rng() * 2.2;
    const sx = preferSide !== 0 ? preferSide * (2.4 + rng() * 2.0) : Math.cos(ang) * rad * 1.15;
    const sy = Math.sin(ang) * (1.8 + rng() * 1.1);
    const sz = (rng() - 0.5) * 3.8;
    return [sx, sy, sz];
  };

  const randomAxis = () => norm3(rng() - 0.5, rng() - 0.5, rng() - 0.5);

  const pushItem = (ptsZ, centerZ, centerT, roleZ, roleT, win, size = 1.0, ptsT = ptsZ, preferSide = 0) => {
    const idx = items.length;
    items.push({
      ptsZ,
      ptsT,
      centerZ,
      centerT,
      roleZ,
      roleT,
      scatter: randomScatter(idx, 64, preferSide),
      arc: 0.45 + rng() * 1.15,
      axis: randomAxis(),
      win,
      size,
      seed: rng(),
    });
  };

  // 1. 20 Hex Bolts & Nuts mounting at trellis nodes, calipers, axles, engine covers
  const boltAnchors = [
    [[ 0.78,  0.50,  0.19], [ 0.74,  0.38,  0.43], 1.0, 1.0],
    [[ 0.78,  0.50, -0.19], [ 0.74,  0.38, -0.43], 1.0, 1.0],
    [[ 0.36,  0.48,  0.27], [ 0.54,  0.04,  0.43], 1.0, 1.0],
    [[ 0.36,  0.48, -0.27], [ 0.54,  0.04, -0.43], 1.0, 1.0],
    [[-0.14,  0.32,  0.26], [ 0.14,  0.48,  0.35], 1.0, 1.0],
    [[-0.14,  0.32, -0.26], [ 0.14,  0.48, -0.35], 1.0, 1.0],
    [[-0.46, -0.24,  0.24], [-0.48, -0.20,  0.24], 1.0, 1.0],
    [[-0.46, -0.24, -0.24], [-0.48, -0.20, -0.24], 1.0, 1.0],
    [[ 0.40,  0.04,  0.27], [ 0.24, -0.38,  0.44], 1.0, 1.0],
    [[ 0.40,  0.04, -0.27], [ 0.24, -0.38, -0.44], 1.0, 1.0],
    [[ 1.32, -0.36,  0.18], [ 1.42, -0.26,  0.17], 0.0, 0.0],
    [[ 1.32, -0.36, -0.18], [ 1.42, -0.26, -0.17], 0.0, 0.0],
    [[-1.32, -0.34,  0.24], [-1.42, -0.32,  0.22], 0.0, 0.0],
    [[-1.32, -0.34, -0.24], [-1.42, -0.32, -0.22], 0.0, 0.0],
    [[ 1.16, -0.34,  0.16], [ 1.24, -0.24,  0.15], 0.0, 0.0],
    [[ 1.16, -0.34, -0.16], [ 1.24, -0.24, -0.15], 0.0, 0.0],
    [[-0.04, -0.36,  0.32], [-0.02, -0.28,  0.27], 0.0, 0.0],
    [[ 0.06, -0.34, -0.31], [ 0.06, -0.26, -0.26], 0.0, 0.0],
    [[ 0.84,  0.54,  0.20], [ 0.84,  0.72,  0.19], 2.0, 2.0],
    [[ 0.84,  0.54, -0.20], [ 0.84,  0.72, -0.19], 2.0, 2.0],
  ];
  const hexGeo = makeHexBolt(0.036, 0.052);
  for (let i = 0; i < boltAnchors.length; i++) {
    const [cz, ct, rz, rt] = boltAnchors[i];
    const start = 0.66 + (i / boltAnchors.length) * 0.14;
    pushItem(hexGeo, cz, ct, rz, rt, [start, Math.min(0.90, start + 0.13)], 1.18);
  }

  // 2. 10 Annular Washers
  const washerGeo = makeWasher(0.044, 0.022);
  for (let i = 0; i < 10; i++) {
    const [cz, ct] = boltAnchors[i % boltAnchors.length];
    const start = 0.69 + (i / 10) * 0.12;
    pushItem(washerGeo, [cz[0], cz[1], cz[2] * 1.05], [ct[0], ct[1], ct[2] * 1.05], 2.0, 2.0, [start, Math.min(0.90, start + 0.11)], 1.05);
  }

  // 3. 14 Individual Chain Links streaming along the left-side drive chain
  const linkGeo = makeChainLink(0.078, 0.028);
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const upper = i % 2 === 0;
    const cz = [lerp(-0.38, -1.30, t), upper ? lerp(-0.22, -0.19, t) : lerp(-0.34, -0.49, t), -0.245];
    const ct = [lerp(-0.40, -1.40, t), upper ? lerp(-0.18, -0.16, t) : lerp(-0.30, -0.47, t), -0.215];
    const start = 0.68 + t * 0.11;
    pushItem(linkGeo, cz, ct, 0.0, 1.0, [start, Math.min(0.90, start + 0.12)], 1.02, linkGeo, -1);
  }

  // 4. Radiator Guard Lattice
  const guardGeo = makeRadiatorGuard();
  pushItem(guardGeo, [0.72, -0.05, 0], [0.72, 0.08, 0], 1.0, 1.0, [0.73, 0.87], 1.04, guardGeo, 1);

  // 5. Rear License / Number Plate (crisp framed plate facing rearward)
  const plateClean = [];
  for (let i = 0; i <= 8; i++) {
    const ty = (i / 8 - 0.5) * 0.17;
    for (let j = 0; j <= 8; j++) {
      const tz = (j / 8 - 0.5) * 0.22;
      if (i === 0 || i === 8 || j === 0 || j === 8 || (i % 2 === 0 && j % 2 === 0)) {
        plateClean.push([ty * 0.25, ty * 0.97, tz]);
      }
    }
  }
  pushItem(plateClean, [-1.62, 0.26, 0], [-1.76, 0.16, 0], 2.0, 2.0, [0.76, 0.90], 1.12, plateClean, -1);

  // 6. Left & Right Brake / Clutch Levers
  pushItem(makeLever(1), [0.76, 0.71, 0.48], [0.76, 0.97, 0.52], 0.0, 0.0, [0.74, 0.88], 1.08, makeLever(1), 1);
  pushItem(makeLever(-1), [0.76, 0.71, -0.48], [0.76, 0.97, -0.52], 0.0, 0.0, [0.74, 0.88], 1.08, makeLever(-1), 1);

  // 7. Footpegs (rider + pillion)
  pushItem(makePeg(1), [-0.54, -0.28, 0.30], [-0.40, -0.24, 0.30], 0.0, 0.0, [0.72, 0.86], 1.08);
  pushItem(makePeg(-1), [-0.54, -0.28, -0.30], [-0.40, -0.24, -0.30], 0.0, 0.0, [0.72, 0.86], 1.08);
  pushItem(makePeg(1), [-0.88, 0.24, 0.24], [-0.95, 0.18, 0.26], 0.0, 0.0, [0.75, 0.89], 1.05);
  pushItem(makePeg(-1), [-0.88, 0.24, -0.24], [-0.95, 0.18, -0.26], 0.0, 0.0, [0.75, 0.89], 1.05);

  // 8. Left & Right Mirrors (dramatic flying mirrors settling onto bars)
  pushItem(makeMirror(1), [0.71, 0.73, 0.45], [0.72, 1.02, 0.50], 0.0, 1.0, [0.76, 0.90], 1.06, makeMirror(1), 1);
  pushItem(makeMirror(-1), [0.71, 0.73, -0.45], [0.72, 1.02, -0.50], 0.0, 1.0, [0.76, 0.90], 1.06, makeMirror(-1), 1);

  // 9. Small Fairing / Cowling Trim Plates (exhaust heat shields, heel guards, winglets)
  const trimPlate = makePlate(0.22, 0.09, 0.014, 7);
  pushItem(trimPlate, [-0.66, -0.45, 0.24], [-0.56, -0.30, 0.24], 1.0, 1.0, [0.73, 0.87], 1.06);
  pushItem(trimPlate, [-0.60, -0.18, -0.26], [-0.54, -0.14, -0.24], 0.0, 0.0, [0.75, 0.89], 1.04);
  pushItem(trimPlate, [0.96, 0.28, 0.28], [1.46, 0.52, 0.16], 1.0, 1.0, [0.77, 0.90], 1.08, trimPlate, 1);
  pushItem(trimPlate, [0.96, 0.28, -0.28], [1.46, 0.52, -0.16], 1.0, 1.0, [0.77, 0.90], 1.08, trimPlate, 1);

  // Flatten into typed arrays
  let totalVerts = 0;
  for (const it of items) totalVerts += it.ptsZ.length;

  const localZ = new Float32Array(totalVerts * 3);
  const localT = new Float32Array(totalVerts * 3);
  const centerZ = new Float32Array(totalVerts * 3);
  const centerT = new Float32Array(totalVerts * 3);
  const scatter = new Float32Array(totalVerts * 3);
  const axis = new Float32Array(totalVerts * 3);
  const win = new Float32Array(totalVerts * 2);
  const roleZ = new Float32Array(totalVerts);
  const roleT = new Float32Array(totalVerts);
  const size = new Float32Array(totalVerts);
  const arc = new Float32Array(totalVerts);
  const seed = new Float32Array(totalVerts);

  let idx = 0;
  for (const it of items) {
    for (let k = 0; k < it.ptsZ.length; k++) {
      const i3 = idx * 3;
      const i2 = idx * 2;
      const pz = it.ptsZ[k];
      const pt = it.ptsT[k] || pz;
      localZ[i3] = pz[0]; localZ[i3 + 1] = pz[1]; localZ[i3 + 2] = pz[2];
      localT[i3] = pt[0]; localT[i3 + 1] = pt[1]; localT[i3 + 2] = pt[2];

      centerZ[i3] = it.centerZ[0]; centerZ[i3 + 1] = it.centerZ[1]; centerZ[i3 + 2] = it.centerZ[2];
      centerT[i3] = it.centerT[0]; centerT[i3 + 1] = it.centerT[1]; centerT[i3 + 2] = it.centerT[2];

      scatter[i3] = it.scatter[0]; scatter[i3 + 1] = it.scatter[1]; scatter[i3 + 2] = it.scatter[2];
      axis[i3] = it.axis[0]; axis[i3 + 1] = it.axis[1]; axis[i3 + 2] = it.axis[2];

      win[i2] = it.win[0]; win[i2 + 1] = it.win[1];
      roleZ[idx] = it.roleZ;
      roleT[idx] = it.roleT;
      size[idx] = it.size;
      arc[idx] = it.arc;
      seed[idx] = it.seed;
      idx++;
    }
  }

  return { count: totalVerts, localZ, localT, centerZ, centerT, scatter, axis, win, roleZ, roleT, size, arc, seed };
}

/**
 * Generates paired buffers for:
 *   1. Main 66,000-dot particle cloud (positions, normals, roles, sizes, partIds, seed, ringPos)
 *   2. Matched blueprint wireframe edge layer (morphed & exploded in exact lockstep!)
 *   3. Exploded callout guide lines (connecting each separated part's centroid to its home anchor)
 *   4. Flowing micro-parts layer (hex nuts, bolts, washers, chain links, plate, levers, mirrors, pegs, guards, trim plates)
 */
export function generateMotorcycleClouds() {
  const rngZ = createRng(9002026);
  const rngT = createRng(9002027);
  const rngMeta = createRng(6600042);

  const { writer: z900, wf: wfZ } = buildZ900(rngZ);
  const { writer: tiger, wf: wfT } = buildTiger900(rngT);
  const microParts = buildMicroParts();

  const aSeed = new Float32Array(TOTAL_DOTS);
  const aRingPos = new Float32Array(TOTAL_DOTS * 3);

  for (let i = 0; i < TOTAL_DOTS; i++) {
    aSeed[i] = rngMeta();
    const ang = ((i % 96) / 96) * Math.PI * 2 + (rngMeta() - 0.5) * 0.03;
    const rad = 0.66 + (rngMeta() - 0.5) * 0.05;
    const i3 = i * 3;
    aRingPos[i3] = Math.cos(ang) * rad;
    aRingPos[i3 + 1] = Math.sin(ang) * rad;
    aRingPos[i3 + 2] = (rngMeta() - 0.5) * 0.10;
  }

  // Pad shorter wireframe array so both have identical vertex counts for clean shader morphing
  const zVerts = wfZ.pos.length / 3;
  const tVerts = wfT.pos.length / 3;
  const wfVertCount = Math.max(zVerts, tVerts);

  const wfPosZ = new Float32Array(wfVertCount * 3);
  const wfPosT = new Float32Array(wfVertCount * 3);
  const wfRoleZ = new Float32Array(wfVertCount);
  const wfRoleT = new Float32Array(wfVertCount);
  const wfPart = new Float32Array(wfVertCount);

  for (let i = 0; i < wfVertCount; i++) {
    const iz = i < zVerts ? i : (zVerts - 1);
    const it = i < tVerts ? i : (tVerts - 1);
    wfPosZ[i * 3] = wfZ.pos[iz * 3];
    wfPosZ[i * 3 + 1] = wfZ.pos[iz * 3 + 1];
    wfPosZ[i * 3 + 2] = wfZ.pos[iz * 3 + 2];

    wfPosT[i * 3] = wfT.pos[it * 3];
    wfPosT[i * 3 + 1] = wfT.pos[it * 3 + 1];
    wfPosT[i * 3 + 2] = wfT.pos[it * 3 + 2];

    wfRoleZ[i] = wfZ.role[iz];
    wfRoleT[i] = wfT.role[it];
    wfPart[i] = i < zVerts ? wfZ.partId[iz] : wfT.partId[it];
  }

  // Technical callout guide lines connecting each sub-assembly's home anchor -> current exploded anchor
  const guidePos = new Float32Array(PART_COUNT * 2 * 3);
  const guideEndFlag = new Float32Array(PART_COUNT * 2);
  const guidePart = new Float32Array(PART_COUNT * 2);

  for (let p = 0; p < PART_COUNT; p++) {
    const a = PART_DEFS[p].anchor;
    const i0 = p * 2;
    const i1 = p * 2 + 1;
    guidePos[i0 * 3] = a[0]; guidePos[i0 * 3 + 1] = a[1]; guidePos[i0 * 3 + 2] = a[2];
    guidePos[i1 * 3] = a[0]; guidePos[i1 * 3 + 1] = a[1]; guidePos[i1 * 3 + 2] = a[2];
    guideEndFlag[i0] = 0.0;
    guideEndFlag[i1] = 1.0;
    guidePart[i0] = p;
    guidePart[i1] = p;
  }

  return {
    count: TOTAL_DOTS,
    z900Pos: z900.pos,
    z900Norm: z900.normal,
    z900Role: z900.role,
    z900Size: z900.size,
    tigerPos: tiger.pos,
    tigerNorm: tiger.normal,
    tigerRole: tiger.role,
    tigerSize: tiger.size,
    partId: z900.partId,
    seed: aSeed,
    ringPos: aRingPos,
    wireframe: {
      posZ: wfPosZ,
      posT: wfPosT,
      roleZ: wfRoleZ,
      roleT: wfRoleT,
      partId: wfPart,
    },
    guides: {
      pos: guidePos,
      endFlag: guideEndFlag,
      partId: guidePart,
    },
    microParts,
  };
}

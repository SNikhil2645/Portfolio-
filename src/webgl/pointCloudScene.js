import * as THREE from 'three';
import { PART_COUNT, PART_DEFS, generateMotorcycleClouds } from './geometryGenerator.js';

const DUST_COUNT = 750;

// Shared GLSL snippet so points, blueprint wireframe, and callout guides stay in lockstep
const EXPLODE_GLSL_HELPERS = /* glsl */ `
  uniform float uScrollAsm;
  uniform float uTime;
  uniform float uReducedMotion;
  uniform vec3 uPartOffsets[${PART_COUNT}];
  uniform vec2 uPartWindows[${PART_COUNT}];

  float easeOutCubic(float t) {
    float f = 1.0 - t;
    return 1.0 - f * f * f;
  }

  float easeInOutCubic(float t) {
    float f = -2.0 * t + 2.0;
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - f * f * f * 0.5;
  }

  float easeInOutQuart(float t) {
    return t < 0.5 ? 8.0 * t * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 4.0) * 0.5;
  }

  vec3 getPartOffset(float pid) {
    if (pid < 0.5) return uPartOffsets[0];
    if (pid < 1.5) return uPartOffsets[1];
    if (pid < 2.5) return uPartOffsets[2];
    if (pid < 3.5) return uPartOffsets[3];
    if (pid < 4.5) return uPartOffsets[4];
    if (pid < 5.5) return uPartOffsets[5];
    if (pid < 6.5) return uPartOffsets[6];
    return uPartOffsets[7];
  }

  vec2 getPartWindow(float pid) {
    if (pid < 0.5) return uPartWindows[0];
    if (pid < 1.5) return uPartWindows[1];
    if (pid < 2.5) return uPartWindows[2];
    if (pid < 3.5) return uPartWindows[3];
    if (pid < 4.5) return uPartWindows[4];
    if (pid < 5.5) return uPartWindows[5];
    if (pid < 6.5) return uPartWindows[6];
    return uPartWindows[7];
  }

  float getPartExplodeAmount(float pid) {
    vec2 win = getPartWindow(pid);
    float raw = clamp((uScrollAsm - win.x) / max(0.001, win.y - win.x), 0.0, 1.0);
    return 1.0 - easeInOutQuart(raw);
  }
`;

const BIKE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aRingPos;
  attribute vec3 aTargetTiger;
  attribute vec3 aNormalZ;
  attribute vec3 aNormalT;
  attribute float aRoleZ900;
  attribute float aRoleTiger;
  attribute float aSizeZ900;
  attribute float aSizeTiger;
  attribute float aPartId;
  attribute float aSeed;

  uniform float uIntro;
  uniform float uMorph;
  uniform float uPixelRatio;
  uniform float uScaleAdjust;
  uniform vec3 uLightPos;
  uniform float uLightActive;
  uniform float uLockPulse;
  uniform float uScrollVel;
  uniform float uSpringDisp;
  uniform float uScrollFade;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vWDark;
  varying float vPartId;
  varying float vExplode;
  varying float vLightHit;
  varying float vRim;
  varying float vLockWave;
  varying float vDepth;
  varying float vAlpha;
  varying float vSeed;

  ${EXPLODE_GLSL_HELPERS}

  void main() {
    // 1. Smooth intro transition from 96-dot loader ring into current scroll state
    float introDelay = aSeed * 0.24;
    float localIntro = clamp((uIntro - introDelay) / (1.0 - introDelay), 0.0, 1.0);
    float easedIntro = easeOutCubic(localIntro);

    // 2. Smooth matched morph Z900 <-> Tiger 900 at ANY scroll position
    float mDelay = aSeed * 0.10;
    float localMorph = clamp((uMorph - mDelay) / (1.0 - mDelay), 0.0, 1.0);
    if (uMorph < 0.001) localMorph = 0.0;
    if (uMorph > 0.999) localMorph = 1.0;
    float m = easeInOutCubic(localMorph);
    float swirlArc = sin(m * 3.14159265) * (1.0 - uReducedMotion);

    vec3 basePos = mix(position, aTargetTiger, m);
    vec3 baseNorm = normalize(mix(aNormalZ, aNormalT, m) + vec3(0.0001));

    // Tighter, more mechanical morph arc so exploded parts stay cleanly grouped
    basePos += vec3(
      sin(aSeed * 31.7 + uTime * 0.6) * 0.06,
      cos(aSeed * 23.3 + m * 3.14159) * 0.07,
      sin(aSeed * 17.9 + m * 3.8) * 0.10
    ) * swirlArc;

    // 3. Exploded-view sub-assembly offset -> staggered scroll assembly
    float explodeAmt = getPartExplodeAmount(aPartId);
    vec3 expOffset = getPartOffset(aPartId) * explodeAmt;

    // Gentle ambient micro-drift while exploded (never chaotic)
    float activeMotion = (1.0 - uReducedMotion);
    vec3 expDrift = vec3(
      sin(uTime * 0.65 + aPartId * 1.9) * 0.025,
      cos(uTime * 0.55 + aPartId * 2.3) * 0.032,
      sin(uTime * 0.48 + aPartId * 1.3) * 0.020
    ) * explodeAmt * activeMotion;

    // Subtle idle engine & exhaust mechanical pulse (partId == 5)
    float isEngine = step(4.5, aPartId) * (1.0 - step(5.5, aPartId));
    float engVib = sin(uTime * 34.0 + aSeed * 12.0) * 0.0022 * isEngine * (1.0 - explodeAmt) * activeMotion;

    // Subtle chassis breathing when assembled
    float breath = sin(uTime * 1.1 + aPartId * 0.8 + basePos.x * 0.4) * 0.004 * (1.0 - explodeAmt) * activeMotion;

    // 4. Dynamic scroll-velocity slipstream & damped spring micro-parallax
    float looseFactor = clamp(0.18 + explodeAmt * 0.82, 0.0, 1.0);
    float velMag = clamp(uScrollVel, -1.6, 1.6);
    vec3 slipstream = vec3(
      -velMag * (0.045 + aSeed * 0.08) * looseFactor,
      uSpringDisp * (0.035 + (aSeed - 0.5) * 0.05) * looseFactor,
      sin(aSeed * 43.1 + uTime * 3.0) * abs(velMag) * 0.028 * looseFactor
    ) * activeMotion;

    vec3 assembledTarget = basePos + expOffset + expDrift + slipstream;
    assembledTarget.y += breath + engVib;

    // Intro arc from loader ring
    vec3 finalPos = mix(aRingPos, assembledTarget, easedIntro);
    finalPos.z += sin(easedIntro * 3.14159265) * (0.35 + aSeed * 0.35) * (1.0 - uReducedMotion);

    vec4 mvPos = modelViewMatrix * vec4(finalPos, 1.0);
    vec4 worldPos = modelMatrix * vec4(finalPos, 1.0);
    vec3 worldNormal = normalize(mat3(modelMatrix) * baseNorm);
    vec3 viewDir = normalize(cameraPosition - worldPos.xyz);

    // 5. Dynamic spotlight illumination & realistic rim lighting
    vec3 toLight = uLightPos - worldPos.xyz;
    float lightDist = length(toLight);
    vec3 lightDir = toLight / max(lightDist, 0.001);
    float falloff = 1.0 - smoothstep(0.15, 1.85, lightDist);
    float ndl = max(dot(worldNormal, lightDir), 0.0);
    float fresnel = pow(1.0 - max(dot(worldNormal, viewDir), 0.0), 2.1);

    vLightHit = falloff * (0.35 + 0.65 * ndl) * uLightActive * easedIntro;
    vRim = falloff * fresnel * 0.95 * uLightActive * easedIntro;

    // 6. Lock-in pulse sweeping smoothly across trellis & frame at 75%-100% assembly
    float pulseCenter = mix(-1.4, 1.5, uLockPulse);
    float pulseMask = step(0.001, uLockPulse) * step(uLockPulse, 0.999);
    float pd = (basePos.x - pulseCenter) / 0.34;
    vLockWave = exp(-(pd * pd)) * pulseMask;

    // Exact per-bike role weights (zero cross-talk mid-morph)
    float isZAccent = step(0.5, aRoleZ900) * (1.0 - step(1.5, aRoleZ900));
    float isZLed    = step(1.5, aRoleZ900) * (1.0 - step(2.5, aRoleZ900));
    float isZDark   = step(2.5, aRoleZ900);

    float isTAccent = step(0.5, aRoleTiger) * (1.0 - step(1.5, aRoleTiger));
    float isTLed    = step(1.5, aRoleTiger) * (1.0 - step(2.5, aRoleTiger));
    float isTDark   = step(2.5, aRoleTiger);

    vWAccentZ = isZAccent * (1.0 - m);
    vWAccentT = isTAccent * m;
    vWLed     = mix(isZLed, isTLed, m);
    vWDark    = mix(isZDark, isTDark, m);
    vPartId   = aPartId;
    vExplode  = explodeAmt;
    vDepth    = clamp((-mvPos.z - 4.0) / 7.5, 0.0, 1.0);
    vSeed     = aSeed;

    // Crisp, tactile particle sizes clamped tightly by DPR
    float baseSize = mix(aSizeZ900, aSizeTiger, m);
    float accentBoost = mix(1.0, 1.14, clamp(vWAccentZ + vWAccentT, 0.0, 1.0));
    float lightBoost = 1.0 + vLightHit * 0.24 + vLockWave * 0.20;
    float velStretch = 1.0 + min(abs(velMag) * 0.12, 0.18) * looseFactor * activeMotion;
    float ptSize = baseSize * accentBoost * lightBoost * velStretch * uScaleAdjust * uPixelRatio * (13.4 / max(2.2, -mvPos.z));
    gl_PointSize = clamp(ptSize, 1.3, 5.2 * uPixelRatio);

    vAlpha = mix(0.75, 1.0, easedIntro) * mix(1.0, 0.14, uScrollFade);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const BIKE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPaper;
  uniform vec3 uColorDots;
  uniform vec3 uColorZ900;
  uniform vec3 uColorTiger;
  uniform float uMorph;
  uniform float uTime;
  uniform float uReducedMotion;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vWDark;
  varying float vPartId;
  varying float vExplode;
  varying float vLightHit;
  varying float vRim;
  varying float vLockWave;
  varying float vDepth;
  varying float vAlpha;
  varying float vSeed;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    // Sharp circular dot core — eliminates muddy blurry noise
    float disc = 1.0 - smoothstep(0.28, 0.5, d);
    float core = 1.0 - smoothstep(0.0, 0.24, d);

    // Balanced depth gradient so rear wheel, swingarm & engine stay crisp & legible!
    float depthShade = mix(1.08, 0.72, vDepth);

    // Base metallic dot color (cool crisp silver-sage)
    vec3 color = uColorDots * depthShade;
    float alpha = mix(0.76, 0.90, core);

    // Lift dark mechanical parts (tires, crankcase, swingarm) to crisp gunmetal so ZERO fading into void
    vec3 gunmetal = vec3(0.66, 0.71, 0.65) * depthShade;
    color = mix(color, gunmetal, clamp(vWDark, 0.0, 1.0));
    alpha = mix(alpha, 0.80, clamp(vWDark, 0.0, 1.0));

    // Signature Kawasaki Z900 exposed trellis frame (#4dff4d)
    vec3 zCol = mix(uColorZ900 * 0.94, vec3(0.56, 1.0, 0.58), core * 0.32);
    color = mix(color, zCol, clamp(vWAccentZ, 0.0, 1.0));
    alpha = mix(alpha, 0.95, clamp(vWAccentZ, 0.0, 1.0));

    // Signature Triumph Tiger 900 metallic amber/titanium crash cage (#d8a350)
    vec3 tCol = mix(uColorTiger * 0.96, vec3(0.95, 0.80, 0.52), core * 0.34);
    color = mix(color, tCol, clamp(vWAccentT, 0.0, 1.0));
    alpha = mix(alpha, 0.95, clamp(vWAccentT, 0.0, 1.0));

    // Headlight DRLs / windscreen edge / dash — crisp ivory WITHOUT white blowout!
    color = mix(color, uColorPaper * 0.96, clamp(vWLed, 0.0, 1.0));
    alpha = mix(alpha, 0.98, clamp(vWLed, 0.0, 1.0));

    // Dynamic spotlight rim lighting gliding across tank, trellis & spokes
    vec3 activeAccent = mix(uColorZ900, uColorTiger, uMorph);
    float sigMask = clamp(vWAccentZ + vWAccentT, 0.0, 1.0);
    color = mix(color, color * 1.18 + mix(uColorPaper, activeAccent, 0.25) * 0.24, clamp(vLightHit * 0.68, 0.0, 0.68));
    color += mix(uColorPaper, activeAccent, 0.45) * vRim * 0.38;

    // Subtle crisp lock-in pulse along trellis frame when bike locks at 75%-100%
    float isFrame = step(2.5, vPartId) * (1.0 - step(3.5, vPartId));
    float framePulse = vLockWave * mix(0.18, 0.92, clamp(sigMask + isFrame * 0.5, 0.0, 1.0));
    color += activeAccent * framePulse * 0.55;
    alpha = clamp(alpha + framePulse * 0.16, 0.0, 1.0);

    // Subtle calm shimmer
    float twinkle = 0.96 + 0.04 * sin(uTime * 1.4 + vSeed * 43.7) * (1.0 - uReducedMotion);
    color *= twinkle;

    // Clamp max luminance gently so zero blown-out white blobs ever appear
    color = min(color, vec3(0.98, 0.98, 0.95));

    gl_FragColor = vec4(color, clamp(alpha * vAlpha * disc, 0.0, 1.0));
  }
`;

/* Faint structural wireframe/blueprint edge layer underneath at assembly >= 55% */
const WIRE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aTargetTiger;
  attribute float aRoleZ;
  attribute float aRoleT;
  attribute float aPartId;

  uniform float uMorph;
  uniform float uScrollFade;
  uniform float uLockPulse;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vAlpha;
  varying float vLock;

  ${EXPLODE_GLSL_HELPERS}

  void main() {
    float m = easeInOutCubic(clamp(uMorph, 0.0, 1.0));
    vec3 basePos = mix(position, aTargetTiger, m);
    float explodeAmt = getPartExplodeAmount(aPartId);
    vec3 expOffset = getPartOffset(aPartId) * explodeAmt;

    vec3 pos = basePos + expOffset;
    float isZAcc = step(0.5, aRoleZ) * (1.0 - step(1.5, aRoleZ));
    float isZLed = step(1.5, aRoleZ);
    float isTAcc = step(0.5, aRoleT) * (1.0 - step(1.5, aRoleT));
    float isTLed = step(1.5, aRoleT);

    vWAccentZ = isZAcc * (1.0 - m);
    vWAccentT = isTAcc * m;
    vWLed = mix(isZLed, isTLed, m);

    // Fade in cleanly as bike snaps together (assembly >= 55%)
    float wireVis = smoothstep(0.52, 0.78, uScrollAsm);
    // Slightly boost frame lines while exploded too so silhouette reads crisp
    float isFrame = step(2.5, aPartId) * (1.0 - step(3.5, aPartId));
    float baseVis = mix(0.08 * isFrame, 1.0, wireVis);

    float pulseCenter = mix(-1.4, 1.5, uLockPulse);
    float pulseMask = step(0.001, uLockPulse) * step(uLockPulse, 0.999);
    float pd = (basePos.x - pulseCenter) / 0.36;
    vLock = exp(-(pd * pd)) * pulseMask * isFrame;

    vAlpha = baseVis * mix(1.0, 0.10, uScrollFade);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const WIRE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPaper;
  uniform vec3 uColorDots;
  uniform vec3 uColorZ900;
  uniform vec3 uColorTiger;
  uniform float uMorph;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vAlpha;
  varying float vLock;

  void main() {
    vec3 color = uColorDots * 0.72;
    color = mix(color, uColorZ900, clamp(vWAccentZ, 0.0, 1.0));
    color = mix(color, uColorTiger, clamp(vWAccentT, 0.0, 1.0));
    color = mix(color, uColorPaper, clamp(vWLed, 0.0, 1.0));
    vec3 activeAccent = mix(uColorZ900, uColorTiger, uMorph);
    color += activeAccent * vLock * 0.85;

    float alpha = (0.14 + 0.14 * clamp(vWAccentZ + vWAccentT, 0.0, 1.0) + vLock * 0.25) * vAlpha;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.55));
  }
`;

/* Faint exploded blueprint callout guide lines connecting separated parts to home anchors */
const GUIDE_VERTEX_SHADER = /* glsl */ `
  attribute float aEndFlag;
  attribute float aPartId;

  uniform float uScrollFade;
  varying float vEndFlag;
  varying float vOpacity;

  ${EXPLODE_GLSL_HELPERS}

  void main() {
    float explodeAmt = getPartExplodeAmount(aPartId);
    vec3 offset = getPartOffset(aPartId) * explodeAmt * aEndFlag;
    vec3 drift = vec3(
      sin(uTime * 0.65 + aPartId * 1.9) * 0.025,
      cos(uTime * 0.55 + aPartId * 2.3) * 0.032,
      sin(uTime * 0.48 + aPartId * 1.3) * 0.020
    ) * explodeAmt * aEndFlag * (1.0 - uReducedMotion);

    vEndFlag = aEndFlag;
    // Fade out cleanly once each part nears its home anchor
    vOpacity = smoothstep(0.06, 0.42, explodeAmt) * mix(1.0, 0.0, uScrollFade);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position + offset + drift, 1.0);
  }
`;

const GUIDE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorAccent;
  varying float vEndFlag;
  varying float vOpacity;

  void main() {
    if (vOpacity < 0.01) discard;
    float alpha = mix(0.32, 0.08, vEndFlag) * vOpacity;
    gl_FragColor = vec4(uColorAccent, alpha);
  }
`;

const DUST_VERTEX_SHADER = /* glsl */ `
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSize;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uReducedMotion;
  uniform float uScrollVel;
  uniform float uScrollFade;

  varying float vAlpha;

  void main() {
    vec3 p = position;
    float t = uTime * (1.0 - uReducedMotion * 0.95);
    p.y = mod(p.y + 3.2 + t * aSpeed * 0.18, 6.4) - 3.2;
    p.x += sin(t * 0.22 + aPhase * 6.28318) * 0.15 - uScrollVel * 0.12 * (1.0 - uReducedMotion);
    p.z += cos(t * 0.17 + aPhase * 9.123) * 0.10;

    float edgeFade = smoothstep(-3.2, -2.1, p.y) * (1.0 - smoothstep(2.0, 3.2, p.y));
    float pulse = 0.65 + 0.35 * sin(t * 0.8 + aPhase * 15.0);
    vAlpha = edgeFade * pulse * 0.22 * mix(1.0, 0.32, uScrollFade);

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * (8.5 / max(2.2, -mvPos.z)), 0.8, 2.5);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorDust;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float glow = 1.0 - smoothstep(0.08, 0.5, d);
    gl_FragColor = vec4(uColorDust, glow * vAlpha);
  }
`;

export class PointCloudScene {
  constructor(canvas, { reducedMotion = false, onReady = () => {}, onFrame = null, onScrollProgress = null } = {}) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.onReady = onReady;
    this.onFrame = onFrame;
    this.onScrollProgress = onScrollProgress;

    this.mode = 'z900';
    this.targetMorph = 0.0;
    this.currentMorph = 0.0;

    // Intro transition from loader ring (always reaches 1.0 quickly)
    this.introProgress = reducedMotion ? 1.0 : 0.0;
    this.isIntroRunning = false;
    this.introStartTime = 0;
    this.introDuration = 1.35;

    // Scroll-driven exploded assembly state (0 = exploded, 1 = assembled & released)
    this.targetScrollAsm = reducedMotion ? 1.0 : 0.0;
    this.currentScrollAsm = reducedMotion ? 1.0 : 0.0;
    this.scrollFade = 0.0;
    this.lastScrollY = window.scrollY || 0;
    this.scrollVel = 0.0;
    this.targetScrollVel = 0.0;
    this.springDisp = 0.0;
    this.springVel = 0.0;

    // Lock-in trellis pulse triggered once when crossing 75% assembly
    this.lockPulseTriggered = false;
    this.lockPulseActive = false;
    this.lockPulseTime = 0.0;
    this.lockPulseDuration = 1.15;

    this.paused = false;
    this.disposed = false;
    this.ambientTime = 0;
    this.realTime = 0;
    this.lastFrameTime = performance.now();

    // Pre-allocated scratch vectors (zero per-frame GC spikes)
    this.pointerNDC = new THREE.Vector2(0, 0);
    this.targetLightPos = new THREE.Vector3(0.4, 0.3, 1.4);
    this.currentLightPos = new THREE.Vector3(0.4, 0.3, 1.4);
    this.pointerActive = 0;
    this.targetPointerActive = 0;
    this.targetRotX = 0.11;
    this.targetRotY = -0.36;
    this.baseYaw = -0.36;
    this.basePitch = 0.11;
    this.lightPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.95);
    this.hitPoint = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();

    // Crisp palette tokens
    this.accentZ900 = new THREE.Color('#4dff4d');
    this.accentTiger = new THREE.Color('#d8a350');
    this.colorPaper = new THREE.Color('#f0e5c8');
    this.colorDots = new THREE.Color('#c9d4b8');
    this.activeAccent = new THREE.Color('#4dff4d');

    // Shared uniform arrays for all 8 sub-assemblies
    this.partOffsets = PART_DEFS.map((p) => new THREE.Vector3(p.offset[0], p.offset[1], p.offset[2]));
    this.partWindows = PART_DEFS.map((p) => new THREE.Vector2(p.win[0], p.win[1]));

    this._initRenderer();
    this._initScene();
    this._buildBikeAssembly();
    this._buildDust();
    this._bindEvents();
    this._handleResize();
    this._computeScrollTarget();

    this.rafId = requestAnimationFrame(this._animate);
    this.onReady();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x0b0d0b, 1);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 45);
    this.camera.position.set(0, 0.18, 8.2);

    this.sculptureGroup = new THREE.Group();
    this.sculptureGroup.rotation.set(this.basePitch, this.baseYaw, 0);
    this.scene.add(this.sculptureGroup);
  }

  _buildBikeAssembly() {
    const data = generateMotorcycleClouds();

    // 1. Main 66,000-dot structured particle cloud (NormalBlending for razor sharpness & zero white blowout!)
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.z900Pos, 3));
    geo.setAttribute('aTargetTiger', new THREE.BufferAttribute(data.tigerPos, 3));
    geo.setAttribute('aNormalZ', new THREE.BufferAttribute(data.z900Norm, 3));
    geo.setAttribute('aNormalT', new THREE.BufferAttribute(data.tigerNorm, 3));
    geo.setAttribute('aRingPos', new THREE.BufferAttribute(data.ringPos, 3));
    geo.setAttribute('aRoleZ900', new THREE.BufferAttribute(data.z900Role, 1));
    geo.setAttribute('aRoleTiger', new THREE.BufferAttribute(data.tigerRole, 1));
    geo.setAttribute('aSizeZ900', new THREE.BufferAttribute(data.z900Size, 1));
    geo.setAttribute('aSizeTiger', new THREE.BufferAttribute(data.tigerSize, 1));
    geo.setAttribute('aPartId', new THREE.BufferAttribute(data.partId, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(data.seed, 1));

    this.bikeUniforms = {
      uIntro: { value: this.introProgress },
      uScrollAsm: { value: this.currentScrollAsm },
      uMorph: { value: this.currentMorph },
      uTime: { value: 0 },
      uPixelRatio: { value: this.pixelRatio },
      uScaleAdjust: { value: 1.0 },
      uLightPos: { value: this.currentLightPos },
      uLightActive: { value: 0 },
      uLockPulse: { value: 0 },
      uScrollVel: { value: 0 },
      uSpringDisp: { value: 0 },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
      uScrollFade: { value: 0 },
      uPartOffsets: { value: this.partOffsets },
      uPartWindows: { value: this.partWindows },
      uColorPaper: { value: this.colorPaper },
      uColorDots: { value: this.colorDots },
      uColorZ900: { value: this.accentZ900 },
      uColorTiger: { value: this.accentTiger },
    };

    const bikeMat = new THREE.ShaderMaterial({
      vertexShader: BIKE_VERTEX_SHADER,
      fragmentShader: BIKE_FRAGMENT_SHADER,
      uniforms: this.bikeUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.bikePoints = new THREE.Points(geo, bikeMat);
    this.bikePoints.frustumCulled = false;
    this.sculptureGroup.add(this.bikePoints);

    // 2. Low-opacity blueprint wireframe edge layer (crisp readability at >= 55% assembly)
    const wfGeo = new THREE.BufferGeometry();
    wfGeo.setAttribute('position', new THREE.BufferAttribute(data.wireframe.posZ, 3));
    wfGeo.setAttribute('aTargetTiger', new THREE.BufferAttribute(data.wireframe.posT, 3));
    wfGeo.setAttribute('aRoleZ', new THREE.BufferAttribute(data.wireframe.roleZ, 1));
    wfGeo.setAttribute('aRoleT', new THREE.BufferAttribute(data.wireframe.roleT, 1));
    wfGeo.setAttribute('aPartId', new THREE.BufferAttribute(data.wireframe.partId, 1));

    this.wireUniforms = {
      uScrollAsm: this.bikeUniforms.uScrollAsm,
      uTime: this.bikeUniforms.uTime,
      uReducedMotion: this.bikeUniforms.uReducedMotion,
      uPartOffsets: this.bikeUniforms.uPartOffsets,
      uPartWindows: this.bikeUniforms.uPartWindows,
      uMorph: this.bikeUniforms.uMorph,
      uScrollFade: this.bikeUniforms.uScrollFade,
      uLockPulse: this.bikeUniforms.uLockPulse,
      uColorPaper: this.bikeUniforms.uColorPaper,
      uColorDots: this.bikeUniforms.uColorDots,
      uColorZ900: this.bikeUniforms.uColorZ900,
      uColorTiger: this.bikeUniforms.uColorTiger,
    };

    const wireMat = new THREE.ShaderMaterial({
      vertexShader: WIRE_VERTEX_SHADER,
      fragmentShader: WIRE_FRAGMENT_SHADER,
      uniforms: this.wireUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.wireLines = new THREE.LineSegments(wfGeo, wireMat);
    this.wireLines.frustumCulled = false;
    this.sculptureGroup.add(this.wireLines);

    // 3. Exploded-view technical callout guide lines
    const guideGeo = new THREE.BufferGeometry();
    guideGeo.setAttribute('position', new THREE.BufferAttribute(data.guides.pos, 3));
    guideGeo.setAttribute('aEndFlag', new THREE.BufferAttribute(data.guides.endFlag, 1));
    guideGeo.setAttribute('aPartId', new THREE.BufferAttribute(data.guides.partId, 1));

    this.guideUniforms = {
      uScrollAsm: this.bikeUniforms.uScrollAsm,
      uTime: this.bikeUniforms.uTime,
      uReducedMotion: this.bikeUniforms.uReducedMotion,
      uPartOffsets: this.bikeUniforms.uPartOffsets,
      uPartWindows: this.bikeUniforms.uPartWindows,
      uScrollFade: this.bikeUniforms.uScrollFade,
      uColorAccent: { value: this.activeAccent },
    };

    const guideMat = new THREE.ShaderMaterial({
      vertexShader: GUIDE_VERTEX_SHADER,
      fragmentShader: GUIDE_FRAGMENT_SHADER,
      uniforms: this.guideUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.guideLines = new THREE.LineSegments(guideGeo, guideMat);
    this.guideLines.frustumCulled = false;
    this.sculptureGroup.add(this.guideLines);
  }

  _buildDust() {
    const pos = new Float32Array(DUST_COUNT * 3);
    const phase = new Float32Array(DUST_COUNT);
    const speed = new Float32Array(DUST_COUNT);
    const size = new Float32Array(DUST_COUNT);

    for (let i = 0; i < DUST_COUNT; i++) {
      const i3 = i * 3;
      pos[i3] = (Math.random() - 0.5) * 12.0;
      pos[i3 + 1] = (Math.random() - 0.5) * 6.4;
      pos[i3 + 2] = (Math.random() - 0.5) * 6.0 - 0.6;
      phase[i] = Math.random();
      speed[i] = 0.5 + Math.random() * 1.1;
      size[i] = 0.7 + Math.random() * 1.3;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));

    this.dustUniforms = {
      uTime: this.bikeUniforms.uTime,
      uPixelRatio: { value: this.pixelRatio },
      uReducedMotion: this.bikeUniforms.uReducedMotion,
      uScrollVel: this.bikeUniforms.uScrollVel,
      uScrollFade: this.bikeUniforms.uScrollFade,
      uColorDust: { value: this.colorDots },
    };

    const mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX_SHADER,
      fragmentShader: DUST_FRAGMENT_SHADER,
      uniforms: this.dustUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);
  }

  _bindEvents() {
    this._onResize = () => this._handleResize();
    this._onPointerMove = (e) => this._handlePointerMove(e);
    this._onPointerLeave = () => {
      this.targetPointerActive = 0;
      this.targetRotX = this.basePitch;
      this.targetRotY = this.baseYaw;
    };
    this._onScroll = () => this._computeScrollTarget();
    this._onContextLost = (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.rafId);
    };

    window.addEventListener('resize', this._onResize, { passive: true });
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    document.addEventListener('pointerleave', this._onPointerLeave, { passive: true });
    window.addEventListener('scroll', this._onScroll, { passive: true });
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
  }

  _handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    // Generous framing so exploded parts stay completely visible inside viewport
    if (w < 540) {
      this.baseCamZ = 14.5;
      this.sculptureGroup.position.set(0, -0.02, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.05;
    } else if (w < 900) {
      this.baseCamZ = 10.6;
      this.sculptureGroup.position.set(0, -0.02, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.0;
    } else if (w < 1280) {
      this.baseCamZ = 10.1;
      this.sculptureGroup.position.set(0, -0.04, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.05;
    } else {
      this.baseCamZ = 9.4;
      this.sculptureGroup.position.set(0, -0.04, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.08;
    }

    this.camera.position.set(0, 0.16, this.baseCamZ);
    this.bikeUniforms.uPixelRatio.value = this.pixelRatio;
    this.dustUniforms.uPixelRatio.value = this.pixelRatio;
    this._computeScrollTarget();
  }

  _handlePointerMove(e) {
    if (this.reducedMotion) return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const nx = (e.clientX / w) * 2 - 1;
    const ny = -(e.clientY / h) * 2 + 1;
    this.pointerNDC.set(nx, ny);

    const trackEl = document.getElementById('hero');
    const trackH = trackEl ? trackEl.offsetHeight : h * 2.5;
    const inHero = window.scrollY < trackH * 0.92;
    this.targetPointerActive = inHero ? 1.0 : 0.0;

    this.targetRotY = this.baseYaw + nx * 0.22;
    this.targetRotX = this.basePitch - ny * 0.10;

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    if (this.raycaster.ray.intersectPlane(this.lightPlane, this.hitPoint)) {
      this.targetLightPos.copy(this.hitPoint);
    }
  }

  _computeScrollTarget() {
    const trackEl = document.getElementById('hero');
    const h = window.innerHeight || 1;
    const scrollY = window.scrollY || 0;

    // Scroll timeline across the sticky hero track: 0.0 (exploded) -> 1.0 (assembled & release)
    const maxTrackScroll = trackEl ? Math.max(h * 0.9, trackEl.offsetHeight - h) : h * 1.4;
    const rawProgress = Math.min(Math.max(scrollY / maxTrackScroll, 0), 1);
    this.targetScrollAsm = this.reducedMotion ? 1.0 : rawProgress;

    // Gentle fade AFTER the sticky hero hands off cleanly into the About section
    const pastHero = Math.max(0, scrollY - maxTrackScroll);
    this.scrollFade = Math.min(Math.max(pastHero / (h * 0.65), 0), 1);
    if (this.scrollFade > 0.7) {
      this.targetPointerActive = 0;
    }

    // Track instantaneous scroll velocity for slipstream stretch
    const dy = scrollY - this.lastScrollY;
    this.lastScrollY = scrollY;
    if (Math.abs(dy) > 0.1) {
      this.targetScrollVel = Math.max(-1.6, Math.min(1.6, dy / 34));
    }
  }

  startAssembly() {
    if (this.reducedMotion) {
      this.introProgress = 1.0;
      this.bikeUniforms.uIntro.value = 1.0;
      this.isIntroRunning = false;
      return;
    }
    this.isIntroRunning = true;
    this.introStartTime = this.realTime;
    this.introProgress = 0.0;
  }

  setMode(mode) {
    this.mode = mode === 'tiger' ? 'tiger' : 'z900';
    this.targetMorph = this.mode === 'tiger' ? 1.0 : 0.0;
    if (this.reducedMotion) {
      this.currentMorph = this.targetMorph;
      this.bikeUniforms.uMorph.value = this.currentMorph;
    }
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
    this.bikeUniforms.uReducedMotion.value = this.reducedMotion ? 1.0 : 0.0;
    if (this.reducedMotion) {
      this.introProgress = 1.0;
      this.bikeUniforms.uIntro.value = 1.0;
      this.targetScrollAsm = 1.0;
      this.currentScrollAsm = 1.0;
      this.bikeUniforms.uScrollAsm.value = 1.0;
      this.currentMorph = this.targetMorph;
      this.bikeUniforms.uMorph.value = this.currentMorph;
      this.targetPointerActive = 0;
      this.sculptureGroup.rotation.set(this.basePitch, this.baseYaw, 0);
    } else {
      this._computeScrollTarget();
    }
  }

  setPaused(paused) {
    // Pause toggles ONLY ambient motion (breathing, engine vibration, dust drift)
    // WITHOUT freezing scroll-driven assembly, morphing, or cursor spotlight!
    this.paused = Boolean(paused);
  }

  _animate = (now) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this._animate);

    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;
    this.realTime += dt;

    if (!this.paused) {
      this.ambientTime += dt;
    }

    // 1. Intro arc from loader ring into initial scroll state
    if (this.isIntroRunning) {
      const t = (this.realTime - this.introStartTime) / this.introDuration;
      if (t >= 1.0) {
        this.introProgress = 1.0;
        this.isIntroRunning = false;
      } else {
        this.introProgress = Math.max(0, t);
      }
      this.bikeUniforms.uIntro.value = this.introProgress;
    }

    // 2. Smooth scroll-driven exploded -> assembled state (never frozen by Pause!)
    const asmRate = 1.0 - Math.exp(-dt * 10.5);
    this.currentScrollAsm += (this.targetScrollAsm - this.currentScrollAsm) * asmRate;
    if (Math.abs(this.targetScrollAsm - this.currentScrollAsm) < 0.0004) {
      this.currentScrollAsm = this.targetScrollAsm;
    }
    this.bikeUniforms.uScrollAsm.value = this.currentScrollAsm;

    // 3. Emit crisp trellis lock-in pulse at 75% assembly (re-arms on reverse scroll below 58%)
    if (this.currentScrollAsm >= 0.75 && !this.lockPulseTriggered && !this.reducedMotion) {
      this.lockPulseTriggered = true;
      this.lockPulseActive = true;
      this.lockPulseTime = this.realTime;
    } else if (this.currentScrollAsm < 0.58) {
      this.lockPulseTriggered = false;
    }

    if (this.lockPulseActive) {
      const pt = (this.realTime - this.lockPulseTime) / this.lockPulseDuration;
      if (pt <= 1.0) {
        this.bikeUniforms.uLockPulse.value = pt;
      } else {
        this.bikeUniforms.uLockPulse.value = 0.0;
        this.lockPulseActive = false;
      }
    }

    // 4. Scroll velocity decay + damped spring physics for magnetic snap-back
    const velDecay = Math.exp(-dt * 9.0);
    this.targetScrollVel *= velDecay;
    this.scrollVel += (this.targetScrollVel - this.scrollVel) * (1.0 - Math.exp(-dt * 16.0));
    this.bikeUniforms.uScrollVel.value = this.reducedMotion ? 0 : this.scrollVel;

    // Damped harmonic spring (k=140, c=15)
    const force = (this.scrollVel * 0.9 - this.springDisp) * 140.0 - this.springVel * 15.0;
    this.springVel += force * dt;
    this.springDisp += this.springVel * dt;
    this.bikeUniforms.uSpringDisp.value = this.reducedMotion ? 0 : this.springDisp;

    // 5. Smooth bike morph Z900 <-> Tiger 900 at CURRENT scroll state
    if (Math.abs(this.currentMorph - this.targetMorph) > 0.0005) {
      const morphRate = 1.0 - Math.exp(-dt * 3.8);
      this.currentMorph += (this.targetMorph - this.currentMorph) * morphRate;
      this.bikeUniforms.uMorph.value = this.currentMorph;
    }
    this.activeAccent.copy(this.accentZ900).lerp(this.accentTiger, this.currentMorph);

    // 6. Subtle camera dolly-in & rotation as bike locks (75%-100% zooms into razor-sharp profile)
    const zoomAsm = Math.min(Math.max(this.currentScrollAsm / 0.78, 0), 1);
    const latePhase = Math.min(Math.max((this.currentScrollAsm - 0.75) / 0.25, 0), 1);
    const targetZ = this.baseCamZ * (1.14 - 0.26 * zoomAsm) - latePhase * 0.35;
    this.camera.position.z += (targetZ - this.camera.position.z) * Math.min(1, dt * 6.5);

    const idleYaw = this.reducedMotion || this.paused ? 0 : Math.sin(this.ambientTime * 0.30) * 0.032;
    const idlePitch = this.reducedMotion || this.paused ? 0 : Math.cos(this.ambientTime * 0.24) * 0.015;
    const phaseYaw = latePhase * 0.22; // sleek forward turn at 75%-100%
    const rotEase = 1.0 - Math.exp(-dt * 9.0);
    this.sculptureGroup.rotation.y += ((this.targetRotY + idleYaw + phaseYaw) - this.sculptureGroup.rotation.y) * rotEase;
    this.sculptureGroup.rotation.x += ((this.targetRotX + idlePitch) - this.sculptureGroup.rotation.x) * rotEase;

    // Gentle forward glide on release into About
    const targetGroupX = latePhase * 0.14;
    this.sculptureGroup.position.x += (targetGroupX - this.sculptureGroup.position.x) * Math.min(1, dt * 6.0);

    // 7. Ultra-responsive spotlight uniform (zero sluggish 1s delay!)
    const lightRate = 1.0 - Math.exp(-dt * 24.0);
    this.currentLightPos.lerp(this.targetLightPos, lightRate);
    this.pointerActive += (this.targetPointerActive - this.pointerActive) * (1.0 - Math.exp(-dt * 14.0));
    this.bikeUniforms.uLightActive.value = this.reducedMotion ? 0 : this.pointerActive;

    // 8. Smooth scroll fade past hero
    const curFade = this.bikeUniforms.uScrollFade.value;
    const nextFade = curFade + (this.scrollFade - curFade) * (1.0 - Math.exp(-dt * 10.0));
    this.bikeUniforms.uScrollFade.value = nextFade;
    this.bikeUniforms.uTime.value = this.ambientTime;

    // Optional external hooks running inside the single unified rAF loop
    if (this.onFrame) this.onFrame(dt, this.currentScrollAsm);
    if (this.onScrollProgress) this.onScrollProgress(this.currentScrollAsm);

    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointermove', this._onPointerMove);
    document.removeEventListener('pointerleave', this._onPointerLeave);
    window.removeEventListener('scroll', this._onScroll);
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);

    this.bikePoints.geometry.dispose();
    this.bikePoints.material.dispose();
    this.wireLines.geometry.dispose();
    this.wireLines.material.dispose();
    this.guideLines.geometry.dispose();
    this.guideLines.material.dispose();
    this.dustPoints.geometry.dispose();
    this.dustPoints.material.dispose();
    this.renderer.dispose();
  }
}

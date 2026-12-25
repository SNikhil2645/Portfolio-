import * as THREE from 'three';
import { PART_COUNT, PART_DEFS, generateMotorcycleClouds } from './geometryGenerator.js';

const DUST_COUNT = 650;

// Shared GLSL snippet so main bike cloud, wireframe, and callout guides stay in lockstep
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
  uniform vec3 uCursorLocal;
  uniform vec3 uCursorDir;
  uniform float uCursorHover;
  uniform float uLockPulse;
  uniform float uScrollVel;
  uniform float uSpringDisp;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vWDark;
  varying float vPartId;
  varying float vLightHit;
  varying float vRim;
  varying float vHoverGlint;
  varying float vLockWave;
  varying float vDepth;
  varying float vAlpha;
  varying float vSeed;

  ${EXPLODE_GLSL_HELPERS}

  void main() {
    float introDelay = aSeed * 0.24;
    float localIntro = clamp((uIntro - introDelay) / (1.0 - introDelay), 0.0, 1.0);
    float easedIntro = easeOutCubic(localIntro);

    // Smooth matched morph Z900 <-> Tiger 900 at ANY scroll position
    float mDelay = aSeed * 0.08;
    float localMorph = clamp((uMorph - mDelay) / (1.0 - mDelay), 0.0, 1.0);
    if (uMorph < 0.001) localMorph = 0.0;
    if (uMorph > 0.999) localMorph = 1.0;
    float m = easeInOutCubic(localMorph);
    float swirlArc = sin(m * 3.14159265) * (1.0 - uReducedMotion);

    vec3 basePos = mix(position, aTargetTiger, m);
    vec3 baseNorm = normalize(mix(aNormalZ, aNormalT, m) + vec3(0.0001));

    basePos += vec3(
      sin(aSeed * 31.7 + uTime * 0.6) * 0.055,
      cos(aSeed * 23.3 + m * 3.14159) * 0.065,
      sin(aSeed * 17.9 + m * 3.8) * 0.09
    ) * swirlArc;

    // Exploded-view sub-assembly offset -> full-document scroll assembly
    float explodeAmt = getPartExplodeAmount(aPartId);
    vec3 expOffset = getPartOffset(aPartId) * explodeAmt;

    float activeMotion = (1.0 - uReducedMotion);
    vec3 expDrift = vec3(
      sin(uTime * 0.62 + aPartId * 1.9) * 0.024,
      cos(uTime * 0.54 + aPartId * 2.3) * 0.030,
      sin(uTime * 0.46 + aPartId * 1.3) * 0.020
    ) * explodeAmt * activeMotion;

    // Subtle idle engine & exhaust pulse (partId == 5)
    float isEngine = step(4.5, aPartId) * (1.0 - step(5.5, aPartId));
    float engVib = sin(uTime * 34.0 + aSeed * 12.0) * 0.0022 * isEngine * (1.0 - explodeAmt) * activeMotion;
    float breath = sin(uTime * 1.05 + aPartId * 0.8 + basePos.x * 0.4) * 0.004 * (1.0 - explodeAmt) * activeMotion;

    // Dynamic scroll-velocity slipstream & damped spring micro-parallax
    float looseFactor = clamp(0.14 + explodeAmt * 0.86, 0.0, 1.0);
    float velMag = clamp(uScrollVel, -1.8, 1.8);
    vec3 slipstream = vec3(
      -velMag * (0.045 + aSeed * 0.09) * looseFactor,
      uSpringDisp * (0.032 + (aSeed - 0.5) * 0.05) * looseFactor,
      sin(aSeed * 43.1 + uTime * 3.0) * abs(velMag) * 0.026 * looseFactor
    ) * activeMotion;

    vec3 localTarget = basePos + expOffset + expDrift + slipstream;
    localTarget.y += breath + engVib;

    // Tactile interactive cursor hover reaction (push/fan/micro-tilt along cursor vector!)
    vec3 toPt = localTarget - uCursorLocal;
    // Slightly flatten z weight so hovering from front hits parts reliably from any 360° angle
    float distCursor = length(vec3(toPt.x, toPt.y, toPt.z * 0.55));
    float hoverInfluence = (1.0 - smoothstep(0.05, 0.82, distCursor)) * uCursorHover * easedIntro * activeMotion;
    vec3 radialOut = normalize(toPt + vec3(0.0001, 0.0001, 0.0));
    vec3 pushVec = (radialOut * 0.14 + uCursorDir * 0.24) * hoverInfluence * (0.65 + aSeed * 0.7);
    localTarget += pushVec;
    vHoverGlint = hoverInfluence;

    // Intro arc from loader ring
    vec3 finalPos = mix(aRingPos, localTarget, easedIntro);
    finalPos.z += sin(easedIntro * 3.14159265) * (0.35 + aSeed * 0.35) * activeMotion;

    vec4 mvPos = modelViewMatrix * vec4(finalPos, 1.0);
    vec4 worldPos = modelMatrix * vec4(finalPos, 1.0);
    vec3 worldNormal = normalize(mat3(modelMatrix) * baseNorm);
    vec3 viewDir = normalize(cameraPosition - worldPos.xyz);

    // Dynamic spotlight illumination & realistic rim lighting
    vec3 toLight = uLightPos - worldPos.xyz;
    float lightDist = length(toLight);
    vec3 lightDir = toLight / max(lightDist, 0.001);
    float falloff = 1.0 - smoothstep(0.18, 2.25, lightDist);
    float ndl = max(dot(worldNormal, lightDir), 0.0);
    float fresnel = pow(1.0 - max(dot(worldNormal, viewDir), 0.0), 2.0);

    vLightHit = falloff * (0.40 + 0.60 * ndl) * uLightActive * easedIntro;
    vRim = falloff * fresnel * 0.95 * uLightActive * easedIntro;

    // Lock-in pulse sweeping across trellis & frame once assembled
    float pulseCenter = mix(-1.6, 1.7, uLockPulse);
    float pulseMask = step(0.001, uLockPulse) * step(uLockPulse, 0.999);
    float pd = (basePos.x - pulseCenter) / 0.38;
    vLockWave = exp(-(pd * pd)) * pulseMask;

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
    vDepth    = clamp((-mvPos.z - 4.0) / 8.0, 0.0, 1.0);
    vSeed     = aSeed;

    float baseSize = mix(aSizeZ900, aSizeTiger, m);
    float accentBoost = mix(1.0, 1.14, clamp(vWAccentZ + vWAccentT, 0.0, 1.0));
    float lightBoost = 1.0 + vLightHit * 0.20 + vHoverGlint * 0.22 + vLockWave * 0.16;
    float velStretch = 1.0 + min(abs(velMag) * 0.12, 0.20) * looseFactor * activeMotion;
    float ptSize = baseSize * accentBoost * lightBoost * velStretch * uScaleAdjust * uPixelRatio * (13.6 / max(2.2, -mvPos.z));
    gl_PointSize = clamp(ptSize, 1.3, 5.4 * uPixelRatio);

    // Persistent crystal clarity behind ALL sections (never fades out!)
    vAlpha = mix(0.75, 1.0, easedIntro);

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
  varying float vLightHit;
  varying float vRim;
  varying float vHoverGlint;
  varying float vLockWave;
  varying float vDepth;
  varying float vAlpha;
  varying float vSeed;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float disc = 1.0 - smoothstep(0.28, 0.5, d);
    float core = 1.0 - smoothstep(0.0, 0.24, d);

    float depthShade = mix(1.10, 0.74, vDepth);
    vec3 color = uColorDots * depthShade;
    float alpha = mix(0.78, 0.92, core);

    // Balanced gunmetal luminance so rear wheel, swingarm, engine & exhaust always read crisp
    vec3 gunmetal = vec3(0.68, 0.73, 0.67) * depthShade;
    color = mix(color, gunmetal, clamp(vWDark, 0.0, 1.0));
    alpha = mix(alpha, 0.82, clamp(vWDark, 0.0, 1.0));

    // Exposed Kawasaki Z900 trellis frame (#4dff4d)
    vec3 zCol = mix(uColorZ900 * 0.94, vec3(0.58, 1.0, 0.58), core * 0.32);
    color = mix(color, zCol, clamp(vWAccentZ, 0.0, 1.0));
    alpha = mix(alpha, 0.96, clamp(vWAccentZ, 0.0, 1.0));

    // Triumph Tiger 900 metallic amber/titanium crash cage (#d8a350)
    vec3 tCol = mix(uColorTiger * 0.96, vec3(0.95, 0.82, 0.56), core * 0.34);
    color = mix(color, tCol, clamp(vWAccentT, 0.0, 1.0));
    alpha = mix(alpha, 0.96, clamp(vWAccentT, 0.0, 1.0));

    // LED DRLs / windscreen rim / dash
    color = mix(color, uColorPaper * 0.98, clamp(vWLed, 0.0, 1.0));
    alpha = mix(alpha, 0.98, clamp(vWLed, 0.0, 1.0));

    vec3 activeAccent = mix(uColorZ900, uColorTiger, uMorph);
    float sigMask = clamp(vWAccentZ + vWAccentT, 0.0, 1.0);

    // Dynamic spotlight rim lighting + crisp tactile localized cursor hover glint!
    color = mix(color, color * 1.14 + mix(uColorPaper, activeAccent, 0.25) * 0.20, clamp(vLightHit * 0.58, 0.0, 0.58));
    color += mix(uColorPaper, activeAccent, 0.45) * vRim * 0.34;
    color += mix(uColorPaper, activeAccent, 0.55) * vHoverGlint * 0.34;

    // Lock-in trellis pulse
    float isFrame = step(2.5, vPartId) * (1.0 - step(3.5, vPartId));
    float framePulse = vLockWave * mix(0.20, 0.95, clamp(sigMask + isFrame * 0.5, 0.0, 1.0));
    color += activeAccent * framePulse * 0.56;
    alpha = clamp(alpha + framePulse * 0.16 + vHoverGlint * 0.14, 0.0, 1.0);

    float twinkle = 0.96 + 0.04 * sin(uTime * 1.4 + vSeed * 43.7) * (1.0 - uReducedMotion);
    color *= twinkle;
    color = min(color, vec3(0.99, 0.99, 0.96));

    gl_FragColor = vec4(color, clamp(alpha * vAlpha * disc, 0.0, 1.0));
  }
`;

/* Flowing micro-parts shader: true 3D tumbling via Rodrigues rotation around each part's centroid */
const MICRO_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aLocalT;
  attribute vec3 aCenterZ;
  attribute vec3 aCenterT;
  attribute vec3 aScatter;
  attribute vec3 aAxis;
  attribute vec2 aWin;
  attribute float aRoleZ;
  attribute float aRoleT;
  attribute float aSize;
  attribute float aArc;
  attribute float aSeed;

  uniform float uScrollAsm;
  uniform float uMorph;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uScaleAdjust;
  uniform float uReducedMotion;
  uniform float uScrollVel;
  uniform float uSpringDisp;
  uniform vec3 uCursorLocal;
  uniform vec3 uCursorDir;
  uniform float uCursorHover;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vHover;
  varying float vInFlight;

  float easeInOutCubic(float t) {
    float f = -2.0 * t + 2.0;
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - f * f * f * 0.5;
  }

  float easeOutQuart(float t) {
    return 1.0 - pow(1.0 - t, 4.0);
  }

  vec3 rotateAxisAngle(vec3 v, vec3 axis, float angle) {
    float c = cos(angle);
    float s = sin(angle);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
  }

  void main() {
    float m = easeInOutCubic(clamp(uMorph, 0.0, 1.0));
    vec3 local = mix(position, aLocalT, m);
    vec3 center = mix(aCenterZ, aCenterT, m);

    float raw = clamp((uScrollAsm - aWin.x) / max(0.001, aWin.y - aWin.x), 0.0, 1.0);
    float locked = easeOutQuart(raw);
    float flight = 1.0 - locked;
    float arcPhase = sin(locked * 3.14159265);
    float activeMotion = 1.0 - uReducedMotion;

    // Tumble smoothly in 3D while flying along curved arc path -> angle snaps to 0 on lock!
    float tumbleAngle = flight * (4.2 + aSeed * 5.0 + sin(uTime * 0.5 + aSeed * 19.0) * 0.35) * activeMotion;
    vec3 rotatedLocal = rotateAxisAngle(local, normalize(aAxis), tumbleAngle);

    // Curved 3D trajectory from viewport outer edge into exact mounting bolt position
    vec3 pathOffset = aScatter * flight;
    pathOffset.y += arcPhase * aArc;
    pathOffset.z += arcPhase * (aSeed - 0.5) * 1.4;

    // Subtle floating idle drift while waiting to snap in
    vec3 drift = vec3(
      sin(uTime * 0.55 + aSeed * 25.0) * 0.08,
      cos(uTime * 0.48 + aSeed * 17.0) * 0.10,
      sin(uTime * 0.42 + aSeed * 11.0) * 0.08
    ) * flight * activeMotion;

    // Scroll velocity kinetic sweep
    float velMag = clamp(uScrollVel, -1.8, 1.8);
    vec3 sweep = vec3(-velMag * (0.12 + aSeed * 0.18), uSpringDisp * 0.08, 0.0) * flight * activeMotion;

    vec3 worldLocalPos = center + rotatedLocal + pathOffset + drift + sweep;

    // Interactive cursor hover deflection on micro-parts too!
    vec3 toPt = worldLocalPos - uCursorLocal;
    float distCursor = length(vec3(toPt.x, toPt.y, toPt.z * 0.55));
    float hoverInf = (1.0 - smoothstep(0.05, 0.90, distCursor)) * uCursorHover * activeMotion;
    worldLocalPos += (normalize(toPt + vec3(0.0001)) * 0.16 + uCursorDir * 0.28) * hoverInf;

    vWAccentZ = step(0.5, aRoleZ) * (1.0 - step(1.5, aRoleZ)) * (1.0 - m);
    vWAccentT = step(0.5, aRoleT) * (1.0 - step(1.5, aRoleT)) * m;
    vWLed = mix(step(1.5, aRoleZ), step(1.5, aRoleT), m);
    vHover = hoverInf;
    vInFlight = flight;

    vec4 mvPos = modelViewMatrix * vec4(worldLocalPos, 1.0);
    float ptSize = aSize * (1.0 + arcPhase * 0.35 + hoverInf * 0.35) * uScaleAdjust * uPixelRatio * (13.0 / max(2.2, -mvPos.z));
    gl_PointSize = clamp(ptSize, 1.35, 5.2 * uPixelRatio);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const MICRO_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPaper;
  uniform vec3 uColorDots;
  uniform vec3 uColorZ900;
  uniform vec3 uColorTiger;
  uniform float uMorph;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vHover;
  varying float vInFlight;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float disc = 1.0 - smoothstep(0.24, 0.5, d);

    vec3 color = uColorDots * mix(1.05, 0.85, vInFlight * 0.4);
    color = mix(color, uColorZ900, clamp(vWAccentZ, 0.0, 1.0));
    color = mix(color, uColorTiger, clamp(vWAccentT, 0.0, 1.0));
    color = mix(color, uColorPaper, clamp(vWLed, 0.0, 1.0));

    vec3 activeAccent = mix(uColorZ900, uColorTiger, uMorph);
    color += mix(uColorPaper, activeAccent, 0.5) * vHover * 0.65;
    float alpha = mix(0.92, 0.68, vInFlight * 0.5) + vHover * 0.12;

    gl_FragColor = vec4(min(color, vec3(0.99)), clamp(alpha * disc, 0.0, 1.0));
  }
`;

/* Faint structural wireframe/blueprint edge layer underneath at assembly >= 58% */
const WIRE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aTargetTiger;
  attribute float aRoleZ;
  attribute float aRoleT;
  attribute float aPartId;

  uniform float uMorph;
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
    vec3 pos = basePos + getPartOffset(aPartId) * explodeAmt;

    vWAccentZ = step(0.5, aRoleZ) * (1.0 - step(1.5, aRoleZ)) * (1.0 - m);
    vWAccentT = step(0.5, aRoleT) * (1.0 - step(1.5, aRoleT)) * m;
    vWLed = mix(step(1.5, aRoleZ), step(1.5, aRoleT), m);

    float wireVis = smoothstep(0.56, 0.78, uScrollAsm);
    float isFrame = step(2.5, aPartId) * (1.0 - step(3.5, aPartId));
    float baseVis = mix(0.10 * isFrame, 1.0, wireVis);

    float pulseCenter = mix(-1.6, 1.7, uLockPulse);
    float pulseMask = step(0.001, uLockPulse) * step(uLockPulse, 0.999);
    float pd = (basePos.x - pulseCenter) / 0.38;
    vLock = exp(-(pd * pd)) * pulseMask * isFrame;

    vAlpha = baseVis;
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
    vec3 color = uColorDots * 0.76;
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

const GUIDE_VERTEX_SHADER = /* glsl */ `
  attribute float aEndFlag;
  attribute float aPartId;

  varying float vEndFlag;
  varying float vOpacity;

  ${EXPLODE_GLSL_HELPERS}

  void main() {
    float explodeAmt = getPartExplodeAmount(aPartId);
    vec3 offset = getPartOffset(aPartId) * explodeAmt * aEndFlag;
    vec3 drift = vec3(
      sin(uTime * 0.62 + aPartId * 1.9) * 0.024,
      cos(uTime * 0.54 + aPartId * 2.3) * 0.030,
      sin(uTime * 0.46 + aPartId * 1.3) * 0.020
    ) * explodeAmt * aEndFlag * (1.0 - uReducedMotion);

    vEndFlag = aEndFlag;
    vOpacity = smoothstep(0.06, 0.42, explodeAmt);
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

  varying float vAlpha;

  void main() {
    vec3 p = position;
    float t = uTime * (1.0 - uReducedMotion * 0.95);
    p.y = mod(p.y + 3.4 + t * aSpeed * 0.16, 6.8) - 3.4;
    p.x += sin(t * 0.22 + aPhase * 6.28318) * 0.15 - uScrollVel * 0.12 * (1.0 - uReducedMotion);
    p.z += cos(t * 0.17 + aPhase * 9.123) * 0.10;

    float edgeFade = smoothstep(-3.4, -2.2, p.y) * (1.0 - smoothstep(2.2, 3.4, p.y));
    float pulse = 0.65 + 0.35 * sin(t * 0.8 + aPhase * 15.0);
    vAlpha = edgeFade * pulse * 0.20;

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * (8.5 / max(2.2, -mvPos.z)), 0.8, 2.4);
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

function smoothstepJS(edge0, edge1, x) {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Smooth piecewise 360° scroll orbit across all 6 portfolio sections */
function computeScrollOrbit(p, out) {
  // Yaw keyframes: Hero (-0.34) -> About (-0.90) -> Exp (+0.32) -> Projects (+2.58) -> Skills (+4.82) -> Contact (+5.94 ≡ -0.34)
  let yaw = -0.34;
  let pitch = 0.12;
  if (p < 0.15) {
    yaw = -0.34;
    pitch = 0.12;
  } else if (p < 0.35) {
    const t = smoothstepJS(0.15, 0.35, p);
    yaw = -0.34 + (-0.90 - -0.34) * t;
    pitch = 0.12 + 0.05 * t;
  } else if (p < 0.55) {
    const t = smoothstepJS(0.35, 0.55, p);
    yaw = -0.90 + (0.32 - -0.90) * t;
    pitch = 0.17 + 0.07 * t;
  } else if (p < 0.75) {
    const t = smoothstepJS(0.55, 0.75, p);
    yaw = 0.32 + (2.58 - 0.32) * t;
    pitch = 0.24 - 0.06 * t;
  } else if (p < 0.90) {
    const t = smoothstepJS(0.75, 0.90, p);
    yaw = 2.58 + (4.82 - 2.58) * t;
    pitch = 0.18 - 0.04 * t;
  } else {
    const t = smoothstepJS(0.90, 1.0, p);
    yaw = 4.82 + (5.94 - 4.82) * t;
    pitch = 0.14 - 0.04 * t;
  }
  out.yaw = yaw;
  out.pitch = pitch;
}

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

    this.introProgress = reducedMotion ? 1.0 : 0.0;
    this.isIntroRunning = false;
    this.introStartTime = 0;
    this.introDuration = 1.25;

    // Full-document scroll assembly (0.0 Hero -> 1.0 Contact)
    this.targetScrollAsm = reducedMotion ? 1.0 : 0.0;
    this.currentScrollAsm = reducedMotion ? 1.0 : 0.0;
    this.lastScrollY = window.scrollY || 0;
    this.scrollVel = 0.0;
    this.targetScrollVel = 0.0;
    this.springDisp = 0.0;
    this.springVel = 0.0;

    // Lock-in trellis pulse triggered once when crossing 90% full assembly
    this.lockPulseTriggered = false;
    this.lockPulseActive = false;
    this.lockPulseTime = 0.0;
    this.lockPulseDuration = 1.25;

    // Free manual 360° inspect mode state
    this.inspectMode = false;
    this.isDragging = false;
    this.dragLastX = 0;
    this.dragLastY = 0;
    this.dragYaw = -0.34;
    this.dragPitch = 0.12;
    this.dragVelYaw = 0;
    this.dragVelPitch = 0;
    this.currentYaw = -0.34;
    this.currentPitch = 0.12;
    this.orbitOut = { yaw: -0.34, pitch: 0.12 };

    this.paused = false;
    this.disposed = false;
    this.ambientTime = 0;
    this.realTime = 0;
    this.lastFrameTime = performance.now();

    // Pre-allocated scratch math objects (zero per-frame allocations)
    this.pointerNDC = new THREE.Vector2(0, 0);
    this.prevPointerNDC = new THREE.Vector2(0, 0);
    this.pointerActive = 0;
    this.targetPointerActive = 0;
    this.targetLightPos = new THREE.Vector3(0.4, 0.3, 1.4);
    this.currentLightPos = new THREE.Vector3(0.4, 0.3, 1.4);
    this.targetCursorLocal = new THREE.Vector3(0, 0, 0);
    this.currentCursorLocal = new THREE.Vector3(0, 0, 0);
    this.targetCursorDir = new THREE.Vector3(0, 0, 0);
    this.currentCursorDir = new THREE.Vector3(0, 0, 0);
    this.cursorHover = 0;
    this.lightPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.8);
    this.localPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.hitPoint = new THREE.Vector3();
    this.invMatrix = new THREE.Matrix4();
    this.localDirScratch = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();

    this.accentZ900 = new THREE.Color('#4dff4d');
    this.accentTiger = new THREE.Color('#d8a350');
    this.colorPaper = new THREE.Color('#f0e5c8');
    this.colorDots = new THREE.Color('#c9d4b8');
    this.activeAccent = new THREE.Color('#4dff4d');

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
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
    this.camera.position.set(0, 0.16, 9.4);

    this.sculptureGroup = new THREE.Group();
    this.sculptureGroup.rotation.order = 'YXZ';
    this.sculptureGroup.rotation.set(this.currentPitch, this.currentYaw, 0);
    this.scene.add(this.sculptureGroup);
  }

  _buildBikeAssembly() {
    const data = generateMotorcycleClouds();

    // 1. Main 66,000-dot structured motorcycle point cloud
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
      uCursorLocal: { value: this.currentCursorLocal },
      uCursorDir: { value: this.currentCursorDir },
      uCursorHover: { value: 0 },
      uLockPulse: { value: 0 },
      uScrollVel: { value: 0 },
      uSpringDisp: { value: 0 },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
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

    // 2. Flowing tumbling micro-parts layer (nuts, bolts, washers, chain links, plate, levers, mirrors, pegs, guards)
    const mp = data.microParts;
    const mpGeo = new THREE.BufferGeometry();
    mpGeo.setAttribute('position', new THREE.BufferAttribute(mp.localZ, 3));
    mpGeo.setAttribute('aLocalT', new THREE.BufferAttribute(mp.localT, 3));
    mpGeo.setAttribute('aCenterZ', new THREE.BufferAttribute(mp.centerZ, 3));
    mpGeo.setAttribute('aCenterT', new THREE.BufferAttribute(mp.centerT, 3));
    mpGeo.setAttribute('aScatter', new THREE.BufferAttribute(mp.scatter, 3));
    mpGeo.setAttribute('aAxis', new THREE.BufferAttribute(mp.axis, 3));
    mpGeo.setAttribute('aWin', new THREE.BufferAttribute(mp.win, 2));
    mpGeo.setAttribute('aRoleZ', new THREE.BufferAttribute(mp.roleZ, 1));
    mpGeo.setAttribute('aRoleT', new THREE.BufferAttribute(mp.roleT, 1));
    mpGeo.setAttribute('aSize', new THREE.BufferAttribute(mp.size, 1));
    mpGeo.setAttribute('aArc', new THREE.BufferAttribute(mp.arc, 1));
    mpGeo.setAttribute('aSeed', new THREE.BufferAttribute(mp.seed, 1));

    const mpMat = new THREE.ShaderMaterial({
      vertexShader: MICRO_VERTEX_SHADER,
      fragmentShader: MICRO_FRAGMENT_SHADER,
      uniforms: {
        uScrollAsm: this.bikeUniforms.uScrollAsm,
        uMorph: this.bikeUniforms.uMorph,
        uTime: this.bikeUniforms.uTime,
        uPixelRatio: this.bikeUniforms.uPixelRatio,
        uScaleAdjust: this.bikeUniforms.uScaleAdjust,
        uReducedMotion: this.bikeUniforms.uReducedMotion,
        uScrollVel: this.bikeUniforms.uScrollVel,
        uSpringDisp: this.bikeUniforms.uSpringDisp,
        uCursorLocal: this.bikeUniforms.uCursorLocal,
        uCursorDir: this.bikeUniforms.uCursorDir,
        uCursorHover: this.bikeUniforms.uCursorHover,
        uColorPaper: this.bikeUniforms.uColorPaper,
        uColorDots: this.bikeUniforms.uColorDots,
        uColorZ900: this.bikeUniforms.uColorZ900,
        uColorTiger: this.bikeUniforms.uColorTiger,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.microPoints = new THREE.Points(mpGeo, mpMat);
    this.microPoints.frustumCulled = false;
    this.sculptureGroup.add(this.microPoints);

    // 3. Structural blueprint wireframe edge layer (crisp readability at >= 58% assembly)
    const wfGeo = new THREE.BufferGeometry();
    wfGeo.setAttribute('position', new THREE.BufferAttribute(data.wireframe.posZ, 3));
    wfGeo.setAttribute('aTargetTiger', new THREE.BufferAttribute(data.wireframe.posT, 3));
    wfGeo.setAttribute('aRoleZ', new THREE.BufferAttribute(data.wireframe.roleZ, 1));
    wfGeo.setAttribute('aRoleT', new THREE.BufferAttribute(data.wireframe.roleT, 1));
    wfGeo.setAttribute('aPartId', new THREE.BufferAttribute(data.wireframe.partId, 1));

    const wireMat = new THREE.ShaderMaterial({
      vertexShader: WIRE_VERTEX_SHADER,
      fragmentShader: WIRE_FRAGMENT_SHADER,
      uniforms: {
        uScrollAsm: this.bikeUniforms.uScrollAsm,
        uTime: this.bikeUniforms.uTime,
        uReducedMotion: this.bikeUniforms.uReducedMotion,
        uPartOffsets: this.bikeUniforms.uPartOffsets,
        uPartWindows: this.bikeUniforms.uPartWindows,
        uMorph: this.bikeUniforms.uMorph,
        uLockPulse: this.bikeUniforms.uLockPulse,
        uColorPaper: this.bikeUniforms.uColorPaper,
        uColorDots: this.bikeUniforms.uColorDots,
        uColorZ900: this.bikeUniforms.uColorZ900,
        uColorTiger: this.bikeUniforms.uColorTiger,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.wireLines = new THREE.LineSegments(wfGeo, wireMat);
    this.wireLines.frustumCulled = false;
    this.sculptureGroup.add(this.wireLines);

    // 4. Exploded-view technical callout guide lines
    const guideGeo = new THREE.BufferGeometry();
    guideGeo.setAttribute('position', new THREE.BufferAttribute(data.guides.pos, 3));
    guideGeo.setAttribute('aEndFlag', new THREE.BufferAttribute(data.guides.endFlag, 1));
    guideGeo.setAttribute('aPartId', new THREE.BufferAttribute(data.guides.partId, 1));

    const guideMat = new THREE.ShaderMaterial({
      vertexShader: GUIDE_VERTEX_SHADER,
      fragmentShader: GUIDE_FRAGMENT_SHADER,
      uniforms: {
        uScrollAsm: this.bikeUniforms.uScrollAsm,
        uTime: this.bikeUniforms.uTime,
        uReducedMotion: this.bikeUniforms.uReducedMotion,
        uPartOffsets: this.bikeUniforms.uPartOffsets,
        uPartWindows: this.bikeUniforms.uPartWindows,
        uColorAccent: { value: this.activeAccent },
      },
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
      pos[i3] = (Math.random() - 0.5) * 12.6;
      pos[i3 + 1] = (Math.random() - 0.5) * 6.8;
      pos[i3 + 2] = (Math.random() - 0.5) * 6.2 - 0.6;
      phase[i] = Math.random();
      speed[i] = 0.5 + Math.random() * 1.1;
      size[i] = 0.7 + Math.random() * 1.3;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX_SHADER,
      fragmentShader: DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: this.bikeUniforms.uTime,
        uPixelRatio: this.bikeUniforms.uPixelRatio,
        uReducedMotion: this.bikeUniforms.uReducedMotion,
        uScrollVel: this.bikeUniforms.uScrollVel,
        uColorDust: this.bikeUniforms.uColorDots,
      },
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
    this._onPointerDown = (e) => this._handlePointerDown(e);
    this._onPointerUp = () => this._handlePointerUp();
    this._onDblClick = () => {
      if (this.inspectMode) this.resetOrbit();
    };
    this._onPointerLeave = () => {
      this.targetPointerActive = 0;
      this.targetCursorDir.set(0, 0, 0);
      this.isDragging = false;
      document.body.classList.remove('is-dragging-360');
    };
    this._onScroll = () => this._computeScrollTarget();
    this._onContextLost = (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.rafId);
    };

    window.addEventListener('resize', this._onResize, { passive: true });
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    window.addEventListener('dblclick', this._onDblClick, { passive: true });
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

    if (w < 540) {
      this.baseCamZ = 14.5;
      this.bikeUniforms.uScaleAdjust.value = 1.05;
    } else if (w < 900) {
      this.baseCamZ = 10.9;
      this.bikeUniforms.uScaleAdjust.value = 1.0;
    } else if (w < 1280) {
      this.baseCamZ = 10.1;
      this.bikeUniforms.uScaleAdjust.value = 1.05;
    } else {
      this.baseCamZ = 9.4;
      this.bikeUniforms.uScaleAdjust.value = 1.08;
    }

    this.camera.position.set(0, 0.16, this.baseCamZ);
    this.bikeUniforms.uPixelRatio.value = this.pixelRatio;
    this._computeScrollTarget();
  }

  _handlePointerDown(e) {
    if (!this.inspectMode) return;
    // Ignore clicks starting on interactive controls or links
    if (e.target?.closest?.('a, button, [role="button"], .floating-nav, .switcher')) return;
    this.isDragging = true;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
    this.dragVelYaw = 0;
    this.dragVelPitch = 0;
    document.body.classList.add('is-dragging-360');
  }

  _handlePointerUp() {
    if (!this.isDragging) return;
    this.isDragging = false;
    document.body.classList.remove('is-dragging-360');
  }

  _handlePointerMove(e) {
    // 1. Drag rotation inside 360° View mode
    if (this.inspectMode && this.isDragging) {
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      const sens = 0.0068;
      this.dragYaw += dx * sens;
      this.dragPitch = Math.max(-0.55, Math.min(1.05, this.dragPitch + dy * sens));
      this.dragVelYaw = dx * sens * 0.55;
      this.dragVelPitch = dy * sens * 0.55;
    }

    if (this.reducedMotion) return;

    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const nx = (e.clientX / w) * 2 - 1;
    const ny = -(e.clientY / h) * 2 + 1;

    this.prevPointerNDC.copy(this.pointerNDC);
    this.pointerNDC.set(nx, ny);
    this.targetPointerActive = 1.0;

    // World spotlight target
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    if (this.raycaster.ray.intersectPlane(this.lightPlane, this.hitPoint)) {
      this.targetLightPos.copy(this.hitPoint);
    }

    // Object-space hover point & velocity direction for tactile particle displacement!
    if (this.raycaster.ray.intersectPlane(this.localPlane, this.hitPoint)) {
      this.invMatrix.copy(this.sculptureGroup.matrixWorld).invert();
      this.targetCursorLocal.copy(this.hitPoint).applyMatrix4(this.invMatrix);
    }

    const vx = (this.pointerNDC.x - this.prevPointerNDC.x) * 8.0;
    const vy = (this.pointerNDC.y - this.prevPointerNDC.y) * 8.0;
    this.localDirScratch.set(
      Math.max(-1.4, Math.min(1.4, vx)),
      Math.max(-1.4, Math.min(1.4, vy)),
      0
    );
    this.targetCursorDir.copy(this.localDirScratch);
  }

  _computeScrollTarget() {
    const scrollY = window.scrollY || 0;
    const maxDocScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const rawProgress = Math.min(Math.max(scrollY / maxDocScroll, 0), 1);
    this.targetScrollAsm = this.reducedMotion ? 1.0 : rawProgress;

    const dy = scrollY - this.lastScrollY;
    this.lastScrollY = scrollY;
    if (Math.abs(dy) > 0.1) {
      this.targetScrollVel = Math.max(-1.8, Math.min(1.8, dy / 34));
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

  setInspectMode(enabled) {
    const next = Boolean(enabled);
    if (next === this.inspectMode) return;
    this.inspectMode = next;
    if (this.inspectMode) {
      // Seamlessly seed free drag angle from current scroll-synced angle (no jump!)
      this.dragYaw = this.currentYaw;
      this.dragPitch = this.currentPitch;
      this.dragVelYaw = 0;
      this.dragVelPitch = 0;
    } else {
      this.isDragging = false;
      document.body.classList.remove('is-dragging-360');
    }
  }

  resetOrbit() {
    computeScrollOrbit(this.currentScrollAsm, this.orbitOut);
    this.dragYaw = this.orbitOut.yaw;
    this.dragPitch = this.orbitOut.pitch;
    this.dragVelYaw = 0;
    this.dragVelPitch = 0;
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
    } else {
      this._computeScrollTarget();
    }
  }

  setPaused(paused) {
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

    // 1. Intro arc from loader ring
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

    // 2. Smooth full-document scroll assembly (0.0 Hero -> 1.0 Contact)
    const asmRate = 1.0 - Math.exp(-dt * 9.5);
    this.currentScrollAsm += (this.targetScrollAsm - this.currentScrollAsm) * asmRate;
    if (Math.abs(this.targetScrollAsm - this.currentScrollAsm) < 0.0004) {
      this.currentScrollAsm = this.targetScrollAsm;
    }
    this.bikeUniforms.uScrollAsm.value = this.currentScrollAsm;

    // 3. Emit crisp trellis lock-in pulse at 90% full assembly (re-arms on reverse scroll below 75%)
    if (this.currentScrollAsm >= 0.90 && !this.lockPulseTriggered && !this.reducedMotion) {
      this.lockPulseTriggered = true;
      this.lockPulseActive = true;
      this.lockPulseTime = this.realTime;
    } else if (this.currentScrollAsm < 0.75) {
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

    // 4. Scroll velocity & damped spring physics
    this.targetScrollVel *= Math.exp(-dt * 9.0);
    this.scrollVel += (this.targetScrollVel - this.scrollVel) * (1.0 - Math.exp(-dt * 15.0));
    this.bikeUniforms.uScrollVel.value = this.reducedMotion ? 0 : this.scrollVel;

    const force = (this.scrollVel * 0.9 - this.springDisp) * 140.0 - this.springVel * 15.0;
    this.springVel += force * dt;
    this.springDisp += this.springVel * dt;
    this.bikeUniforms.uSpringDisp.value = this.reducedMotion ? 0 : this.springDisp;

    // 5. Smooth bike morph Z900 <-> Tiger 900 at current scroll state
    if (Math.abs(this.currentMorph - this.targetMorph) > 0.0005) {
      const morphRate = 1.0 - Math.exp(-dt * 3.8);
      this.currentMorph += (this.targetMorph - this.currentMorph) * morphRate;
      this.bikeUniforms.uMorph.value = this.currentMorph;
    }
    this.activeAccent.copy(this.accentZ900).lerp(this.accentTiger, this.currentMorph);

    // 6. Camera subtle dolly-in as assembly progresses (stays generously framed for all sections!)
    const zoomAsm = Math.min(Math.max(this.currentScrollAsm / 0.85, 0), 1);
    const targetZ = this.baseCamZ * (1.08 - 0.22 * zoomAsm);
    this.camera.position.z += (targetZ - this.camera.position.z) * Math.min(1, dt * 6.0);

    // 7. Full 360° orbit: scroll-synced OR free drag with smooth inertia
    const idleYaw = this.reducedMotion || this.paused || this.inspectMode ? 0 : Math.sin(this.ambientTime * 0.30) * 0.030;
    const idlePitch = this.reducedMotion || this.paused || this.inspectMode ? 0 : Math.cos(this.ambientTime * 0.24) * 0.014;

    if (this.inspectMode) {
      if (!this.isDragging) {
        this.dragYaw += this.dragVelYaw;
        this.dragPitch = Math.max(-0.55, Math.min(1.05, this.dragPitch + this.dragVelPitch));
        const damping = Math.exp(-dt * 5.2);
        this.dragVelYaw *= damping;
        this.dragVelPitch *= damping;
      }
      const rotEase = 1.0 - Math.exp(-dt * 18.0);
      this.currentYaw += (this.dragYaw - this.currentYaw) * rotEase;
      this.currentPitch += (this.dragPitch - this.currentPitch) * rotEase;
    } else {
      computeScrollOrbit(this.currentScrollAsm, this.orbitOut);
      const nx = this.reducedMotion ? 0 : this.pointerNDC.x * 0.14;
      const ny = this.reducedMotion ? 0 : this.pointerNDC.y * 0.07;
      const rotEase = 1.0 - Math.exp(-dt * 6.5);
      this.currentYaw += ((this.orbitOut.yaw + idleYaw + nx) - this.currentYaw) * rotEase;
      this.currentPitch += ((this.orbitOut.pitch + idlePitch - ny) - this.currentPitch) * rotEase;
    }

    this.sculptureGroup.rotation.y = this.currentYaw;
    this.sculptureGroup.rotation.x = this.currentPitch;

    // 8. Responsive spotlight & tactile cursor hover reaction
    const lightRate = 1.0 - Math.exp(-dt * 24.0);
    this.currentLightPos.lerp(this.targetLightPos, lightRate);
    this.pointerActive += (this.targetPointerActive - this.pointerActive) * (1.0 - Math.exp(-dt * 14.0));
    this.bikeUniforms.uLightActive.value = this.reducedMotion ? 0 : this.pointerActive;

    const hoverRate = 1.0 - Math.exp(-dt * 18.0);
    this.currentCursorLocal.lerp(this.targetCursorLocal, hoverRate);
    this.currentCursorDir.lerp(this.targetCursorDir, 1.0 - Math.exp(-dt * 14.0));
    this.targetCursorDir.multiplyScalar(Math.exp(-dt * 10.0));
    this.cursorHover += (this.pointerActive - this.cursorHover) * (1.0 - Math.exp(-dt * 12.0));
    this.bikeUniforms.uCursorHover.value = this.reducedMotion ? 0 : this.cursorHover;

    this.bikeUniforms.uTime.value = this.ambientTime;

    if (this.onFrame) this.onFrame(dt, this.currentScrollAsm);
    if (this.onScrollProgress) this.onScrollProgress(this.currentScrollAsm);

    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    window.removeEventListener('dblclick', this._onDblClick);
    document.removeEventListener('pointerleave', this._onPointerLeave);
    window.removeEventListener('scroll', this._onScroll);
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);

    this.bikePoints.geometry.dispose();
    this.bikePoints.material.dispose();
    this.microPoints.geometry.dispose();
    this.microPoints.material.dispose();
    this.wireLines.geometry.dispose();
    this.wireLines.material.dispose();
    this.guideLines.geometry.dispose();
    this.guideLines.material.dispose();
    this.dustPoints.geometry.dispose();
    this.dustPoints.material.dispose();
    this.renderer.dispose();
  }
}

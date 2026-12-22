import * as THREE from 'three';
import { generateMotorcycleClouds } from './geometryGenerator.js';

const DUST_COUNT = 900;

const BIKE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aRingPos;
  attribute vec3 aTargetTiger;
  attribute float aRoleZ900;
  attribute float aRoleTiger;
  attribute float aSizeZ900;
  attribute float aSizeTiger;
  attribute float aSeed;

  uniform float uAssembly;
  uniform float uMorph;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uScaleAdjust;
  uniform vec3 uLightPos;
  uniform float uLightActive;
  uniform float uShineProgress;
  uniform float uReducedMotion;
  uniform float uScrollFade;

  varying float vWAccentZ;
  varying float vWAccentT;
  varying float vWLed;
  varying float vWDark;
  varying float vLightHit;
  varying float vShineHit;
  varying float vGlintHit;
  varying float vSeed;
  varying float vDepth;
  varying float vAlpha;

  float easeOutCubic(float t) {
    float f = 1.0 - t;
    return 1.0 - f * f * f;
  }

  float easeInOutCubic(float t) {
    float f = -2.0 * t + 2.0;
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - f * f * f * 0.5;
  }

  void main() {
    // Staggered smooth assembly from the 96-dot loader ring into the bike silhouette
    float delay = aSeed * 0.34;
    float localAsm = clamp((uAssembly - delay) / (1.0 - delay), 0.0, 1.0);
    float easedAsm = easeOutCubic(localAsm);

    // Subtle organic morph swirl when switching Z900 <-> Tiger 900
    float mDelay = aSeed * 0.16;
    float localMorph = clamp((uMorph - mDelay) / (1.0 - mDelay), 0.0, 1.0);
    if (uMorph < 0.001) localMorph = 0.0;
    if (uMorph > 0.999) localMorph = 1.0;
    float m = easeInOutCubic(localMorph);
    float swirlArc = sin(m * 3.14159265) * (1.0 - uReducedMotion);

    vec3 targetPos = mix(position, aTargetTiger, m);

    // Graceful outward arc during morph transition
    vec3 swirlOffset = vec3(
      sin(aSeed * 41.3 + uTime * 0.7) * 0.22,
      cos(aSeed * 27.9 + m * 3.14159) * 0.26,
      sin(aSeed * 19.7 + m * 4.2) * 0.38
    ) * swirlArc;
    targetPos += swirlOffset;

    // Arc forward from the circular loader ring into 3D space
    float arcLift = sin(easedAsm * 3.14159265) * (0.55 + aSeed * 0.65);
    vec3 arcPos = mix(aRingPos, targetPos, easedAsm);
    arcPos.z += arcLift;
    arcPos.y += sin(easedAsm * 3.14159265) * (aSeed - 0.5) * 0.32;

    // Subtle calm breathing motion once assembled
    float breath = sin(uTime * 1.15 + aSeed * 6.28318 + targetPos.x * 0.8) * 0.006 * easedAsm * (1.0 - uReducedMotion);
    arcPos.y += breath;

    vec4 mvPosition = modelViewMatrix * vec4(arcPos, 1.0);
    vec4 worldPos = modelMatrix * vec4(arcPos, 1.0);

    // Proximity illumination from soft cursor-following light sprite
    float lightDist = distance(worldPos.xyz, uLightPos);
    vLightHit = (1.0 - smoothstep(0.08, 1.45, lightDist)) * uLightActive * easedAsm;

    // Post-assembly diagonal shine band (sweeps once from bottom-left to top-right)
    float diag = arcPos.x * 0.68 + arcPos.y * 0.55;
    float shineCenter = mix(-2.8, 3.0, uShineProgress);
    float shineMask = step(0.001, uShineProgress) * step(uShineProgress, 0.999);
    float shineDist = (diag - shineCenter) / 0.26;
    vShineHit = exp(-(shineDist * shineDist)) * shineMask * easedAsm;

    // Periodic 4.2s colored glint sweep across signature parts
    float glintPhase = mod(uTime, 4.2) / 4.2;
    float glintCenter = mix(-2.5, 2.7, clamp(glintPhase / 0.55, 0.0, 1.0));
    float glintActive = smoothstep(0.0, 0.06, glintPhase) * (1.0 - smoothstep(0.50, 0.58, glintPhase));
    float glintDist = (diag - glintCenter) / 0.34;
    vGlintHit = exp(-(glintDist * glintDist)) * glintActive * easedAsm * (1.0 - uReducedMotion);

    // Exact per-bike role weights mixed cleanly by morph factor (zero mid-morph cross-talk)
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
    vSeed = aSeed;
    vDepth = clamp((-mvPosition.z - 2.6) / 6.2, 0.0, 1.0);

    float baseSize = mix(aSizeZ900, aSizeTiger, m);
    float asmSizeBoost = mix(1.25, 1.0, easedAsm);
    float lightBoost = 1.0 + vLightHit * 0.58 + vShineHit * 0.48 + vGlintHit * 0.22;

    float ptSize = baseSize * asmSizeBoost * lightBoost * uScaleAdjust * uPixelRatio * (11.8 / max(1.5, -mvPosition.z));
    gl_PointSize = clamp(ptSize, 1.0, 9.5);

    // Calm fade-in from ring + slight scroll fade below hero
    vAlpha = mix(0.62, 0.96, easedAsm) * mix(1.0, 0.16, uScrollFade);

    gl_Position = projectionMatrix * mvPosition;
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
  varying float vLightHit;
  varying float vShineHit;
  varying float vGlintHit;
  varying float vSeed;
  varying float vDepth;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    // Crisp core with very soft halo for premium dot-matrix precision
    float circle = 1.0 - smoothstep(0.14, 0.5, d);
    float core = 1.0 - smoothstep(0.0, 0.26, d);

    // Depth dimming for crisp 3D volume separation
    float depthShade = mix(1.12, 0.48, vDepth);

    vec3 color = uColorDots * depthShade;
    float alpha = 0.66 * depthShade;

    // Dark mechanical areas (tires, engine recesses) stay calmer yet clearly legible
    color = mix(color, uColorDots * 0.56 * depthShade, clamp(vWDark, 0.0, 1.0));
    alpha = mix(alpha, 0.48 * depthShade, clamp(vWDark, 0.0, 1.0));

    // Signature Kawasaki Z900 trellis/accents (#69b83d)
    vec3 zAccent = mix(uColorZ900 * 0.92, uColorZ900 * 1.42, core * 0.45 + vGlintHit * 0.85);
    color = mix(color, zAccent, clamp(vWAccentZ * 1.15, 0.0, 1.0));
    alpha = mix(alpha, 0.90 + vGlintHit * 0.15, clamp(vWAccentZ, 0.0, 1.0));

    // Signature Triumph Tiger 900 crash bars / beak / rack (#c9a25b)
    vec3 tAccent = mix(uColorTiger * 0.92, uColorTiger * 1.42, core * 0.45 + vGlintHit * 0.85);
    color = mix(color, tAccent, clamp(vWAccentT * 1.15, 0.0, 1.0));
    alpha = mix(alpha, 0.90 + vGlintHit * 0.15, clamp(vWAccentT, 0.0, 1.0));

    // LED DRLs / headlights / windscreen rally rim (#f0e5c8)
    color = mix(color, uColorPaper * 1.18, clamp(vWLed, 0.0, 1.0));
    alpha = mix(alpha, 0.98, clamp(vWLed, 0.0, 1.0));

    // Subtle colored glint wash across signature edges every 4.2s
    vec3 activeAccent = mix(uColorZ900, uColorTiger, uMorph);
    float sigMask = clamp(vWAccentZ + vWAccentT, 0.0, 1.0);
    color += activeAccent * vGlintHit * sigMask * 0.95;
    color += activeAccent * vGlintHit * (1.0 - sigMask) * 0.08;

    // Cursor light sprite illumination
    color += mix(uColorPaper, activeAccent, 0.32) * vLightHit * 0.82;
    alpha += vLightHit * 0.34;

    // Diagonal shine sweep after assembly
    color += uColorPaper * vShineHit * 0.88;
    alpha += vShineHit * 0.28;

    // Very calm organic micro-twinkle
    float twinkle = 0.94 + 0.06 * sin(uTime * 1.7 + vSeed * 57.3) * (1.0 - uReducedMotion);
    color *= twinkle;

    gl_FragColor = vec4(color, clamp(alpha * vAlpha * circle, 0.0, 1.0));
  }
`;

const DUST_VERTEX_SHADER = /* glsl */ `
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSize;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uReducedMotion;
  uniform float uScrollFade;

  varying float vAlpha;

  void main() {
    vec3 p = position;
    float t = uTime * (1.0 - uReducedMotion * 0.95);

    // Gentle upward drift with wrap
    p.y = mod(p.y + 3.2 + t * aSpeed * 0.22, 6.4) - 3.2;
    p.x += sin(t * 0.24 + aPhase * 6.28318) * 0.16;
    p.z += cos(t * 0.19 + aPhase * 9.123) * 0.12;

    float edgeFade = smoothstep(-3.2, -2.1, p.y) * (1.0 - smoothstep(2.0, 3.2, p.y));
    float pulse = 0.65 + 0.35 * sin(t * 0.9 + aPhase * 15.0);
    vAlpha = edgeFade * pulse * 0.34 * mix(1.0, 0.35, uScrollFade);

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * (9.0 / max(2.0, -mvPos.z)), 0.8, 3.2);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorDust;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float glow = 1.0 - smoothstep(0.06, 0.5, d);
    gl_FragColor = vec4(uColorDust, glow * vAlpha);
  }
`;

/** Create a soft radial gradient sprite texture for the WebGL light cursor */
function createLightSpriteTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(240, 229, 200, 0.92)');
  g.addColorStop(0.18, 'rgba(240, 229, 200, 0.44)');
  g.addColorStop(0.45, 'rgba(105, 184, 61, 0.14)');
  g.addColorStop(1.0, 'rgba(11, 13, 11, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class PointCloudScene {
  constructor(canvas, { reducedMotion = false, onReady = () => {} } = {}) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.onReady = onReady;

    this.mode = 'z900';
    this.targetMorph = 0.0;
    this.currentMorph = 0.0;

    this.isAssembling = false;
    this.assemblyProgress = reducedMotion ? 1.0 : 0.0;
    this.assemblyStartTime = 0;
    this.assemblyDuration = 2.05;

    this.shineTriggered = reducedMotion;
    this.shineActive = false;
    this.shineStartTime = 0;
    this.shineDuration = 1.35;

    this.paused = false;
    this.disposed = false;
    this.elapsedTime = 0;
    this.lastFrameTime = performance.now();
    this.scrollFade = 0;

    // Pointer tracking
    this.pointerNDC = new THREE.Vector2(0, 0);
    this.targetLightPos = new THREE.Vector3(0.4, 0.3, 1.3);
    this.currentLightPos = new THREE.Vector3(0.4, 0.3, 1.3);
    this.pointerActive = 0;
    this.targetPointerActive = 0;
    this.targetRotX = 0.09;
    this.targetRotY = -0.34;

    this.accentZ900 = new THREE.Color('#69b83d');
    this.accentTiger = new THREE.Color('#c9a25b');
    this.colorPaper = new THREE.Color('#f0e5c8');
    this.colorDots = new THREE.Color('#c9d4b8');
    this.spriteColor = new THREE.Color();

    this._initRenderer();
    this._initScene();
    this._buildBikeCloud();
    this._buildDust();
    this._buildLightSprite();
    this._bindEvents();
    this._handleResize();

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
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
    this.camera.position.set(0, 0.18, 6.2);

    this.sculptureGroup = new THREE.Group();
    this.sculptureGroup.rotation.set(this.targetRotX, this.targetRotY, 0);
    this.scene.add(this.sculptureGroup);

    this.raycaster = new THREE.Raycaster();
    this.lightPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.95);
    this.hitPoint = new THREE.Vector3();
  }

  _buildBikeCloud() {
    const data = generateMotorcycleClouds();

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.z900Pos, 3));
    geo.setAttribute('aTargetTiger', new THREE.BufferAttribute(data.tigerPos, 3));
    geo.setAttribute('aRingPos', new THREE.BufferAttribute(data.ringPos, 3));
    geo.setAttribute('aRoleZ900', new THREE.BufferAttribute(data.z900Role, 1));
    geo.setAttribute('aRoleTiger', new THREE.BufferAttribute(data.tigerRole, 1));
    geo.setAttribute('aSizeZ900', new THREE.BufferAttribute(data.z900Size, 1));
    geo.setAttribute('aSizeTiger', new THREE.BufferAttribute(data.tigerSize, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(data.seed, 1));

    this.bikeUniforms = {
      uAssembly: { value: this.assemblyProgress },
      uMorph: { value: this.currentMorph },
      uTime: { value: 0 },
      uPixelRatio: { value: this.pixelRatio },
      uScaleAdjust: { value: 1.0 },
      uLightPos: { value: this.currentLightPos },
      uLightActive: { value: 0 },
      uShineProgress: { value: 0 },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
      uScrollFade: { value: 0 },
      uColorPaper: { value: this.colorPaper },
      uColorDots: { value: this.colorDots },
      uColorZ900: { value: this.accentZ900 },
      uColorTiger: { value: this.accentTiger },
    };

    const mat = new THREE.ShaderMaterial({
      vertexShader: BIKE_VERTEX_SHADER,
      fragmentShader: BIKE_FRAGMENT_SHADER,
      uniforms: this.bikeUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.bikePoints = new THREE.Points(geo, mat);
    this.bikePoints.frustumCulled = false;
    this.sculptureGroup.add(this.bikePoints);
  }

  _buildDust() {
    const pos = new Float32Array(DUST_COUNT * 3);
    const phase = new Float32Array(DUST_COUNT);
    const speed = new Float32Array(DUST_COUNT);
    const size = new Float32Array(DUST_COUNT);

    for (let i = 0; i < DUST_COUNT; i++) {
      const i3 = i * 3;
      pos[i3] = (Math.random() - 0.5) * 11.5;
      pos[i3 + 1] = (Math.random() - 0.5) * 6.4;
      pos[i3 + 2] = (Math.random() - 0.5) * 6.0 - 0.5;
      phase[i] = Math.random();
      speed[i] = 0.55 + Math.random() * 1.15;
      size[i] = 0.75 + Math.random() * 1.6;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));

    this.dustUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: this.pixelRatio },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
      uScrollFade: { value: 0 },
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

  _buildLightSprite() {
    this.lightTexture = createLightSpriteTexture();
    this.lightMaterial = new THREE.SpriteMaterial({
      map: this.lightTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: this.colorPaper,
    });
    this.lightSprite = new THREE.Sprite(this.lightMaterial);
    this.lightSprite.scale.set(1.45, 1.45, 1);
    this.lightSprite.position.copy(this.currentLightPos);
    this.scene.add(this.lightSprite);
  }

  _bindEvents() {
    this._onResize = () => this._handleResize();
    this._onPointerMove = (e) => this._handlePointerMove(e);
    this._onPointerLeave = () => {
      this.targetPointerActive = 0;
      this.targetRotX = 0.09;
      this.targetRotY = -0.34;
    };
    this._onScroll = () => this._handleScroll();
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

    // Thoughtful camera framing so motorcycle sits centered with clean breathing room beside hero text
    if (w < 540) {
      this.camera.position.set(0, 0.14, 13.4);
      this.sculptureGroup.position.set(0, -0.05, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.05;
    } else if (w < 900) {
      this.camera.position.set(0, 0.16, 8.6);
      this.sculptureGroup.position.set(0, -0.05, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.0;
    } else if (w < 1280) {
      this.camera.position.set(0, 0.18, 7.9);
      this.sculptureGroup.position.set(0, -0.08, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.06;
    } else {
      this.camera.position.set(0, 0.20, 7.45);
      this.sculptureGroup.position.set(0, -0.08, 0);
      this.bikeUniforms.uScaleAdjust.value = 1.12;
    }

    this.bikeUniforms.uPixelRatio.value = this.pixelRatio;
    this.dustUniforms.uPixelRatio.value = this.pixelRatio;
  }

  _handlePointerMove(e) {
    if (this.reducedMotion) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const nx = (e.clientX / w) * 2 - 1;
    const ny = -(e.clientY / h) * 2 + 1;
    this.pointerNDC.set(nx, ny);

    // Only show strong light sprite when near hero viewport
    const nearHero = window.scrollY < h * 0.95;
    this.targetPointerActive = nearHero ? 1.0 : 0.0;

    // Gentle tilt toward cursor
    this.targetRotY = -0.34 + nx * 0.24;
    this.targetRotX = 0.09 - ny * 0.12;

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    if (this.raycaster.ray.intersectPlane(this.lightPlane, this.hitPoint)) {
      this.targetLightPos.copy(this.hitPoint);
    }
  }

  _handleScroll() {
    const h = window.innerHeight || 1;
    const progress = Math.min(Math.max(window.scrollY / (h * 0.82), 0), 1);
    this.scrollFade = progress;
    if (progress > 0.72) {
      this.targetPointerActive = 0;
    }
  }

  startAssembly() {
    if (this.reducedMotion) {
      this.assemblyProgress = 1.0;
      this.bikeUniforms.uAssembly.value = 1.0;
      this.isAssembling = false;
      this.shineTriggered = true;
      return;
    }
    this.isAssembling = true;
    this.assemblyStartTime = this.elapsedTime;
    this.assemblyProgress = 0.0;
    this.shineTriggered = false;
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
    this.dustUniforms.uReducedMotion.value = this.reducedMotion ? 1.0 : 0.0;
    if (this.reducedMotion) {
      this.assemblyProgress = 1.0;
      this.bikeUniforms.uAssembly.value = 1.0;
      this.currentMorph = this.targetMorph;
      this.bikeUniforms.uMorph.value = this.currentMorph;
      this.targetPointerActive = 0;
      this.sculptureGroup.rotation.set(0.09, -0.34, 0);
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (!this.paused) {
      this.lastFrameTime = performance.now();
    }
  }

  _animate = (now) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this._animate);

    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;

    if (!this.paused) {
      this.elapsedTime += dt;
    }

    // Assembly arc animation
    if (this.isAssembling) {
      const t = (this.elapsedTime - this.assemblyStartTime) / this.assemblyDuration;
      if (t >= 1.0) {
        this.assemblyProgress = 1.0;
        this.isAssembling = false;
        if (!this.shineTriggered && !this.reducedMotion) {
          this.shineTriggered = true;
          this.shineActive = true;
          this.shineStartTime = this.elapsedTime;
        }
      } else {
        this.assemblyProgress = Math.max(0, t);
      }
      this.bikeUniforms.uAssembly.value = this.assemblyProgress;
    }

    // Post-assembly diagonal shine sweep (once)
    if (this.shineActive && !this.reducedMotion) {
      const st = (this.elapsedTime - this.shineStartTime) / this.shineDuration;
      if (st <= 1.0) {
        this.bikeUniforms.uShineProgress.value = st;
      } else {
        this.bikeUniforms.uShineProgress.value = 0.0;
        this.shineActive = false;
      }
    }

    // Smooth morph Z900 <-> Tiger 900
    if (Math.abs(this.currentMorph - this.targetMorph) > 0.0005) {
      if (this.reducedMotion) {
        this.currentMorph = this.targetMorph;
      } else {
        const morphRate = 1.0 - Math.exp(-dt * 2.35);
        this.currentMorph += (this.targetMorph - this.currentMorph) * morphRate;
      }
      this.bikeUniforms.uMorph.value = this.currentMorph;
    }

    // Smooth scroll fade
    const curFade = this.bikeUniforms.uScrollFade.value;
    const nextFade = curFade + (this.scrollFade - curFade) * Math.min(1, dt * 8);
    this.bikeUniforms.uScrollFade.value = nextFade;
    this.dustUniforms.uScrollFade.value = nextFade;

    // Gentle idle drift + cursor tilt
    const idleYaw = this.reducedMotion || this.paused ? 0 : Math.sin(this.elapsedTime * 0.28) * 0.045;
    const idlePitch = this.reducedMotion || this.paused ? 0 : Math.cos(this.elapsedTime * 0.22) * 0.018;
    const rotEase = Math.min(1, dt * 3.6);
    this.sculptureGroup.rotation.y += ((this.targetRotY + idleYaw) - this.sculptureGroup.rotation.y) * rotEase;
    this.sculptureGroup.rotation.x += ((this.targetRotX + idlePitch) - this.sculptureGroup.rotation.x) * rotEase;

    // Cursor-following light sprite
    const lightEase = Math.min(1, dt * 7.5);
    this.currentLightPos.lerp(this.targetLightPos, lightEase);
    this.pointerActive += (this.targetPointerActive - this.pointerActive) * Math.min(1, dt * 6);
    this.bikeUniforms.uLightActive.value = this.reducedMotion ? 0 : this.pointerActive * this.assemblyProgress;

    this.lightSprite.position.copy(this.currentLightPos);
    this.spriteColor.copy(this.colorPaper).lerp(
      this.currentMorph > 0.5 ? this.accentTiger : this.accentZ900,
      0.24
    );
    this.lightMaterial.color.copy(this.spriteColor);
    this.lightMaterial.opacity = this.reducedMotion ? 0 : this.pointerActive * this.assemblyProgress * 0.72 * (1 - nextFade);

    // Uniforms update
    this.bikeUniforms.uTime.value = this.elapsedTime;
    this.dustUniforms.uTime.value = this.elapsedTime;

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
    this.dustPoints.geometry.dispose();
    this.dustPoints.material.dispose();
    this.lightTexture.dispose();
    this.lightMaterial.dispose();
    this.renderer.dispose();
  }
}

import { PointCloudScene } from './webgl/pointCloudScene.js';

// Always open on the Hero landing page (never restore stale scroll position)
if ('scrollRestoration' in history) {
  history.scrollRestoration = 'manual';
}

function forceScrollTop() {
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  document.querySelectorAll('.floating-nav .nav-link').forEach((l) => l.classList.remove('is-active'));
}

if (window.location.hash && window.location.hash !== '#hero') {
  history.replaceState(null, '', window.location.pathname + window.location.search);
}
forceScrollTop();

const MAX_SPEED = 299;
const GAUGE_ARC_LEN = 518.36; // 270° of r=110 circle
const BIKE_SPECS = {
  z900: 'Kawasaki Z900 • Exposed Trellis • 948cc',
  tiger: 'Triumph Tiger 900 • Rally Beak & Crash Bars • 888cc',
};

const CONTACT_EMAIL = 'sidagamnikhilprasanth@gmail.com';
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
let reducedMotion = motionQuery.matches;

/** Build fine radial ticks (0–12k RPM with redline zone) for the 270° instrument cluster */
function buildSpeedometerTicks(group) {
  if (!group) return { ticks: [], labels: [] };
  const ns = 'http://www.w3.org/2000/svg';
  const cx = 160;
  const cy = 160;
  const totalTicks = 48; // 0..12 in 0.25 increments
  const ticks = [];
  const labels = [];

  for (let i = 0; i <= totalTicks; i++) {
    const t = i / totalTicks;
    const deg = -135 + t * 270;
    const rad = (deg * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const isMajor = i % 4 === 0;
    const isMid = i % 2 === 0;
    const isRedline = t >= 0.82;

    const rOut = 136;
    const rIn = isMajor ? 120 : (isMid ? 125 : 129);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', (cx + sin * rIn).toFixed(2));
    line.setAttribute('y1', (cy - cos * rIn).toFixed(2));
    line.setAttribute('x2', (cx + sin * rOut).toFixed(2));
    line.setAttribute('y2', (cy - cos * rOut).toFixed(2));
    line.setAttribute('stroke-width', isMajor ? '2.4' : (isMid ? '1.4' : '1'));
    line.setAttribute('class', `speedo-tick${isRedline ? ' is-redline' : ''}`);
    group.appendChild(line);
    ticks.push({ el: line, t });

    if (isMajor && i % 8 === 0) {
      const rTxt = 100;
      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', (cx + sin * rTxt).toFixed(2));
      txt.setAttribute('y', (cy - cos * rTxt).toFixed(2));
      txt.setAttribute('class', `speedo-rpm-num${isRedline ? ' is-redline' : ''}`);
      txt.textContent = String(i / 4);
      group.appendChild(txt);
      labels.push({ el: txt, t });
    }
  }
  return { ticks, labels };
}

/** Lightweight zero-lag GPU-composited custom cursor (runs inside unified rAF loop) */
function createCustomCursor() {
  const dot = document.getElementById('cursor-dot');
  const ring = document.getElementById('cursor-ring');
  const enabled = () => !reducedMotion && finePointerQuery.matches;

  let active = false;
  let visible = false;
  let hover = false;
  let targetX = -100;
  let targetY = -100;
  let ringX = -100;
  let ringY = -100;
  let ringScale = 1;
  let targetScale = 1;

  const syncClass = () => {
    const shouldEnable = enabled();
    if (shouldEnable !== active) {
      active = shouldEnable;
      document.body.classList.toggle('has-custom-cursor', active);
      if (!active) {
        visible = false;
        document.body.classList.remove('cursor-visible', 'cursor-hover');
      }
    }
  };

  const onPointerMove = (e) => {
    if (!active) return;
    targetX = e.clientX;
    targetY = e.clientY;

    // Instant 1:1 tiny center dot (lerp = 1.0, zero lag!)
    if (dot) {
      dot.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
    }

    if (!visible) {
      visible = true;
      ringX = targetX;
      ringY = targetY;
      document.body.classList.add('cursor-visible');
    }

    const hit = e.target?.closest?.('a, button, [role="button"]');
    const nextHover = Boolean(hit);
    if (nextHover !== hover) {
      hover = nextHover;
      targetScale = hover ? 1.65 : 1.0;
      document.body.classList.toggle('cursor-hover', hover);
    }
  };

  const onPointerLeave = () => {
    visible = false;
    document.body.classList.remove('cursor-visible', 'cursor-hover');
  };

  syncClass();
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerleave', onPointerLeave, { passive: true });
  finePointerQuery.addEventListener('change', syncClass);

  // Called once per frame inside PointCloudScene's unified rAF loop
  return {
    syncClass,
    update(dt) {
      if (!active || !visible || !ring) return;
      // Fast, razor-snappy ring follow (lerp ~ 0.40 at 60Hz, frame-rate independent)
      const alpha = 1 - Math.pow(1 - 0.40, dt * 60);
      ringX += (targetX - ringX) * alpha;
      ringY += (targetY - ringY) * alpha;
      ringScale += (targetScale - ringScale) * alpha;
      ring.style.transform = `translate3d(${ringX.toFixed(2)}px, ${ringY.toFixed(2)}px, 0) scale(${ringScale.toFixed(3)})`;
    },
  };
}

/** Crisp toast notification helper */
function createToast() {
  const el = document.getElementById('toast');
  let timer = null;
  return (message) => {
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(timer);
    timer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 2200);
  };
}

/** Animate scroll reveal sections cleanly (never stuck invisible) */
function initScrollReveals() {
  const sections = document.querySelectorAll('.reveal');
  if (reducedMotion || !('IntersectionObserver' in window)) {
    sections.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
  );

  sections.forEach((el) => observer.observe(el));
}

/** Highlight active link inside floating navigation pill */
function initActiveNav() {
  const links = Array.from(document.querySelectorAll('.floating-nav .nav-link'));
  const targets = links
    .map((link) => {
      const id = link.getAttribute('href')?.slice(1);
      return id ? { link, el: document.getElementById(id) } : null;
    })
    .filter(Boolean);

  if (!targets.length || !('IntersectionObserver' in window)) return;

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((l) => l.classList.remove('is-active'));
        const hit = targets.find((t) => t.el === entry.target);
        hit?.link.classList.add('is-active');
      });
    },
    { threshold: 0.25, rootMargin: '-15% 0px -55% 0px' }
  );

  targets.forEach((t) => observer.observe(t.el));
}

/** One-click copy-to-clipboard with crisp toast feedback */
function initCopyEmail(showToast) {
  const btn = document.getElementById('copy-email');
  if (!btn) return;

  let resetTimer = null;
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      btn.textContent = 'Copied';
      showToast('Copied sidagamnikhilprasanth@gmail.com');
    } catch {
      btn.textContent = 'Copied';
      showToast(CONTACT_EMAIL);
    }
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      btn.textContent = 'Copy';
    }, 1800);
  });
}

function boot() {
  const canvas = document.getElementById('scene-canvas');
  const loader = document.getElementById('loader');
  const ticksGroup = document.getElementById('speedo-ticks');
  const arcFillEl = document.getElementById('speedo-arc-fill');
  const needleEl = document.getElementById('speedo-needle');
  const counterEl = document.getElementById('loader-counter');
  const gearEl = document.getElementById('speedo-gear');
  const statusEl = document.getElementById('speedo-status');
  const specTextEl = document.getElementById('hero-spec-text');
  const hintTextEl = document.getElementById('hero-hint-text');
  const asmPhaseEl = document.getElementById('asm-phase');
  const asmFillEl = document.getElementById('asm-fill');
  const asmPctEl = document.getElementById('asm-pct');
  const btnZ900 = document.getElementById('btn-z900');
  const btnTiger = document.getElementById('btn-tiger');
  const orbitBtn = document.getElementById('btn-360-toggle');
  const motionBtn = document.getElementById('btn-motion-toggle');
  const motionLabel = document.getElementById('motion-label');

  document.documentElement.classList.add('is-loading');
  document.body.classList.add('is-loading');
  const gauge = buildSpeedometerTicks(ticksGroup);
  const cursor = createCustomCursor();
  const showToast = createToast();

  let scene = null;
  let sceneReady = false;
  let isPaused = false;
  let isInspect360 = false;
  let currentBike = 'z900';
  let lastPct = -1;
  let lastPhase = '';

  const updateAssemblyUI = (progress) => {
    const pct = Math.round(progress * 100);
    if (asmFillEl) {
      asmFillEl.style.transform = `scaleX(${Math.max(0, Math.min(1, progress)).toFixed(4)})`;
    }
    if (pct !== lastPct) {
      lastPct = pct;
      if (asmPctEl) asmPctEl.textContent = `${String(pct).padStart(2, '0')}%`;
    }
    const phase = progress < 0.15
      ? 'Exploded View'
      : progress < 0.35
        ? 'Frame & Engine'
        : progress < 0.55
          ? 'Tank & Tail'
          : progress < 0.75
            ? 'Chassis & Wheels'
            : progress < 0.90
              ? 'Micro-Parts'
              : currentBike === 'tiger' ? 'Locked • 888cc' : 'Locked • 948cc';
    if (phase !== lastPhase) {
      lastPhase = phase;
      if (asmPhaseEl) asmPhaseEl.textContent = phase;
    }
  };

  // Initialize WebGL point cloud scene with single unified rAF loop
  try {
    scene = new PointCloudScene(canvas, {
      reducedMotion,
      onReady: () => {
        sceneReady = true;
      },
      onFrame: (dt) => {
        cursor.update(dt);
      },
      onScrollProgress: updateAssemblyUI,
    });
  } catch (err) {
    console.warn('WebGL initialization unavailable:', err);
    sceneReady = true;
  }

  // Update hint copy for 360° inspect, reduced motion, or touch pointers
  const updateHintCopy = () => {
    if (!hintTextEl) return;
    if (isInspect360) {
      hintTextEl.textContent = 'Drag to rotate 360° • Double-click to reset';
    } else if (reducedMotion) {
      hintTextEl.textContent = 'Reduced motion active';
    } else if (window.matchMedia('(pointer: coarse)').matches) {
      hintTextEl.textContent = 'Scroll to assemble';
    } else {
      hintTextEl.textContent = 'Move the light';
    }
  };
  updateHintCopy();

  // Switcher pill wiring (morphs cleanly at CURRENT scroll state)
  const selectBike = (mode) => {
    const next = mode === 'tiger' ? 'tiger' : 'z900';
    currentBike = next;
    lastPhase = '';
    document.documentElement.dataset.mode = next;
    btnZ900.classList.toggle('is-active', next === 'z900');
    btnZ900.setAttribute('aria-pressed', String(next === 'z900'));
    btnTiger.classList.toggle('is-active', next === 'tiger');
    btnTiger.setAttribute('aria-pressed', String(next === 'tiger'));
    if (specTextEl) specTextEl.textContent = BIKE_SPECS[next];
    scene?.setMode(next);
  };

  btnZ900.addEventListener('click', () => selectBike('z900'));
  btnTiger.addEventListener('click', () => selectBike('tiger'));

  // Free manual 360° View toggle pill
  orbitBtn?.addEventListener('click', () => {
    isInspect360 = !isInspect360;
    orbitBtn.classList.toggle('is-active', isInspect360);
    orbitBtn.setAttribute('aria-pressed', String(isInspect360));
    document.body.classList.toggle('is-inspect-360', isInspect360);
    scene?.setInspectMode(isInspect360);
    updateHintCopy();
  });

  // Accessible pause / resume control — toggles ambient motion ONLY
  motionBtn?.addEventListener('click', () => {
    isPaused = !isPaused;
    motionBtn.classList.toggle('is-paused', isPaused);
    motionBtn.setAttribute('aria-label', isPaused ? 'Resume ambient 3D motion' : 'Pause ambient 3D motion');
    if (motionLabel) motionLabel.textContent = isPaused ? 'Play' : 'Pause';
    scene?.setPaused(isPaused);
  });

  // React to live OS reduced-motion preference changes
  const onMotionChange = (e) => {
    reducedMotion = e.matches;
    scene?.setReducedMotion(reducedMotion);
    cursor.syncClass();
    updateHintCopy();
    if (reducedMotion) {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
    }
  };
  motionQuery.addEventListener('change', onMotionChange);

  initScrollReveals();
  initActiveNav();
  initCopyEmail(showToast);

  // Enforce landing-page top position across initial boot, load, and bfcache restore
  forceScrollTop();
  window.addEventListener('pageshow', (e) => {
    if (e.persisted || window.scrollY > 0) {
      forceScrollTop();
      scene?._computeScrollTarget?.();
    }
  });
  window.addEventListener('load', () => {
    if (!window.location.hash || window.location.hash === '#hero') {
      forceScrollTop();
      scene?._computeScrollTarget?.();
    }
  }, { once: true });

  // Helper to update needle, sweeping arc, digital speed (0–299 KM/H), ticks & redline state
  const applyGaugeProgress = (p) => {
    const clamped = Math.max(0, Math.min(1, p));
    const deg = -135 + clamped * 270;
    if (needleEl) needleEl.style.transform = `rotate(${deg.toFixed(2)}deg)`;
    if (arcFillEl) arcFillEl.setAttribute('stroke-dashoffset', (GAUGE_ARC_LEN * (1 - Math.min(clamped, 0.82))).toFixed(2));
    if (counterEl) counterEl.textContent = String(Math.round(clamped * MAX_SPEED));
    loader.classList.toggle('is-redline', clamped >= 0.82);

    for (let i = 0; i < gauge.ticks.length; i++) {
      gauge.ticks[i].el.classList.toggle('is-lit', gauge.ticks[i].t <= clamped + 0.005);
    }
    for (let i = 0; i < gauge.labels.length; i++) {
      gauge.labels[i].el.classList.toggle('is-lit', gauge.labels[i].t <= clamped + 0.005);
    }
  };

  // Finish loader: brief crisp peak pulse at 299 KM/H & Gear N -> 1, then unlock strictly at scrollY = 0
  const finishLoader = () => {
    applyGaugeProgress(1.0);
    if (gearEl) {
      gearEl.textContent = '1';
      gearEl.classList.add('is-ready');
    }
    if (statusEl) statusEl.textContent = 'SYSTEM READY';
    loader.classList.add('is-peak');
    forceScrollTop();

    const release = () => {
      loader.classList.add('is-done');
      document.documentElement.classList.remove('is-loading');
      document.body.classList.remove('is-loading');
      forceScrollTop();
      scene?._computeScrollTarget?.();
      scene?.startAssembly();
    };

    if (reducedMotion) {
      release();
    } else {
      setTimeout(release, 280);
    }
  };

  if (reducedMotion) {
    finishLoader();
  } else {
    const duration = 1450;
    const start = performance.now();

    const tick = (now) => {
      const raw = Math.min((now - start) / duration, 1);
      // Tactile throttle acceleration curve from 0 -> 299 KM/H
      const eased = 1 - Math.pow(1 - raw, 2.65);
      applyGaugeProgress(eased);

      if (raw < 1 || !sceneReady) {
        requestAnimationFrame(tick);
      } else {
        finishLoader();
      }
    };

    requestAnimationFrame(tick);
  }
}

boot();

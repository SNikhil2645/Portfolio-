import { PointCloudScene } from './webgl/pointCloudScene.js';

const RING_DOTS = 96;
const BIKE_SPECS = {
  z900: 'Kawasaki Z900 • Exposed Trellis • 948cc',
  tiger: 'Triumph Tiger 900 • Rally Beak & Crash Bars • 888cc',
};

const CONTACT_EMAIL = 'sidagamnikhilprasanth@gmail.com';
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
let reducedMotion = motionQuery.matches;

/** Build the centered 96-dot circular SVG loader ring */
function buildLoaderRing(svg) {
  const ns = 'http://www.w3.org/2000/svg';
  const cx = 120;
  const cy = 120;
  const radius = 104;
  const circles = [];

  for (let i = 0; i < RING_DOTS; i++) {
    const angle = (i / RING_DOTS) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', x.toFixed(2));
    dot.setAttribute('cy', y.toFixed(2));
    dot.setAttribute('r', i % 8 === 0 ? '2.35' : '1.45');
    svg.appendChild(dot);
    circles.push(dot);
  }
  return circles;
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
  const ringSvg = document.getElementById('loader-ring');
  const counterEl = document.getElementById('loader-counter');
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

  document.body.classList.add('is-loading');
  const ringDots = buildLoaderRing(ringSvg);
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

  // Finish loader & launch 66,000-dot exploded-view intro
  const finishLoader = () => {
    counterEl.textContent = '100';
    ringDots.forEach((d, idx) => {
      d.classList.add('is-lit');
      if (idx % 12 === 0) d.classList.add('is-accent');
    });

    loader.classList.add('is-done');
    document.body.classList.remove('is-loading');
    scene?.startAssembly();
  };

  if (reducedMotion) {
    finishLoader();
  } else {
    const duration = 1120;
    const start = performance.now();

    const tick = (now) => {
      const raw = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - raw, 2.4);
      const pct = Math.min(100, Math.round(eased * 100));
      counterEl.textContent = String(pct).padStart(3, '0');

      const litCount = Math.floor(eased * RING_DOTS);
      for (let i = 0; i < litCount; i++) {
        ringDots[i].classList.add('is-lit');
        if (i === litCount - 1 || i % 16 === 0) {
          ringDots[i].classList.add('is-accent');
        }
      }

      if (raw < 1 || !sceneReady) {
        requestAnimationFrame(tick);
      } else {
        setTimeout(finishLoader, 140);
      }
    };

    requestAnimationFrame(tick);
  }
}

boot();

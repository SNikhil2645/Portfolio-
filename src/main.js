import { PointCloudScene } from './webgl/pointCloudScene.js';

const RING_DOTS = 96;
const BIKE_SPECS = {
  z900: 'Kawasaki Z900 · Exposed Trellis · 948cc',
  tiger: 'Triumph Tiger 900 · Rally Beak & Crash Bars · 888cc',
};

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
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

/** Update cursor hiding class (only when hero ready, visible, and motion allowed) */
function updateHeroCursorState(ready, paused) {
  const shouldHide = ready && !reducedMotion && !paused && window.scrollY < window.innerHeight * 0.85;
  document.body.classList.toggle('hero-cursor-hidden', shouldHide);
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

/** Copy placeholder email interaction */
function initCopyEmail() {
  const btn = document.getElementById('copy-email');
  const textEl = document.getElementById('email-text');
  const badgeEl = document.getElementById('copy-badge');
  if (!btn || !textEl || !badgeEl) return;

  let resetTimer = null;
  btn.addEventListener('click', async () => {
    const email = textEl.textContent?.trim() || '';
    try {
      await navigator.clipboard.writeText(email);
      badgeEl.textContent = 'Copied';
    } catch {
      badgeEl.textContent = 'Ready';
    }
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      badgeEl.textContent = 'Copy';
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
  const btnZ900 = document.getElementById('btn-z900');
  const btnTiger = document.getElementById('btn-tiger');
  const motionBtn = document.getElementById('btn-motion-toggle');
  const motionLabel = document.getElementById('motion-label');

  document.body.classList.add('is-loading');
  const ringDots = buildLoaderRing(ringSvg);

  let scene = null;
  let sceneReady = false;
  let isPaused = false;

  // Initialize WebGL point cloud scene
  try {
    scene = new PointCloudScene(canvas, {
      reducedMotion,
      onReady: () => {
        sceneReady = true;
      },
    });
  } catch (err) {
    console.warn('WebGL initialization unavailable:', err);
    sceneReady = true;
  }

  // Update hint copy for reduced motion or touch pointers
  const updateHintCopy = () => {
    if (!hintTextEl) return;
    if (reducedMotion) {
      hintTextEl.textContent = 'Reduced motion active';
    } else if (window.matchMedia('(pointer: coarse)').matches) {
      hintTextEl.textContent = 'Switch bikes below';
    } else {
      hintTextEl.textContent = 'Move the light';
    }
  };
  updateHintCopy();

  // Switcher pill wiring
  const selectBike = (mode) => {
    const next = mode === 'tiger' ? 'tiger' : 'z900';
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

  // Accessible pause / resume control (WCAG 2.2.2)
  motionBtn?.addEventListener('click', () => {
    isPaused = !isPaused;
    motionBtn.classList.toggle('is-paused', isPaused);
    motionBtn.setAttribute('aria-label', isPaused ? 'Resume ambient 3D motion' : 'Pause ambient 3D motion');
    if (motionLabel) motionLabel.textContent = isPaused ? 'Play' : 'Pause';
    scene?.setPaused(isPaused);
    updateHeroCursorState(sceneReady, isPaused);
  });

  // React to live OS reduced-motion preference changes
  const onMotionChange = (e) => {
    reducedMotion = e.matches;
    scene?.setReducedMotion(reducedMotion);
    updateHintCopy();
    updateHeroCursorState(sceneReady, isPaused);
    if (reducedMotion) {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
    }
  };
  motionQuery.addEventListener('change', onMotionChange);

  window.addEventListener(
    'scroll',
    () => {
      if (!loader.classList.contains('is-done')) return;
      updateHeroCursorState(sceneReady, isPaused);
    },
    { passive: true }
  );

  initScrollReveals();
  initActiveNav();
  initCopyEmail();

  // Finish loader & launch 66,000-dot assembly forward from ring
  const finishLoader = () => {
    counterEl.textContent = '100';
    ringDots.forEach((d, idx) => {
      d.classList.add('is-lit');
      if (idx % 12 === 0) d.classList.add('is-accent');
    });

    loader.classList.add('is-done');
    document.body.classList.remove('is-loading');
    scene?.startAssembly();
    updateHeroCursorState(true, isPaused);
  };

  // Run crisp 000 -> 100 ring loader (instant if reduced motion)
  if (reducedMotion) {
    finishLoader();
  } else {
    const duration = 1280;
    const start = performance.now();

    const tick = (now) => {
      const raw = Math.min((now - start) / duration, 1);
      // Smooth ease-out curve so counter feels tactile and engineered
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
        setTimeout(finishLoader, 160);
      }
    };

    requestAnimationFrame(tick);
  }
}

boot();

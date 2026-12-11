/**
 * ============================================================================
 * MU Online Solo Classic - Preloader & Atmospheric Particle System
 * ============================================================================
 */

(function () {
  'use strict';

  // ── 1. Dynamic Background Particle Canvas ─────────────────────────────────

  var particleCanvas = document.getElementById('muParticleCanvas');
  var pCtx = particleCanvas ? particleCanvas.getContext('2d') : null;
  var particleAnimId = null;
  var pWidth = 0;
  var pHeight = 0;
  var particles = [];
  var PARTICLE_COUNT = 95;

  function resizeParticles() {
    if (!particleCanvas) return;
    pWidth = particleCanvas.width = window.innerWidth;
    pHeight = particleCanvas.height = window.innerHeight;
  }

  function initParticles() {
    if (!particleCanvas || !pCtx) return;
    resizeParticles();
    window.addEventListener('resize', resizeParticles);

    for (var i = 0; i < PARTICLE_COUNT; i++) {
      particles.push({
        x: Math.random() * (pWidth || 800),
        y: Math.random() * (pHeight || 600),
        radius: Math.random() * 1.6 + 0.5,
        vx: (Math.random() - 0.5) * 0.28,
        vy: -(Math.random() * 0.42 + 0.18), // gentle upward drift
        alpha: Math.random() * 0.5 + 0.15,
        baseAlpha: Math.random() * 0.45 + 0.15,
        pulseSpeed: Math.random() * 0.02 + 0.008,
        pulseAngle: Math.random() * Math.PI * 2,
        // Modern palette: cold platinum / silver + subtle ruby energy dust
        color: Math.random() > 0.22 ? '215, 225, 240' : '239, 68, 68'
      });
    }

    function renderFrame() {
      pCtx.clearRect(0, 0, pWidth, pHeight);
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.pulseAngle += p.pulseSpeed;
        p.alpha = p.baseAlpha + Math.sin(p.pulseAngle) * 0.16;

        if (p.y < -10) {
          p.y = pHeight + 10;
          p.x = Math.random() * pWidth;
        }
        if (p.x < -10) p.x = pWidth + 10;
        if (p.x > pWidth + 10) p.x = -10;

        pCtx.beginPath();
        pCtx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        pCtx.fillStyle = 'rgba(' + p.color + ',' + Math.max(0, p.alpha.toFixed(2)) + ')';
        if (p.radius > 1.2) {
          pCtx.shadowBlur = 6;
          pCtx.shadowColor = 'rgba(' + p.color + ', 0.5)';
        } else {
          pCtx.shadowBlur = 0;
        }
        pCtx.fill();
      }
      particleAnimId = requestAnimationFrame(renderFrame);
    }

    particleAnimId = requestAnimationFrame(renderFrame);
  }

  function stopParticles() {
    if (particleAnimId) {
      cancelAnimationFrame(particleAnimId);
      particleAnimId = null;
    }
    window.removeEventListener('resize', resizeParticles);
    if (pCtx && particleCanvas) {
      pCtx.clearRect(0, 0, pWidth, pHeight);
    }
    particles = [];
    if (particleCanvas && particleCanvas.parentNode) {
      particleCanvas.remove();
      particleCanvas = null;
      pCtx = null;
    }
  }

  initParticles();

  // ── 2. Preloader Lifecycle & Status Management ────────────────────────────

  var preloader = document.getElementById('muPreloader');
  var barFill = document.getElementById('muBarFill');
  var statusMsg = document.getElementById('muStatusMsg');
  var statusDetail = document.getElementById('muStatusDetail');
  var tipMsg = document.getElementById('muTipText');

  // Minimum on-screen time and smooth, never-decreasing progress animation.
  // Desktop & standalone PWA launches read assets from local disk/cache, so they
  // use a short smooth fade offline and give the promo iframe time to show when online.
  var isDesktopRuntime = !!(window.muDesktop || window.location.protocol === 'app:');
  var isStandaloneRuntime = isDesktopRuntime || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  function getPreloaderMinMs() {
    if (isDesktopRuntime) {
      var embedFrame = document.getElementById('muEmbedFrame');
      var embedActive = !!(embedFrame && (
        (embedFrame.style.display !== 'none' && embedFrame.src && embedFrame.src !== 'about:blank') ||
        (embedFrame.dataset && embedFrame.dataset.embedPending === '1')
      ));
      return embedActive ? 3500 : 800;
    }
    return isStandaloneRuntime ? 2000 : 15000;
  }
  var preloaderStart = Date.now();
  var displayedPct = 3;
  var targetPct = 3;
  var lastMsg = 'Initializing client...';
  var lastDetail = '0%';
  var finished = false;
  var holdAnim = null; // { from, start, dur } — creep to 99% during min-display window
  var ticker = null;

  // Apply custom title from GET parameter if present
  try {
    var params = new URLSearchParams(window.location.search);
    var pTitleVal = (params.get('preloader') || params.get('preloader_title') || params.get('preloadertitle') || params.get('preloader-title') || params.get('title') || '').trim();
    if (pTitleVal) {
      var pTitle = document.querySelector('.mu-preloader-title');
      if (pTitle) pTitle.textContent = pTitleVal;
    }
  } catch (e) {}

  var muTips = [
    "Use hotkeys Q, W, E to quickly drink Health and Mana potions.",
    "Press I or V to open Inventory, and C to view Character stats.",
    "All characters, items, and settings are saved automatically in your browser.",
    "Press Esc to pause, change options, or safely save and exit the game.",
    "Jewel of Bless upgrades your weapons and armor up to +6 with a 100% success rate.",
    "Hunt Spiders and Budge Dragons outside Lorencia gates for quick early levels.",
    "Type /post in chat to broadcast a message across the world."
  ];

  var tipIndex = 0;
  var tipInterval = setInterval(function () {
    if (!tipMsg) return;
    tipMsg.style.opacity = '0';
    setTimeout(function () {
      tipIndex = (tipIndex + 1) % muTips.length;
      tipMsg.textContent = muTips[tipIndex];
      tipMsg.style.opacity = '1';
    }, 300);
  }, 4200);

  function renderProgress() {
    if (!barFill) return;
    var p = Math.max(2, Math.min(100, Math.round(displayedPct * 10) / 10));
    barFill.style.width = p + '%';
    if (statusDetail) {
      statusDetail.textContent = holdAnim
        ? Math.round(displayedPct) + '%'
        : lastDetail;
    }
  }

  function tickProgress() {
    var now = Date.now();
    if (holdAnim) {
      var t = Math.min(1, (now - holdAnim.start) / holdAnim.dur);
      displayedPct = holdAnim.from + (99 - holdAnim.from) * t;
      if (t >= 1) {
        holdAnim = null;
        lastMsg = 'Entering Lorencia...';
        lastDetail = '100%';
        displayedPct = 100;
        if (statusMsg) statusMsg.textContent = lastMsg;
        hidePreloader();
        return;
      }
    } else if (!finished) {
      // Smooth exponential approach toward the real reported target.
      // Cap at 99% — 100% is reserved for the final "Entering Lorencia" beat.
      displayedPct += (targetPct - displayedPct) * 0.14;
      if (targetPct - displayedPct < 0.4) displayedPct = Math.min(targetPct, 99);
      if (displayedPct > 99) displayedPct = 99;
    }
    displayedPct = Math.max(displayedPct, 2);
    renderProgress();
  }

  function setPreloaderProgress(percent, msg, detail) {
    var p = Math.max(2, Math.min(100, percent));
    if (p > targetPct) targetPct = p;
    if (msg) lastMsg = msg;
    if (detail !== undefined && detail !== null && detail !== '') {
      lastDetail = detail.replace(/\((\d{3,})%\)/, function (_, num) {
        return '(' + Math.min(100, parseInt(num, 10)) + '%)';
      });
    }
    else lastDetail = Math.round(targetPct) + '%';
    if (statusMsg && !finished) statusMsg.textContent = lastMsg;
    if (!finished) renderProgress();
  }

  function hidePreloader() {
    if (!preloader) return;
    if (ticker) {
      clearInterval(ticker);
      ticker = null;
    }
    setTimeout(function () {
      preloader.classList.add('fade-out');
      setTimeout(function () {
        preloader.style.display = 'none';
      }, 650);
    }, 350);
  }

  ticker = setInterval(tickProgress, 50);

  function finishPreloader() {
    if (!preloader || finished) return;
    finished = true;
    preloader._finished = true;

    // Immediately stop and unmount all background particles so zero GPU/CPU is spent during game
    stopParticles();

    if (tipInterval) {
      clearInterval(tipInterval);
      tipInterval = 0;
    }

    var elapsed = Date.now() - preloaderStart;
    var remaining = getPreloaderMinMs() - elapsed;
    if (remaining <= 0) {
      targetPct = 100;
      displayedPct = 100;
      lastMsg = 'Entering Lorencia...';
      lastDetail = '100%';
      if (statusMsg) statusMsg.textContent = lastMsg;
      renderProgress();
      hidePreloader();
    } else {
      // Keep the card visible: animate the bar smoothly up to 99% over the
      // remaining minimum-display window, then finish.
      holdAnim = { from: displayedPct, start: Date.now(), dur: remaining };
      lastMsg = 'Almost ready...';
      if (statusMsg) statusMsg.textContent = lastMsg;
    }
  }

  // Global Exports for Module and Application Controller
  window.muPreloader = {
    setProgress: setPreloaderProgress,
    finish: finishPreloader,
    stopParticles: stopParticles
  };

  window.setPreloaderProgress = setPreloaderProgress;
  window.finishPreloader = finishPreloader;
  window.stopPreloaderParticles = stopParticles;
})();

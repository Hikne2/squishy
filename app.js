(function () {
  'use strict';

  var Y_SCALE = 0.7;
  var SMOOTH = 0.12;
  var WARP_SMOOTH = 0.07;
  var GRID_COLS = 10;
  var GRID_ROWS = 16;
  var LOW_GRID_STEP = 2;
  var SCORE_UPPER = 40;
  var SCORE_LOWER = 15;
  var MIN_SPEED = 2;
  var NUM_STARS = 80;

  var sourceImg = document.getElementById('source-img');
  var canvas = document.getElementById('warp-canvas');
  var ctx = canvas.getContext('2d');
  var starCanvas = document.getElementById('star-canvas');
  var starCtx = starCanvas.getContext('2d');
  var menuBtn = document.getElementById('menu-btn');
  var menuOverlay = document.getElementById('menu-overlay');
  var scoreEl = document.getElementById('score');
  var flipRow = document.getElementById('flip-row');
  var flipToggle = document.getElementById('flip-toggle');
  var resetScoreBtn = document.getElementById('reset-score-btn');
  var resetDefaultsBtn = document.getElementById('reset-defaults-btn');
  var closeHideBtn = document.getElementById('close-hide-btn');
  var tooSmall = document.getElementById('too-small');
  var themeBtns = document.querySelectorAll('.theme-btn');
  var menuItems = document.querySelectorAll('.menu-item[data-setting]');
  var warpQBtns = document.querySelectorAll('.warp-q-btn');
  var sliderTouch = document.getElementById('slider-touch');
  var sliderWarp = document.getElementById('slider-warp');
  var sliderMove = document.getElementById('slider-move');

  var systemMedia = window.matchMedia('(prefers-color-scheme: dark)');
  var menuOpen = false;
  var currentTheme = 'dark';

  var defaults = {
    hideScore: false,
    disableDrag: false,
    warpQuality: 'off',
    flipped: false,
    vibration: false,
    parallax: false,
    trail: false,
    touchSize: 35,
    warpPower: 20,
    movePower: 20
  };
  var settings = {};

  var canvasW = 0;
  var canvasH = 0;
  var imgNatW = 0;
  var imgNatH = 0;
  var imgW = 0;
  var imgH = 0;
  var imgOffX = 0;
  var imgOffY = 0;

  var currentX = 0;
  var currentY = 0;
  var targetX = 0;
  var targetY = 0;
  var dragX = 0;
  var dragY = 0;
  var rafId = null;
  var activeTouches = {};
  var isTracking = false;
  var mouseDown = false;
  var lastMouseX = 0;
  var lastMouseY = 0;

  var score = 0;
  var scoreDisp = 0;
  var canScore = true;
  var grid = [];
  var trailPoints = [];
  var lastFrameTime = 0;

  var stars = [];
  var starOffsetX = 0;
  var starOffsetY = 0;
  var starTargetX = 0;
  var starTargetY = 0;

  function encodeScore(n) {
    try { return btoa((n * 13 + 7).toString(36)); } catch (e) { return ''; }
  }

  function decodeScore(s) {
    try { return Math.max(0, Math.round((parseInt(atob(s), 36) - 7) / 13)); } catch (e) { return 0; }
  }

  function loadScore() {
    try { var r = localStorage.getItem('squishy-s'); if (r) return decodeScore(r); } catch (e) {}
    return 0;
  }

  function saveScore() {
    try { localStorage.setItem('squishy-s', encodeScore(score)); } catch (e) {}
  }

  function loadSettings() {
    settings = {};
    for (var k in defaults) settings[k] = defaults[k];
    try {
      var raw = localStorage.getItem('squishy-settings');
      if (raw) {
        var saved = JSON.parse(raw);
        for (var k in defaults) {
          if (saved.hasOwnProperty(k)) settings[k] = saved[k];
        }
      }
    } catch (e) {}
  }

  function saveSettings() {
    try { localStorage.setItem('squishy-settings', JSON.stringify(settings)); } catch (e) {}
  }

  function applySettingsToUI() {
    flipToggle.classList.toggle('on', settings.flipped);
    sliderTouch.value = settings.touchSize;
    sliderWarp.value = settings.warpPower;
    sliderMove.value = settings.movePower;
    for (var i = 0; i < menuItems.length; i++) {
      var key = menuItems[i].getAttribute('data-setting');
      var pill = menuItems[i].querySelector('.toggle-pill');
      if (!pill) continue;
      if (key === 'hideScore') {
        pill.textContent = settings.hideScore ? 'Hidden' : 'Visible';
      } else if (key === 'disableDrag') {
        pill.textContent = settings.disableDrag ? 'Disabled' : 'Enabled';
      } else if (key === 'vibration') {
        pill.textContent = settings.vibration ? 'On' : 'Off';
      } else if (key === 'parallax') {
        pill.textContent = settings.parallax ? 'On' : 'Off';
        updateStars();
      } else if (key === 'trail') {
        pill.textContent = settings.trail ? 'On' : 'Off';
      }
    }
    scoreEl.classList.toggle('hidden', settings.hideScore);
    for (var i = 0; i < warpQBtns.length; i++) {
      warpQBtns[i].classList.toggle('active', warpQBtns[i].getAttribute('data-quality') === settings.warpQuality);
    }
  }

  function updateScoreDisplay() {
    scoreEl.textContent = score;
    scoreEl.classList.toggle('hidden', settings.hideScore);
    scoreEl.classList.add('pop');
    setTimeout(function () { scoreEl.classList.remove('pop'); }, 150);
  }

  function vibrate(ms) {
    if (!navigator.vibrate) return;
    try { navigator.vibrate(ms); } catch (e) {}
  }

  function applyTheme(theme) {
    currentTheme = theme;
    if (theme === 'system') {
      document.documentElement.setAttribute('data-theme', systemMedia.matches ? 'dark' : 'light');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
    try { localStorage.setItem('squishy-theme', theme); } catch (e) {}
    for (var i = 0; i < themeBtns.length; i++) {
      themeBtns[i].classList.toggle('active', themeBtns[i].getAttribute('data-theme') === theme);
    }
    updateStars();
  }

  function initGrid() {
    grid = [];
    for (var r = 0; r <= GRID_ROWS; r++) {
      for (var c = 0; c <= GRID_COLS; c++) {
        grid.push({ ox: 0, oy: 0, tx: 0, ty: 0 });
      }
    }
  }

  function getV(r, c) {
    return grid[r * (GRID_COLS + 1) + c];
  }

  function getWarpRadiusFactor() {
    return settings.touchSize / 100;
  }

  function getWarpStrength() {
    return settings.warpPower / 100;
  }

  function getMovePower() {
    return settings.movePower / 100;
  }

  function applyWarp(px, py, dx, dy) {
    var radius = Math.max(imgW, imgH) * getWarpRadiusFactor();
    var strength = getWarpStrength();
    for (var r = 0; r <= GRID_ROWS; r++) {
      for (var c = 0; c <= GRID_COLS; c++) {
        var v = getV(r, c);
        var vx = imgOffX + (c / GRID_COLS) * imgW;
        var vy = imgOffY + (r / GRID_ROWS) * imgH;
        var ddx = vx - px;
        var ddy = vy - py;
        var dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist < radius) {
          var t = 1 - dist / radius;
          t = t * t * (3 - 2 * t);
          v.tx += dx * t * strength;
          v.ty += dy * t * strength;
        }
      }
    }
  }

  function updateGrid() {
    var settling = false;
    for (var i = 0; i < grid.length; i++) {
      var v = grid[i];
      v.ox += (v.tx - v.ox) * WARP_SMOOTH;
      v.oy += (v.ty - v.oy) * WARP_SMOOTH;
      if (Math.abs(v.tx - v.ox) > 0.01 || Math.abs(v.ty - v.oy) > 0.01) settling = true;
    }
    return settling;
  }

  function decayGrid(factor) {
    for (var i = 0; i < grid.length; i++) {
      grid[i].tx *= factor;
      grid[i].ty *= factor;
    }
  }

  function resetWarpTargets() {
    for (var i = 0; i < grid.length; i++) {
      grid[i].tx = 0;
      grid[i].ty = 0;
    }
  }

  function expandTri(ax, ay, bx, by, cx, cy, amount) {
    var cx2 = (ax + bx + cx) / 3;
    var cy2 = (ay + by + cy) / 3;
    var dx0 = ax - cx2, dy0 = ay - cy2;
    var dx1 = bx - cx2, dy1 = by - cy2;
    var dx2 = cx - cx2, dy2 = cy - cy2;
    var l0 = Math.sqrt(dx0 * dx0 + dy0 * dy0) || 1;
    var l1 = Math.sqrt(dx1 * dx1 + dy1 * dy1) || 1;
    var l2 = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 1;
    return [
      { x: ax + dx0 / l0 * amount, y: ay + dy0 / l0 * amount },
      { x: bx + dx1 / l1 * amount, y: by + dy1 / l1 * amount },
      { x: cx + dx2 / l2 * amount, y: cy + dy2 / l2 * amount }
    ];
  }

  function drawTri(img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(dx0, dy0);
    ctx.lineTo(dx1, dy1);
    ctx.lineTo(dx2, dy2);
    ctx.closePath();
    ctx.clip();

    var det = (sx0 - sx2) * (sy1 - sy2) - (sx1 - sx2) * (sy0 - sy2);
    if (Math.abs(det) < 1) { ctx.restore(); return; }

    var d00 = sx0 - sx2, d01 = sy0 - sy2;
    var d10 = sx1 - sx2, d11 = sy1 - sy2;
    var q00 = dx0 - dx2, q01 = dy0 - dy2;
    var q10 = dx1 - dx2, q11 = dy1 - dy2;

    ctx.transform(
      (q00 * d11 - q10 * d01) / det,
      (q01 * d11 - q11 * d01) / det,
      (q10 * d00 - q00 * d10) / det,
      (q11 * d00 - q01 * d10) / det,
      dx0 - ((q00 * d11 - q10 * d01) / det) * sx0 - ((q10 * d00 - q00 * d10) / det) * sy0,
      dy0 - ((q01 * d11 - q11 * d01) / det) * sx0 - ((q11 * d00 - q01 * d10) / det) * sy0
    );

    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }

  function drawWarpedHigh() {
    var cellW_src = imgNatW / GRID_COLS;
    var cellH_src = imgNatH / GRID_ROWS;
    var cellW_dst = imgW / GRID_COLS;
    var cellH_dst = imgH / GRID_ROWS;
    var expandAmt = 1.0;

    var cells = [];
    for (var r = 0; r < GRID_ROWS; r++) {
      for (var c = 0; c < GRID_COLS; c++) {
        var v00 = getV(r, c);
        var v10 = getV(r, c + 1);
        var v01 = getV(r + 1, c);
        var v11 = getV(r + 1, c + 1);
        var sx = c * cellW_src;
        var sy = r * cellH_src;
        var p0x = sx,             p0y = sy;
        var p1x = sx + cellW_src, p1y = sy;
        var p2x = sx,             p2y = sy + cellH_src;
        var p3x = sx + cellW_src, p3y = sy + cellH_src;
        var dx = imgOffX + c * cellW_dst;
        var dy = imgOffY + r * cellH_dst;
        var q0x = dx + v00.ox,             q0y = dy + v00.oy;
        var q1x = dx + cellW_dst + v10.ox, q1y = dy + v10.oy;
        var q2x = dx + v01.ox,             q2y = dy + cellH_dst + v01.oy;
        var q3x = dx + cellW_dst + v11.ox, q3y = dy + cellH_dst + v11.oy;
        var deform = Math.abs(v00.ox) + Math.abs(v00.oy) +
                     Math.abs(v10.ox) + Math.abs(v10.oy) +
                     Math.abs(v01.ox) + Math.abs(v01.oy) +
                     Math.abs(v11.ox) + Math.abs(v11.oy);
        cells.push({ p0x: p0x, p0y: p0y, p1x: p1x, p1y: p1y, p2x: p2x, p2y: p2y, p3x: p3x, p3y: p3y, q0x: q0x, q0y: q0y, q1x: q1x, q1y: q1y, q2x: q2x, q2y: q2y, q3x: q3x, q3y: q3y, deform: deform });
      }
    }

    cells.sort(function (a, b) { return a.deform - b.deform; });

    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      var t1 = expandTri(cell.q0x, cell.q0y, cell.q1x, cell.q1y, cell.q2x, cell.q2y, expandAmt);
      var t2 = expandTri(cell.q1x, cell.q1y, cell.q3x, cell.q3y, cell.q2x, cell.q2y, expandAmt);
      drawTri(sourceImg,
        cell.p0x, cell.p0y, cell.p1x, cell.p1y, cell.p2x, cell.p2y,
        t1[0].x, t1[0].y, t1[1].x, t1[1].y, t1[2].x, t1[2].y);
      drawTri(sourceImg,
        cell.p1x, cell.p1y, cell.p3x, cell.p3y, cell.p2x, cell.p2y,
        t2[0].x, t2[0].y, t2[1].x, t2[1].y, t2[2].x, t2[2].y);
    }
  }

  function drawWarpedLow() {
    var step = LOW_GRID_STEP;
    var lowCols = Math.floor(GRID_COLS / step);
    var lowRows = Math.floor(GRID_ROWS / step);
    var cellW_src = imgNatW / lowCols;
    var cellH_src = imgNatH / lowRows;
    var cellW_dst = imgW / lowCols;
    var cellH_dst = imgH / lowRows;
    var expandAmt = 1.5;

    var cells = [];
    for (var r = 0; r < lowRows; r++) {
      for (var c = 0; c < lowCols; c++) {
        var gr = r * step;
        var gc = c * step;
        var v00 = getV(gr, gc);
        var v10 = getV(gr, gc + step);
        var v01 = getV(gr + step, gc);
        var v11 = getV(gr + step, gc + step);
        var sx = c * cellW_src;
        var sy = r * cellH_src;
        var p0x = sx,             p0y = sy;
        var p1x = sx + cellW_src, p1y = sy;
        var p2x = sx,             p2y = sy + cellH_src;
        var p3x = sx + cellW_src, p3y = sy + cellH_src;
        var dx = imgOffX + c * cellW_dst;
        var dy = imgOffY + r * cellH_dst;
        var q0x = dx + v00.ox,             q0y = dy + v00.oy;
        var q1x = dx + cellW_dst + v10.ox, q1y = dy + v10.oy;
        var q2x = dx + v01.ox,             q2y = dy + cellH_dst + v01.oy;
        var q3x = dx + cellW_dst + v11.ox, q3y = dy + cellH_dst + v11.oy;
        var deform = Math.abs(v00.ox) + Math.abs(v00.oy) +
                     Math.abs(v10.ox) + Math.abs(v10.oy) +
                     Math.abs(v01.ox) + Math.abs(v01.oy) +
                     Math.abs(v11.ox) + Math.abs(v11.oy);
        cells.push({ p0x: p0x, p0y: p0y, p1x: p1x, p1y: p1y, p2x: p2x, p2y: p2y, p3x: p3x, p3y: p3y, q0x: q0x, q0y: q0y, q1x: q1x, q1y: q1y, q2x: q2x, q2y: q2y, q3x: q3x, q3y: q3y, deform: deform });
      }
    }

    cells.sort(function (a, b) { return a.deform - b.deform; });

    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      var t1 = expandTri(cell.q0x, cell.q0y, cell.q1x, cell.q1y, cell.q2x, cell.q2y, expandAmt);
      var t2 = expandTri(cell.q1x, cell.q1y, cell.q3x, cell.q3y, cell.q2x, cell.q2y, expandAmt);
      drawTri(sourceImg,
        cell.p0x, cell.p0y, cell.p1x, cell.p1y, cell.p2x, cell.p2y,
        t1[0].x, t1[0].y, t1[1].x, t1[1].y, t1[2].x, t1[2].y);
      drawTri(sourceImg,
        cell.p1x, cell.p1y, cell.p3x, cell.p3y, cell.p2x, cell.p2y,
        t2[0].x, t2[0].y, t2[1].x, t2[1].y, t2[2].x, t2[2].y);
    }
  }

  function drawWarped() {
    if (!canvasW || !canvasH) return;
    ctx.clearRect(0, 0, canvasW, canvasH);

    ctx.save();
    if (settings.flipped) {
      ctx.translate(canvasW, 0);
      ctx.scale(-1, 1);
    }

    if (settings.warpQuality === 'off') {
      ctx.drawImage(sourceImg, imgOffX, imgOffY, imgW, imgH);
    } else if (settings.warpQuality === 'low') {
      drawWarpedLow();
    } else {
      drawWarpedHigh();
    }

    ctx.restore();
  }

  function screenToCanvas(sx, sy) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (sx - rect.left) / rect.width * canvasW,
      y: (sy - rect.top) / rect.height * canvasH
    };
  }

  function canvasScale() {
    var rect = canvas.getBoundingClientRect();
    return { x: canvasW / rect.width, y: canvasH / rect.height };
  }

  function drawTrail() {
    if (!settings.trail || trailPoints.length === 0) return;
    var now = Date.now();
    var fadeMs = 350;
    ctx.save();
    for (var i = trailPoints.length - 1; i >= 0; i--) {
      var p = trailPoints[i];
      var age = now - p.t;
      if (age > fadeMs) {
        trailPoints.splice(i, 1);
        continue;
      }
      var alpha = 1 - age / fadeMs;
      alpha = alpha * alpha;
      var radius = p.size * (1 + age / fadeMs * 0.3);
      var grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
      grad.addColorStop(0, 'rgba(255,255,255,' + (alpha * 0.3) + ')');
      grad.addColorStop(0.5, 'rgba(255,255,255,' + (alpha * 0.1) + ')');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.restore();
  }

  function addTrailPoint(cx, cy) {
    if (!settings.trail) return;
    var now = Date.now();
    var radius = imgW * (settings.touchSize / 100) * 0.1;
    trailPoints.push({ x: cx, y: cy, t: now, size: radius });
    if (trailPoints.length > 50) trailPoints.shift();
  }

  function generateStars() {
    stars = [];
    for (var i = 0; i < NUM_STARS; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        size: Math.random() * 1.5 + 0.5,
        brightness: Math.random() * 0.5 + 0.3
      });
    }
  }

  function updateStars() {
    if (!settings.parallax || menuOpen) {
      starCanvas.style.opacity = '0';
      starCanvas.style.visibility = 'hidden';
      return;
    }
    starCanvas.style.opacity = '1';
    starCanvas.style.visibility = 'visible';
  }

  function drawStars() {
    if (!settings.parallax) return;
    var w = starCanvas.width;
    var h = starCanvas.height;
    starCtx.clearRect(0, 0, w, h);

    var theme = document.documentElement.getAttribute('data-theme');

    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var sx = ((s.x * w + starOffsetX) % w + w) % w;
      var sy = ((s.y * h + starOffsetY) % h + h) % h;

      if (theme === 'rainbow') {
        var hue = (Date.now() * 0.03) % 360;
        var invertedHue = (hue + 180) % 360;
        starCtx.fillStyle = 'hsla(' + invertedHue + ',50%,75%,' + s.brightness + ')';
      } else if (theme === 'dark') {
        starCtx.fillStyle = 'rgba(255,255,255,' + s.brightness + ')';
      } else {
        starCtx.fillStyle = 'rgba(0,0,0,' + (s.brightness * 0.5) + ')';
      }

      starCtx.beginPath();
      starCtx.arc(sx, sy, s.size, 0, Math.PI * 2);
      starCtx.fill();
    }
  }

  function animate(time) {
    var dt = lastFrameTime ? Math.min((time - lastFrameTime) / 16.667, 3) : 1;
    lastFrameTime = time;

    currentX += (targetX - currentX) * SMOOTH * dt;
    currentY += (targetY - currentY) * SMOOTH * dt;

    if (!isTracking) {
      targetX *= Math.pow(0.82, dt);
      targetY *= Math.pow(0.82, dt);
      if (Math.abs(targetX) < 0.05) targetX = 0;
      if (Math.abs(targetY) < 0.05) targetY = 0;
      decayGrid(Math.pow(0.92, dt));
    } else {
      decayGrid(Math.pow(0.97, dt));
    }

    var warpSettling = updateGrid();

    imgOffX = (canvasW - imgW) / 2 + currentX;
    imgOffY = (canvasH - imgH) / 2 + currentY;

    if (currentTheme === 'rainbow') {
      var hue = (Date.now() * 0.03) % 360;
      document.documentElement.style.setProperty('--rainbow-hue', hue);
    } else {
      document.documentElement.style.removeProperty('--rainbow-hue');
    }

    drawWarped();
    drawTrail();

    if (settings.parallax) {
      starOffsetX += (starTargetX - starOffsetX) * 0.05 * dt;
      starOffsetY += (starTargetY - starOffsetY) * 0.05 * dt;
      drawStars();
    }

    var dragMoving = Math.abs(currentX) > 0.05 || Math.abs(currentY) > 0.05;
    var targetActive = Math.abs(targetX) > 0.05 || Math.abs(targetY) > 0.05;
    var trailActive = settings.trail && trailPoints.length > 0;
    var starActive = settings.parallax && (Math.abs(starTargetX - starOffsetX) > 0.01 || Math.abs(starTargetY - starOffsetY) > 0.01);
    var rainbowActive = currentTheme === 'rainbow';
    if (dragMoving || targetActive || warpSettling || isTracking || trailActive || starActive || rainbowActive) {
      rafId = requestAnimationFrame(animate);
    } else {
      currentX = 0;
      currentY = 0;
      rafId = null;
      lastFrameTime = 0;
    }
  }

  function startAnimLoop() {
    if (rafId) return;
    lastFrameTime = 0;
    rafId = requestAnimationFrame(animate);
  }

  function onDragEnd() {
    if (!isTracking) return;
    isTracking = false;
    activeTouches = {};
    resetWarpTargets();
    scoreDisp = 0;
    canScore = true;
    startAnimLoop();
  }

  function isInteractive(el) {
    return el.closest('#menu-btn') || el.closest('#menu-overlay') || el.closest('#too-small');
  }

  function handleScore(totalDx) {
    var speed = Math.abs(totalDx);
    if (speed < MIN_SPEED) return;
    scoreDisp += totalDx;
    var absDisp = Math.abs(scoreDisp);
    if (canScore && absDisp >= SCORE_UPPER) {
      score++;
      saveScore();
      updateScoreDisplay();
      if (settings.vibration) vibrate(15);
      canScore = false;
    }
    if (!canScore && absDisp <= SCORE_LOWER) {
      canScore = true;
    }
  }

  function processWarpAndTrail(clientX, clientY, dx, dy) {
    var cs = canvasScale();
    var cp = screenToCanvas(clientX, clientY);
    if (settings.warpQuality !== 'off') {
      applyWarp(cp.x, cp.y, dx * cs.x, dy * cs.y);
    }
    addTrailPoint(cp.x, cp.y);
  }

  document.addEventListener('touchstart', function (e) {
    if (menuOpen) return;
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      if (isInteractive(t.target)) continue;
      activeTouches[t.identifier] = { x: t.clientX, y: t.clientY };
    }
    if (Object.keys(activeTouches).length > 0 && !isTracking) {
      isTracking = true;
      dragX = currentX;
      dragY = currentY;
      targetX = currentX;
      targetY = currentY;
      scoreDisp = 0;
      canScore = true;
      startAnimLoop();
    }
  }, { passive: true });

  document.addEventListener('touchmove', function (e) {
    if (menuOpen) return;
    var i, t;
    for (i = 0; i < e.changedTouches.length; i++) {
      t = e.changedTouches[i];
      if (!activeTouches[t.identifier] && !isInteractive(t.target)) {
        activeTouches[t.identifier] = { x: t.clientX, y: t.clientY };
        if (!isTracking) {
          isTracking = true;
          dragX = currentX;
          dragY = currentY;
          targetX = currentX;
          targetY = currentY;
          scoreDisp = 0;
          canScore = true;
          startAnimLoop();
        }
      }
    }
    if (!isTracking) return;
    e.preventDefault();
    var totalDx = 0;
    var totalDy = 0;
    for (i = 0; i < e.changedTouches.length; i++) {
      t = e.changedTouches[i];
      if (activeTouches[t.identifier]) {
        var dx = t.clientX - activeTouches[t.identifier].x;
        var dy = t.clientY - activeTouches[t.identifier].y;
        activeTouches[t.identifier].x = t.clientX;
        activeTouches[t.identifier].y = t.clientY;
        totalDx += dx;
        totalDy += dy;
        processWarpAndTrail(t.clientX, t.clientY, dx, dy);
      }
    }
    handleScore(totalDx);
    if (!settings.disableDrag) {
      dragX += totalDx * getMovePower();
      dragY += totalDy * getMovePower() * Y_SCALE;
      targetX = dragX;
      targetY = dragY;
    }
  }, { passive: false });

  function handleTouchEnd(e) {
    for (var i = 0; i < e.changedTouches.length; i++) {
      delete activeTouches[e.changedTouches[i].identifier];
    }
    if (Object.keys(activeTouches).length === 0) onDragEnd();
  }

  document.addEventListener('touchend', handleTouchEnd);
  document.addEventListener('touchcancel', handleTouchEnd);

  document.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || menuOpen || isInteractive(e.target)) return;
    mouseDown = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    isTracking = true;
    dragX = currentX;
    dragY = currentY;
    targetX = currentX;
    targetY = currentY;
    scoreDisp = 0;
    canScore = true;
    startAnimLoop();
  });

  document.addEventListener('mousemove', function (e) {
    if (!mouseDown) return;
    var dx = e.clientX - lastMouseX;
    var dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    processWarpAndTrail(e.clientX, e.clientY, dx, dy);
    handleScore(dx);
    if (!settings.disableDrag) {
      dragX += dx * getMovePower();
      dragY += dy * getMovePower() * Y_SCALE;
      targetX = dragX;
      targetY = dragY;
    }
  });

  document.addEventListener('mouseup', function () {
    if (!mouseDown) return;
    mouseDown = false;
    onDragEnd();
  });

  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('keydown', function (e) { e.preventDefault(); e.stopPropagation(); }, true);
  document.addEventListener('keyup', function (e) { e.preventDefault(); e.stopPropagation(); }, true);
  canvas.addEventListener('dragstart', function (e) { e.preventDefault(); });

  menuBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    menuOpen = !menuOpen;
    if (menuOpen) {
      isTracking = false;
      activeTouches = {};
      resetWarpTargets();
      dragX = 0;
      dragY = 0;
      document.body.classList.add('menu-open');
      if (settings.vibration) vibrate(10);
    } else {
      document.body.classList.remove('menu-open');
    }
    updateStars();
  });

  menuOverlay.addEventListener('click', function (e) {
    if (e.target === menuOverlay && menuOpen) {
      menuOpen = false;
      document.body.classList.remove('menu-open');
      updateStars();
    }
  });

  for (var i = 0; i < themeBtns.length; i++) {
    themeBtns[i].addEventListener('click', function (e) {
      e.stopPropagation();
      applyTheme(this.getAttribute('data-theme'));
    });
  }

  systemMedia.addEventListener('change', function () {
    if (currentTheme === 'system') {
      document.documentElement.setAttribute('data-theme', systemMedia.matches ? 'dark' : 'light');
      updateStars();
    }
  });

  function toggleSetting(key) {
    settings[key] = !settings[key];
    var pill = document.querySelector('.menu-item[data-setting="' + key + '"] .toggle-pill');
    if (key === 'hideScore') {
      if (pill) pill.textContent = settings.hideScore ? 'Hidden' : 'Visible';
      scoreEl.classList.toggle('hidden', settings.hideScore);
    } else if (key === 'disableDrag') {
      if (pill) pill.textContent = settings.disableDrag ? 'Disabled' : 'Enabled';
      if (settings.disableDrag) {
        dragX = 0;
        dragY = 0;
        targetX = 0;
        targetY = 0;
      }
    } else if (key === 'vibration') {
      if (pill) pill.textContent = settings.vibration ? 'On' : 'Off';
      if (settings.vibration) vibrate(15);
    } else if (key === 'parallax') {
      if (pill) pill.textContent = settings.parallax ? 'On' : 'Off';
      updateStars();
    } else if (key === 'trail') {
      if (pill) pill.textContent = settings.trail ? 'On' : 'Off';
      if (!settings.trail) trailPoints = [];
    }
    saveSettings();
  }

  for (var i = 0; i < menuItems.length; i++) {
    menuItems[i].addEventListener('click', function (e) {
      e.stopPropagation();
      toggleSetting(this.getAttribute('data-setting'));
    });
  }

  for (var i = 0; i < warpQBtns.length; i++) {
    warpQBtns[i].addEventListener('click', function (e) {
      e.stopPropagation();
      settings.warpQuality = this.getAttribute('data-quality');
      for (var j = 0; j < warpQBtns.length; j++) {
        warpQBtns[j].classList.toggle('active', warpQBtns[j] === this);
      }
      saveSettings();
      startAnimLoop();
    });
  }

  flipRow.addEventListener('click', function (e) {
    e.stopPropagation();
    settings.flipped = !settings.flipped;
    flipToggle.classList.toggle('on', settings.flipped);
    saveSettings();
    startAnimLoop();
  });

  sliderTouch.addEventListener('input', function (e) {
    e.stopPropagation();
    settings.touchSize = parseInt(this.value);
    saveSettings();
  });

  sliderWarp.addEventListener('input', function (e) {
    e.stopPropagation();
    settings.warpPower = parseInt(this.value);
    saveSettings();
  });

  sliderMove.addEventListener('input', function (e) {
    e.stopPropagation();
    settings.movePower = parseInt(this.value);
    saveSettings();
  });

  resetScoreBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (confirm('Reset your score?')) {
      score = 0;
      saveScore();
      updateScoreDisplay();
      if (settings.vibration) vibrate(20);
    }
  });

  resetDefaultsBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (confirm('Reset all settings to defaults?')) {
      for (var k in defaults) settings[k] = defaults[k];
      saveSettings();
      applySettingsToUI();
      applyTheme('system');
      if (settings.vibration) vibrate(20);
    }
  });

  closeHideBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    menuOpen = false;
    document.body.classList.remove('menu-open');
    menuBtn.style.display = 'none';
    updateStars();
  });

  function handleOrientation(e) {
    if (!settings.parallax || menuOpen) return;
    var x = e.gamma || 0;
    var y = e.beta || 0;
    starTargetX = Math.max(-40, Math.min(40, x)) * 1.5;
    starTargetY = Math.max(-40, Math.min(40, y - 45)) * 1.5;
  }

  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    document.addEventListener('click', function requestPerm() {
      DeviceOrientationEvent.requestPermission().then(function (state) {
        if (state === 'granted') {
          window.addEventListener('deviceorientation', handleOrientation);
        }
      }).catch(function () {});
      document.removeEventListener('click', requestPerm);
    }, { once: true });
  } else {
    window.addEventListener('deviceorientation', handleOrientation);
  }

  window.addEventListener('orientationchange', function () {
    currentX = 0;
    currentY = 0;
    targetX = 0;
    targetY = 0;
    dragX = 0;
    dragY = 0;
    resetWarpTargets();
  });

  function checkScreenSize() {
    if (window.innerWidth < 250 || window.innerHeight < 250) {
      tooSmall.classList.add('show');
      return false;
    }
    tooSmall.classList.remove('show');
    return true;
  }

  function resizeStarCanvas() {
    starCanvas.width = window.innerWidth;
    starCanvas.height = window.innerHeight;
  }

  function resizeCanvas() {
    var container = document.getElementById('image-container');
    canvasW = container.clientWidth;
    canvasH = container.clientHeight;
    canvas.width = canvasW;
    canvas.height = canvasH;

    imgH = canvasH;
    imgW = imgH * (imgNatW / imgNatH);
    if (imgW > canvasW) {
      imgW = canvasW;
      imgH = imgW * (imgNatH / imgNatW);
    }

    initGrid();
    startAnimLoop();
  }

  function init() {
    if (!sourceImg.naturalWidth) return;
    if (!checkScreenSize()) return;

    imgNatW = sourceImg.naturalWidth;
    imgNatH = sourceImg.naturalHeight;

    var container = document.getElementById('image-container');
    canvasW = container.clientWidth;
    canvasH = container.clientHeight;
    canvas.width = canvasW;
    canvas.height = canvasH;

    imgH = canvasH;
    imgW = imgH * (imgNatW / imgNatH);
    if (imgW > canvasW) {
      imgW = canvasW;
      imgH = imgW * (imgNatH / imgNatW);
    }

    resizeStarCanvas();
    generateStars();
    initGrid();
    score = loadScore();
    loadSettings();
    var saved = 'system';
    try { saved = localStorage.getItem('squishy-theme') || 'system'; } catch (e) {}
    applyTheme(saved);
    applySettingsToUI();
    updateScoreDisplay();
    startAnimLoop();
  }

  window.addEventListener('resize', function () {
    checkScreenSize();
    resizeCanvas();
    resizeStarCanvas();
  });

  if (sourceImg.complete && sourceImg.naturalWidth) {
    init();
  } else {
    sourceImg.onload = init;
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        w.addEventListener('statechange', function () {
          if (w.state === 'activated') w.postMessage({ type: 'skipWaiting' });
        });
      });
    }).catch(function () {});
  }
})();

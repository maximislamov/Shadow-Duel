(function () {
  'use strict';

  window.games = window.games || {};

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function fmtMult(value) {
    return 'x' + (Math.round(value * 100) / 100).toFixed(2).replace('.', ',').replace(/,00$/, '');
  }

  function playSound(api, name) {
    if (api && typeof api.sound === 'function') {
      try { api.sound(name); } catch (err) { /* sound is decorative */ }
    }
  }

  function random(api) {
    return api && typeof api.random === 'function' ? api.random() : Math.random();
  }

  function mountPlinko(root, api) {
    var ROWS = 10;
    var STEP_MS = 155;
    var RISKS = {
      niedrig: {
        label: 'Niedrig',
        max: 4,
        multipliers: [4, 2.4, 1.6, 1.2, 1, 0.9, 1, 1.2, 1.6, 2.4, 4]
      },
      mittel: {
        label: 'Mittel',
        max: 8,
        multipliers: [8, 3, 1.7, 1.2, 0.8, 0.5, 0.8, 1.2, 1.7, 3, 8]
      },
      hoch: {
        label: 'Hoch',
        max: 16,
        multipliers: [16, 5, 2, 1, 0.4, 0, 0.4, 1, 2, 5, 16]
      }
    };

    var risk = 'mittel';
    var playing = false;
    var settled = false;
    var rafId = 0;
    var path = [];
    var finalBin = -1;
    var animationStart = 0;
    var ballPos = null;
    var trail = [];
    var sparks = [];
    var width = 0;
    var height = 0;
    var dpr = 1;

    root.innerHTML = '';
    root.classList.add('bounce-host');

    var game = el('section', 'bounce-game bounce-plinko');
    game.setAttribute('aria-label', 'Plinko');

    var topLine = el('div', 'bounce-plinko-topline');
    var riskLabel = el('span', 'bounce-label', 'Risiko');
    var riskGroup = el('div', 'bounce-risk-group');
    riskGroup.setAttribute('role', 'group');
    riskGroup.setAttribute('aria-label', 'Risiko wählen');
    var riskButtons = {};
    Object.keys(RISKS).forEach(function (key) {
      var button = el('button', 'bounce-risk-button', RISKS[key].label);
      button.type = 'button';
      button.dataset.risk = key;
      button.addEventListener('click', function () {
        if (playing) return;
        risk = key;
        updateRisk();
        renderFrame(performance.now());
      });
      riskButtons[key] = button;
      riskGroup.appendChild(button);
    });
    var maxPill = el('div', 'bounce-odds-pill');
    topLine.appendChild(riskLabel);
    topLine.appendChild(riskGroup);
    topLine.appendChild(maxPill);

    var boardWrap = el('div', 'bounce-board-wrap');
    var canvas = el('canvas', 'bounce-plinko-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    boardWrap.appendChild(canvas);

    var bins = el('div', 'bounce-bins');
    bins.setAttribute('aria-label', 'Multiplikator-Fächer');

    var controls = el('div', 'bounce-controls');
    var playButton = el('button', 'primary bounce-button bounce-play-button', 'Kugel werfen');
    playButton.type = 'button';
    var status = el('div', 'bounce-status', 'Bereit');
    status.setAttribute('aria-live', 'polite');
    controls.appendChild(playButton);
    controls.appendChild(status);

    game.appendChild(topLine);
    game.appendChild(boardWrap);
    game.appendChild(bins);
    game.appendChild(controls);
    root.appendChild(game);

    var ctx = canvas.getContext('2d');

    function metrics() {
      var w = Math.max(280, width || boardWrap.clientWidth || 320);
      var h = Math.max(220, height || boardWrap.clientHeight || 280);
      var top = h < 250 ? 30 : 38;
      var bottom = h - (h < 250 ? 19 : 25);
      var spacing = Math.min(w * 0.074, (w * 0.75) / ROWS);
      return {
        w: w,
        h: h,
        cx: w / 2,
        top: top,
        bottom: bottom,
        rowGap: (bottom - top) / ROWS,
        spacing: spacing
      };
    }

    function pointFor(row, pos) {
      var m = metrics();
      return {
        x: m.cx + (pos - row / 2) * m.spacing,
        y: m.top + row * m.rowGap
      };
    }

    function resizeCanvas() {
      var rect = boardWrap.getBoundingClientRect();
      width = Math.max(260, rect.width);
      height = Math.max(215, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layoutBins();
      renderFrame(performance.now());
    }

    function binColor(index, total) {
      var center = (total - 1) / 2;
      var distance = Math.abs(index - center) / center;
      if (distance > 0.82) return 'hot';
      if (distance > 0.48) return 'warm';
      if (distance > 0.18) return 'cool';
      return 'center';
    }

    function layoutBins() {
      var values = RISKS[risk].multipliers;
      bins.innerHTML = '';
      values.forEach(function (value, index) {
        var bin = el('div', 'bounce-bin bounce-bin-' + binColor(index, values.length), fmtMult(value));
        bin.dataset.index = String(index);
        if (index === finalBin && !playing) bin.classList.add('bounce-bin-hit');
        bins.appendChild(bin);
      });
    }

    function updateRisk() {
      Object.keys(riskButtons).forEach(function (key) {
        riskButtons[key].classList.toggle('bounce-selected', key === risk);
        riskButtons[key].setAttribute('aria-pressed', key === risk ? 'true' : 'false');
      });
      maxPill.textContent = 'bis zu ' + fmtMult(RISKS[risk].max);
      layoutBins();
    }

    function drawRoundedRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function drawBackground(m, now) {
      var gradient = ctx.createLinearGradient(0, 0, 0, m.h);
      gradient.addColorStop(0, 'rgba(126, 71, 255, 0.18)');
      gradient.addColorStop(0.55, 'rgba(36, 22, 77, 0.34)');
      gradient.addColorStop(1, 'rgba(8, 5, 24, 0.78)');
      ctx.fillStyle = gradient;
      drawRoundedRect(1, 1, m.w - 2, m.h - 2, 22);
      ctx.fill();

      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.strokeStyle = '#9d7bff';
      ctx.lineWidth = 1;
      var drift = (now / 95) % 18;
      for (var x = -m.h; x < m.w + m.h; x += 18) {
        ctx.beginPath();
        ctx.moveTo(x + drift, m.h);
        ctx.lineTo(x + m.h * 0.55 + drift, 0);
        ctx.stroke();
      }
      ctx.restore();

      var glow = ctx.createRadialGradient(m.cx, m.top + 15, 4, m.cx, m.top + 15, m.w * 0.43);
      glow.addColorStop(0, 'rgba(186,255,57,0.16)');
      glow.addColorStop(0.38, 'rgba(104,72,255,0.10)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, m.w, m.h);
    }

    function drawPegs(m, now) {
      for (var row = 0; row < ROWS; row++) {
        for (var pos = 0; pos <= row; pos++) {
          var p = pointFor(row, pos);
          var pulse = 0.72 + Math.sin(now / 310 + row * 0.7 + pos) * 0.18;
          ctx.save();
          ctx.shadowColor = 'rgba(186,255,57,0.72)';
          ctx.shadowBlur = 8 * pulse;
          ctx.fillStyle = 'rgba(230,222,255,0.95)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(2.2, m.spacing * 0.085), 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = '#7f5cff';
          ctx.beginPath();
          ctx.arc(p.x - 0.7, p.y - 0.8, Math.max(0.8, m.spacing * 0.027), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    function drawGuides(m) {
      ctx.save();
      ctx.strokeStyle = 'rgba(159,124,255,0.22)';
      ctx.lineWidth = 1.5;
      for (var i = 0; i <= ROWS; i++) {
        var end = pointFor(ROWS, i);
        ctx.beginPath();
        ctx.moveTo(m.cx, m.top - 12);
        ctx.quadraticCurveTo((m.cx + end.x) / 2, m.top + (m.bottom - m.top) * 0.45, end.x, m.bottom + 9);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawTrail() {
      if (!trail.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      for (var i = 1; i < trail.length; i++) {
        var a = trail[i - 1];
        var b = trail[i];
        var alpha = i / trail.length;
        ctx.strokeStyle = 'rgba(186,255,57,' + (alpha * 0.38).toFixed(3) + ')';
        ctx.lineWidth = 2 + alpha * 5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawBall(now) {
      if (!ballPos) return;
      var radius = clamp(width * 0.014, 6, 10.5);
      ctx.save();
      ctx.shadowColor = '#baff39';
      ctx.shadowBlur = 24;
      var g = ctx.createRadialGradient(ballPos.x - radius * 0.35, ballPos.y - radius * 0.45, 1, ballPos.x, ballPos.y, radius * 1.25);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, '#eaff9d');
      g.addColorStop(0.58, '#baff39');
      g.addColorStop(1, '#4f9e00');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ballPos.x, ballPos.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.globalAlpha = 0.45 + Math.sin(now / 95) * 0.12;
      ctx.strokeStyle = '#eaff9d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ballPos.x, ballPos.y, radius + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    function drawSparks(now) {
      if (!sparks.length) return;
      ctx.save();
      sparks = sparks.filter(function (spark) {
        var age = now - spark.born;
        if (age > 560) return false;
        var t = age / 560;
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = spark.color;
        ctx.beginPath();
        ctx.arc(spark.x + spark.vx * t, spark.y + spark.vy * t + 20 * t * t, spark.size * (1 - t * 0.45), 0, Math.PI * 2);
        ctx.fill();
        return true;
      });
      ctx.restore();
    }

    function drawLauncher(m, now) {
      ctx.save();
      var pulse = playing ? 0.3 : 0.65 + Math.sin(now / 250) * 0.2;
      ctx.strokeStyle = 'rgba(186,255,57,' + pulse.toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#baff39';
      ctx.shadowBlur = 13;
      ctx.beginPath();
      ctx.moveTo(m.cx - 21, m.top - 19);
      ctx.lineTo(m.cx, m.top - 4);
      ctx.lineTo(m.cx + 21, m.top - 19);
      ctx.stroke();
      ctx.restore();
    }

    function renderFrame(now) {
      if (!ctx) return;
      var m = metrics();
      ctx.clearRect(0, 0, m.w, m.h);
      drawBackground(m, now);
      drawGuides(m);
      drawPegs(m, now);
      drawLauncher(m, now);
      drawTrail();
      drawSparks(now);
      drawBall(now);
    }

    function computePath() {
      path = [{ row: 0, pos: 0 }];
      var pos = 0;
      for (var row = 0; row < ROWS; row++) {
        if (random(api) < 0.5) {
          pos += 1;
        }
        path.push({ row: row + 1, pos: pos });
      }
      finalBin = pos;
    }

    function spawnSparks() {
      var end = pointFor(ROWS, finalBin);
      var colors = ['#baff39', '#ffffff', '#ff4fd8', '#7f5cff'];
      for (var i = 0; i < 28; i++) {
        var angle = random(api) * Math.PI * 2;
        var speed = 14 + random(api) * 34;
        sparks.push({
          x: end.x,
          y: end.y + 8,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18,
          size: 1.8 + random(api) * 3.2,
          color: colors[i % colors.length],
          born: performance.now()
        });
      }
    }

    function currentBallPosition(now) {
      if (!path.length) return null;
      var elapsed = now - animationStart;
      var index = Math.floor(elapsed / STEP_MS);
      if (index >= ROWS) {
        var endDone = pointFor(ROWS, finalBin);
        return { x: endDone.x, y: endDone.y + 11 };
      }
      var from = path[index];
      var to = path[index + 1];
      var a = index === 0 ? { x: pointFor(0, 0).x, y: pointFor(0, 0).y - metrics().rowGap * 0.72 } : pointFor(from.row, from.pos);
      var b = pointFor(to.row, to.pos);
      var t = clamp((elapsed - index * STEP_MS) / STEP_MS, 0, 1);
      var ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      var hop = Math.sin(Math.PI * t) * (10 + metrics().rowGap * 0.16);
      return {
        x: a.x + (b.x - a.x) * ease,
        y: a.y + (b.y - a.y) * t - hop
      };
    }

    function animate(now) {
      if (!playing) return;
      ballPos = currentBallPosition(now);
      if (ballPos) {
        trail.push({ x: ballPos.x, y: ballPos.y });
        if (trail.length > 24) trail.shift();
      }
      var step = Math.floor((now - animationStart) / STEP_MS);
      if (step > 0 && step <= ROWS && step !== animate.lastStep) {
        animate.lastStep = step;
        playSound(api, 'tick');
      }
      var total = ROWS * STEP_MS + 390;
      if (now - animationStart >= total && !settled) {
        settleRound();
        return;
      }
      renderFrame(now);
      rafId = window.requestAnimationFrame(animate);
    }

    function setControlsDisabled(disabled) {
      playButton.disabled = disabled;
      Object.keys(riskButtons).forEach(function (key) {
        riskButtons[key].disabled = disabled;
      });
    }

    function settleRound() {
      if (settled) return;
      settled = true;
      playing = false;
      rafId = 0;
      spawnSparks();
      renderFrame(performance.now());
      layoutBins();
      var multiplier = RISKS[risk].multipliers[finalBin];
      var outcome = multiplier > 0 ? 'Plinko-Treffer ' + fmtMult(multiplier) : 'Plinko: Totalverlust';
      if (multiplier === 1) status.textContent = 'Einsatz zurück';
      else if (multiplier > 1) status.textContent = 'Gewinn! ' + fmtMult(multiplier);
      else status.textContent = multiplier > 0 ? 'Teilrückzahlung ' + fmtMult(multiplier) : 'Leider verloren';
      playSound(api, multiplier >= 1 ? 'pop' : 'flip');
      setControlsDisabled(false);
      playButton.textContent = 'Nochmal werfen';
      api.finish(multiplier, outcome);
    }

    function startRound() {
      if (playing) return;
      var wager = api.start();
      if (!wager) return;
      playing = true;
      settled = false;
      finalBin = -1;
      trail = [];
      sparks = [];
      animate.lastStep = 0;
      computePath();
      animationStart = performance.now();
      ballPos = pointFor(0, 0);
      ballPos.y -= metrics().rowGap * 0.7;
      setControlsDisabled(true);
      playButton.textContent = 'Kugel läuft…';
      status.textContent = 'Die Kugel sucht ihr Fach';
      layoutBins();
      playSound(api, 'flip');
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(animate);
    }

    playButton.addEventListener('click', startRound);

    var resizeObserver = null;
    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(resizeCanvas);
      resizeObserver.observe(boardWrap);
    } else {
      window.addEventListener('resize', resizeCanvas);
    }

    updateRisk();
    resizeCanvas();

    return function cleanup() {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener('resize', resizeCanvas);
      root.innerHTML = '';
      root.classList.remove('bounce-host');
    };
  }

  function mountDice(root, api) {
    var MIN_TARGET = 2;
    var MAX_TARGET = 98;
    var target = 50;
    var playing = false;
    var settled = false;
    var ticker = 0;
    var spinTimer = 0;
    var particlesTimer = 0;
    var finalRoll = null;

    root.innerHTML = '';
    root.classList.add('bounce-host');

    var game = el('section', 'bounce-game bounce-dice');
    game.setAttribute('aria-label', 'Dice');

    var stage = el('div', 'bounce-dice-stage');
    var halo = el('div', 'bounce-dice-halo');
    var orbit = el('div', 'bounce-dice-orbit');
    var cubeScene = el('div', 'bounce-cube-scene');
    var cube = el('div', 'bounce-cube');
    var faces = [
      ['front', '42'], ['back', '77'], ['right', '13'], ['left', '88'], ['top', '05'], ['bottom', '64']
    ];
    faces.forEach(function (face) {
      cube.appendChild(el('div', 'bounce-cube-face bounce-cube-' + face[0], face[1]));
    });
    cubeScene.appendChild(cube);
    var resultOrb = el('div', 'bounce-result-orb');
    var resultLabel = el('span', 'bounce-result-label', 'Wurf');
    var resultNumber = el('strong', 'bounce-result-number', '?');
    resultOrb.appendChild(resultLabel);
    resultOrb.appendChild(resultNumber);
    var explosion = el('div', 'bounce-dice-explosion');
    stage.appendChild(halo);
    stage.appendChild(orbit);
    stage.appendChild(cubeScene);
    stage.appendChild(resultOrb);
    stage.appendChild(explosion);

    var panel = el('div', 'bounce-target-panel');
    var readouts = el('div', 'bounce-dice-readouts');
    var targetBox = el('div', 'bounce-readout bounce-readout-target');
    targetBox.appendChild(el('span', 'bounce-readout-label', 'Ziel'));
    var targetValue = el('strong', 'bounce-readout-value');
    targetBox.appendChild(targetValue);
    var chanceBox = el('div', 'bounce-readout');
    chanceBox.appendChild(el('span', 'bounce-readout-label', 'Chance'));
    var chanceValue = el('strong', 'bounce-readout-value');
    chanceBox.appendChild(chanceValue);
    var payoutBox = el('div', 'bounce-readout');
    payoutBox.appendChild(el('span', 'bounce-readout-label', 'Quote'));
    var payoutValue = el('strong', 'bounce-readout-value');
    payoutBox.appendChild(payoutValue);
    readouts.appendChild(targetBox);
    readouts.appendChild(chanceBox);
    readouts.appendChild(payoutBox);

    var sliderWrap = el('div', 'bounce-slider-wrap');
    var slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(MIN_TARGET);
    slider.max = String(MAX_TARGET);
    slider.step = '1';
    slider.value = String(target);
    slider.className = 'bounce-range';
    slider.setAttribute('aria-label', 'Zielwert wählen');
    var scale = el('div', 'bounce-range-scale');
    scale.appendChild(el('span', '', '2'));
    scale.appendChild(el('span', '', 'weniger als Ziel'));
    scale.appendChild(el('span', '', '98'));
    sliderWrap.appendChild(slider);
    sliderWrap.appendChild(scale);
    panel.appendChild(readouts);
    panel.appendChild(sliderWrap);

    var controls = el('div', 'bounce-controls');
    var rollButton = el('button', 'primary bounce-button bounce-roll-button', 'Würfeln');
    rollButton.type = 'button';
    var status = el('div', 'bounce-status', 'Ziel wählen und loslegen');
    status.setAttribute('aria-live', 'polite');
    controls.appendChild(rollButton);
    controls.appendChild(status);

    game.appendChild(stage);
    game.appendChild(panel);
    game.appendChild(controls);
    root.appendChild(game);

    function payoutFor(value) {
      return 97 / (value - 1);
    }

    function updateOdds() {
      var payout = payoutFor(target);
      targetValue.textContent = '< ' + target;
      chanceValue.textContent = (target - 1) + '%';
      payoutValue.textContent = fmtMult(payout);
      slider.style.setProperty('--bounce-fill', ((target - MIN_TARGET) / (MAX_TARGET - MIN_TARGET) * 100) + '%');
    }

    function faceNumber(value) {
      return String(value).padStart(2, '0');
    }

    function shuffleFaces() {
      var nodes = cube.querySelectorAll('.bounce-cube-face');
      nodes.forEach(function (face) {
        face.textContent = faceNumber(1 + Math.floor(random(api) * 99));
      });
    }

    function makeExplosion(win) {
      explosion.innerHTML = '';
      var count = win ? 28 : 14;
      for (var i = 0; i < count; i++) {
        var bit = el('i', 'bounce-confetti' + (win ? ' bounce-confetti-win' : ''));
        var angle = (i / count) * 360 + random(api) * 25;
        var distance = 54 + random(api) * 68;
        bit.style.setProperty('--bounce-a', angle + 'deg');
        bit.style.setProperty('--bounce-d', distance + 'px');
        bit.style.setProperty('--bounce-t', (random(api) * 0.28) + 's');
        explosion.appendChild(bit);
      }
      particlesTimer = window.setTimeout(function () {
        explosion.innerHTML = '';
        particlesTimer = 0;
      }, 950);
    }

    function endRound(win, payout) {
      if (settled) return;
      settled = true;
      playing = false;
      if (ticker) {
        window.clearInterval(ticker);
        ticker = 0;
      }
      cube.classList.remove('bounce-cube-rolling');
      cube.classList.add(win ? 'bounce-cube-win' : 'bounce-cube-lose');
      resultNumber.textContent = faceNumber(finalRoll);
      resultOrb.classList.remove('bounce-result-win', 'bounce-result-lose');
      resultOrb.classList.add(win ? 'bounce-result-win' : 'bounce-result-lose', 'bounce-result-final');
      status.textContent = win ? 'Treffer! ' + fmtMult(payout) : 'Zu hoch – verloren';
      slider.disabled = false;
      rollButton.disabled = false;
      rollButton.textContent = 'Nochmal würfeln';
      makeExplosion(win);
      playSound(api, win ? 'pop' : 'flip');
      api.finish(win ? payout : 0, win ? 'Dice unter ' + target + ': ' + fmtMult(payout) : 'Dice verloren bei ' + finalRoll);
    }

    function roll() {
      if (playing) return;
      var wager = api.start();
      if (!wager) return;
      playing = true;
      settled = false;
      finalRoll = 1 + Math.floor(random(api) * 100);
      var win = finalRoll < target;
      var payout = payoutFor(target);
      slider.disabled = true;
      rollButton.disabled = true;
      rollButton.textContent = 'Würfelt…';
      status.textContent = 'Zahl unter ' + target + ' gewinnt';
      resultOrb.classList.remove('bounce-result-win', 'bounce-result-lose', 'bounce-result-final');
      cube.classList.remove('bounce-cube-win', 'bounce-cube-lose');
      cube.classList.add('bounce-cube-rolling');
      resultNumber.textContent = '??';
      explosion.innerHTML = '';
      playSound(api, 'flip');
      var ticks = 0;
      ticker = window.setInterval(function () {
        ticks += 1;
        resultNumber.textContent = faceNumber(1 + Math.floor(random(api) * 99));
        if (ticks % 2 === 0) shuffleFaces();
        if (ticks % 4 === 0) playSound(api, 'tick');
      }, 58);
      spinTimer = window.setTimeout(function () {
        spinTimer = 0;
        endRound(win, payout);
      }, 1360);
    }

    slider.addEventListener('input', function () {
      if (playing) return;
      target = clamp(Number(slider.value) || target, MIN_TARGET, MAX_TARGET);
      updateOdds();
    });
    rollButton.addEventListener('click', roll);

    updateOdds();

    return function cleanup() {
      if (ticker) window.clearInterval(ticker);
      if (spinTimer) window.clearTimeout(spinTimer);
      if (particlesTimer) window.clearTimeout(particlesTimer);
      root.innerHTML = '';
      root.classList.remove('bounce-host');
    };
  }

  window.games.plinko = {
    rules: 'Wähle ein Risiko und wirf die Kugel. Sie fällt über zehn Reihen in eines von elf Fächern. Das getroffene Fach zahlt den angezeigten Multiplikator auf deinen Einsatz: Niedrig x0,9 bis x4, Mittel x0,5 bis x8, Hoch x0 bis x16. x0 bedeutet Totalverlust, x1 Einsatz zurück.',
    mount: mountPlinko
  };

  window.games.dice = {
    rules: 'Stelle das Ziel von 2 bis 98 ein. Es wird eine ganze Zahl von 1 bis 100 gewürfelt; liegt sie unter deinem Ziel, gewinnst du. Gewinnchance = Ziel minus 1 Prozent. Die Quote beträgt 97 geteilt durch die Gewinnchance, also x97 bei Ziel 2 bis x1 bei Ziel 98; sonst ist der Einsatz verloren.',
    mount: mountDice
  };
}());

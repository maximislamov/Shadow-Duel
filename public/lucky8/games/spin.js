(function () {
  'use strict';

  window.games = window.games || {};

  var TAU = Math.PI * 2;

  function mod(value, length) {
    return ((value % length) + length) % length;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeOutQuint(t) {
    return 1 - Math.pow(1 - t, 5);
  }

  function smoothstep(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  function roundedRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function makeCanvasRenderer(canvas, heightForWidth, render) {
    var ctx = canvas.getContext('2d');
    var size = { w: 300, h: 200, dpr: 1 };
    var destroyed = false;

    function resize() {
      if (destroyed) return;
      var rect = canvas.getBoundingClientRect();
      var parentWidth = canvas.parentElement ? canvas.parentElement.clientWidth : 0;
      var w = Math.max(260, Math.round(rect.width || parentWidth || 300));
      var h = Math.round(heightForWidth(w));
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.style.height = h + 'px';
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      size.w = w;
      size.h = h;
      size.dpr = dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render();
    }

    var observer = null;
    if (window.ResizeObserver) {
      observer = new ResizeObserver(resize);
      observer.observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }
    resize();

    return {
      size: size,
      ctx: ctx,
      resize: resize,
      render: render,
      destroy: function () {
        destroyed = true;
        if (observer) observer.disconnect();
        else window.removeEventListener('resize', resize);
      }
    };
  }

  function rouletteHeight(width) {
    return Math.min(310, Math.max(194, width * 0.58));
  }

  function slotsHeight(width) {
    return Math.min(300, Math.max(188, width * 0.46));
  }

  /* Roulette */

  var WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  var RED_NUMBERS = { 1: 1, 3: 1, 5: 1, 7: 1, 9: 1, 12: 1, 14: 1, 16: 1, 18: 1, 19: 1, 21: 1, 23: 1, 25: 1, 27: 1, 30: 1, 32: 1, 34: 1, 36: 1 };
  var SEGMENT = TAU / 37;

  function pocketCenter(index) {
    return -Math.PI / 2 + (index + 0.5) * SEGMENT;
  }

  function mountRoulette(root, api) {
    var numberOptions = '';
    for (var n = 0; n <= 36; n += 1) {
      numberOptions += '<option value="' + n + '"' + (n === 7 ? ' selected' : '') + '>' + n + '</option>';
    }

    root.innerHTML =
      '<div class="spin-game spin-roulette">' +
        '<div class="spin-stage spin-wheel-stage">' +
          '<canvas class="spin-canvas spin-wheel-canvas" aria-label="Europäisches Roulette-Rad"></canvas>' +
          '<div class="spin-result-badge" aria-live="polite"></div>' +
        '</div>' +
        '<div class="spin-roulette-panel">' +
          '<div class="spin-betbar" aria-label="Roulette-Einsatz wählen">' +
            '<button type="button" class="spin-choice" data-spin-type="color" data-spin-value="red" aria-pressed="true"><span class="spin-dot spin-dot-red"></span>Rot</button>' +
            '<button type="button" class="spin-choice" data-spin-type="color" data-spin-value="black" aria-pressed="false"><span class="spin-dot spin-dot-black"></span>Schwarz</button>' +
            '<span class="spin-separator" aria-hidden="true"></span>' +
            '<button type="button" class="spin-choice" data-spin-type="parity" data-spin-value="even" aria-pressed="false">Gerade</button>' +
            '<button type="button" class="spin-choice" data-spin-type="parity" data-spin-value="odd" aria-pressed="false">Ungerade</button>' +
            '<span class="spin-separator" aria-hidden="true"></span>' +
            '<label class="spin-number-wrap">Zahl <select class="spin-number-select" aria-label="Zahl wählen">' + numberOptions + '</select></label>' +
          '</div>' +
          '<div class="spin-action-row">' +
            '<div class="spin-selection-copy" aria-live="polite"></div>' +
            '<button type="button" class="primary spin-spin-button">Drehen</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var canvas = root.querySelector('.spin-wheel-canvas');
    var badge = root.querySelector('.spin-result-badge');
    var selectionCopy = root.querySelector('.spin-selection-copy');
    var spinButton = root.querySelector('.spin-spin-button');
    var choices = Array.prototype.slice.call(root.querySelectorAll('.spin-choice'));
    var numberSelect = root.querySelector('.spin-number-select');
    var betControls = choices.concat([numberSelect]);
    var ac = new AbortController();
    var signal = ac.signal;

    var selection = { type: 'color', value: 'red' };
    var wheelRotation = -0.08;
    var ball = { angle: -Math.PI / 2, radiusRatio: 0.705 };
    var running = false;
    var finished = false;
    var settledNumber = null;
    var raf = 0;
    var renderer;

    function selectionLabel() {
      if (selection.type === 'color') return selection.value === 'red' ? 'Rot' : 'Schwarz';
      if (selection.type === 'parity') return selection.value === 'even' ? 'Gerade' : 'Ungerade';
      return 'Zahl ' + selection.value;
    }

    function updateSelectionCopy() {
      var payout = selection.type === 'number' ? '36×' : '2×';
      selectionCopy.innerHTML = 'Einsatz: <strong>' + selectionLabel() + '</strong> · Gewinn ' + payout;
    }

    function updateControls() {
      choices.forEach(function (button) {
        var active = button.getAttribute('data-spin-type') === selection.type && button.getAttribute('data-spin-value') === String(selection.value);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      numberSelect.classList.toggle('spin-number-active', selection.type === 'number');
      updateSelectionCopy();
    }

    function choose(type, value) {
      if (running) return;
      selection = { type: type, value: value };
      updateControls();
    }

    choices.forEach(function (button) {
      button.addEventListener('click', function () {
        choose(button.getAttribute('data-spin-type'), button.getAttribute('data-spin-value'));
      }, { signal: signal });
    });

    numberSelect.addEventListener('change', function () {
      choose('number', Number(numberSelect.value));
    }, { signal: signal });
    numberSelect.addEventListener('click', function () {
      choose('number', Number(numberSelect.value));
    }, { signal: signal });

    function drawWheel() {
      if (!renderer) return;
      var ctx = renderer.ctx;
      var w = renderer.size.w;
      var h = renderer.size.h;
      var cx = w / 2;
      var cy = h * 0.53;
      var radius = Math.min(w * 0.37, h * 0.465);
      var rim = radius * 0.98;
      var pocketOuter = radius * 0.82;
      var pocketInner = radius * 0.535;

      ctx.clearRect(0, 0, w, h);

      var tableGlow = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius * 1.45);
      tableGlow.addColorStop(0, 'rgba(186,255,57,0.10)');
      tableGlow.addColorStop(0.55, 'rgba(107,58,214,0.18)');
      tableGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = tableGlow;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = radius * 0.12;
      ctx.shadowOffsetY = radius * 0.06;
      var rimGradient = ctx.createRadialGradient(cx - radius * 0.25, cy - radius * 0.3, radius * 0.2, cx, cy, rim);
      rimGradient.addColorStop(0, '#8d5b32');
      rimGradient.addColorStop(0.42, '#4d2a20');
      rimGradient.addColorStop(0.77, '#1d1434');
      rimGradient.addColorStop(1, '#080713');
      ctx.fillStyle = rimGradient;
      ctx.beginPath();
      ctx.arc(cx, cy, rim, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.lineWidth = Math.max(2, radius * 0.025);
      ctx.strokeStyle = '#d7ad4e';
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.93, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = Math.max(1, radius * 0.011);
      ctx.strokeStyle = 'rgba(255,255,255,0.32)';
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.885, 0, TAU);
      ctx.stroke();

      for (var i = 0; i < 37; i += 1) {
        var number = WHEEL_ORDER[i];
        var a0 = wheelRotation + i * SEGMENT - Math.PI / 2;
        var a1 = a0 + SEGMENT;
        var isRed = !!RED_NUMBERS[number];
        var fill = number === 0 ? '#079a68' : isRed ? '#d91f52' : '#17192b';
        if (settledNumber === number) fill = number === 0 ? '#11d88e' : isRed ? '#ff386f' : '#303757';

        ctx.beginPath();
        ctx.arc(cx, cy, pocketOuter, a0, a1);
        ctx.arc(cx, cy, pocketInner, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = 'rgba(238,213,151,0.66)';
        ctx.lineWidth = Math.max(0.8, radius * 0.008);
        ctx.stroke();

        var textAngle = a0 + SEGMENT / 2;
        var textRadius = radius * 0.69;
        ctx.save();
        ctx.translate(cx + Math.cos(textAngle) * textRadius, cy + Math.sin(textAngle) * textRadius);
        ctx.rotate(textAngle + Math.PI / 2);
        ctx.font = '800 ' + Math.max(9, radius * 0.105) + 'px Barlow, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff8dc';
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 2;
        ctx.fillText(String(number), 0, 0);
        ctx.restore();
      }

      var ringGradient = ctx.createRadialGradient(cx, cy, pocketInner * 0.25, cx, cy, pocketInner);
      ringGradient.addColorStop(0, '#f2cf75');
      ringGradient.addColorStop(0.28, '#4c286e');
      ringGradient.addColorStop(0.7, '#19152f');
      ringGradient.addColorStop(1, '#070711');
      ctx.fillStyle = ringGradient;
      ctx.beginPath();
      ctx.arc(cx, cy, pocketInner * 0.97, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#c99c45';
      ctx.lineWidth = Math.max(1.5, radius * 0.015);
      ctx.stroke();

      for (var spoke = 0; spoke < 4; spoke += 1) {
        var sa = wheelRotation * 0.35 + spoke * Math.PI / 2 + Math.PI / 4;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(sa);
        var sg = ctx.createLinearGradient(0, -radius * 0.035, 0, radius * 0.035);
        sg.addColorStop(0, '#ffe59b');
        sg.addColorStop(0.5, '#a76b2d');
        sg.addColorStop(1, '#5a2d1d');
        ctx.fillStyle = sg;
        roundedRect(ctx, -radius * 0.055, -pocketInner * 0.76, radius * 0.11, pocketInner * 0.7, radius * 0.04);
        ctx.fill();
        ctx.restore();
      }

      var centerGradient = ctx.createRadialGradient(cx - radius * 0.07, cy - radius * 0.1, 1, cx, cy, radius * 0.27);
      centerGradient.addColorStop(0, '#fff2aa');
      centerGradient.addColorStop(0.38, '#c88932');
      centerGradient.addColorStop(1, '#5a2d1d');
      ctx.fillStyle = centerGradient;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.23, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,244,190,0.72)';
      ctx.lineWidth = Math.max(1, radius * 0.012);
      ctx.stroke();

      for (var stud = 0; stud < 12; stud += 1) {
        var a = stud * TAU / 12;
        var sx = cx + Math.cos(a) * radius * 0.89;
        var sy = cy + Math.sin(a) * radius * 0.89;
        ctx.fillStyle = stud % 2 ? '#baff39' : '#f4ca64';
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.4, radius * 0.014), 0, TAU);
        ctx.fill();
      }

      var pointerY = cy - radius * 1.02;
      ctx.save();
      ctx.shadowColor = 'rgba(186,255,57,0.55)';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#baff39';
      ctx.beginPath();
      ctx.moveTo(cx, pointerY + radius * 0.1);
      ctx.lineTo(cx - radius * 0.055, pointerY - radius * 0.015);
      ctx.lineTo(cx + radius * 0.055, pointerY - radius * 0.015);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      var ballRadius = radius * ball.radiusRatio;
      var bx = cx + Math.cos(ball.angle) * ballRadius;
      var by = cy + Math.sin(ball.angle) * ballRadius;
      var br = Math.max(3.5, radius * 0.043);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = br * 0.8;
      ctx.shadowOffsetY = br * 0.45;
      var ballGradient = ctx.createRadialGradient(bx - br * 0.35, by - br * 0.38, br * 0.1, bx, by, br);
      ballGradient.addColorStop(0, '#ffffff');
      ballGradient.addColorStop(0.42, '#e9edf8');
      ballGradient.addColorStop(1, '#8990aa');
      ctx.fillStyle = ballGradient;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    renderer = makeCanvasRenderer(canvas, rouletteHeight, drawWheel);
    updateControls();

    function lockControls(lock) {
      betControls.forEach(function (control) { control.disabled = lock; });
      spinButton.disabled = lock;
      spinButton.textContent = lock ? 'Läuft …' : 'Drehen';
    }

    function hasWon(number) {
      if (selection.type === 'number') return number === Number(selection.value);
      if (number === 0) return false;
      if (selection.type === 'color') {
        return selection.value === 'red' ? !!RED_NUMBERS[number] : !RED_NUMBERS[number];
      }
      return selection.value === 'even' ? number % 2 === 0 : number % 2 === 1;
    }

    function completeSpin(number) {
      if (finished) return;
      finished = true;
      running = false;
      settledNumber = number;
      var win = hasWon(number);
      var multiplier = win ? (selection.type === 'number' ? 36 : 2) : 0;
      var color = number === 0 ? 'Grün' : RED_NUMBERS[number] ? 'Rot' : 'Schwarz';
      var label = number + ' ' + color;
      badge.textContent = label;
      badge.classList.remove('spin-badge-show');
      void badge.offsetWidth;
      badge.classList.add('spin-badge-show');
      lockControls(false);
      if (api.sound) api.sound('flip');
      api.finish(multiplier, label);
      drawWheel();
    }

    function spin() {
      if (running) return;
      var outcome = Math.floor(api.random() * 37);
      var outcomeIndex = WHEEL_ORDER.indexOf(outcome);
      var startRotation = wheelRotation;
      var endRotation = startRotation + (4.2 + api.random() * 1.8) * TAU;
      var startAngle = ball.angle;
      var startRadius = ball.radiusRatio;
      var finalAngleAbsolute = pocketCenter(outcomeIndex) + endRotation;
      var finalAngle = finalAngleAbsolute;
      while (finalAngle > startAngle - 6.4 * TAU) finalAngle -= TAU;
      var duration = 4050 + api.random() * 350;
      var startedAt = 0;
      var lastPocket = -1;
      var lastTick = 0;

      var wager = api.start();
      if (!wager) return;

      running = true;
      finished = false;
      settledNumber = null;
      badge.classList.remove('spin-badge-show');
      lockControls(true);

      function frame(now) {
        if (!running) return;
        if (!startedAt) startedAt = now;
        var raw = Math.min(1, (now - startedAt) / duration);
        var wheelEase = easeOutCubic(raw);
        var ballEase = easeOutQuint(raw);
        wheelRotation = lerp(startRotation, endRotation, wheelEase);
        ball.angle = lerp(startAngle, finalAngle, ballEase);

        if (raw < 0.16) {
          ball.radiusRatio = lerp(startRadius, 0.94, smoothstep(raw / 0.16));
        } else if (raw < 0.69) {
          ball.radiusRatio = 0.94;
        } else {
          ball.radiusRatio = lerp(0.94, 0.705, smoothstep((raw - 0.69) / 0.31));
        }

        if (api.sound && now - lastTick > 58) {
          var relative = mod(ball.angle - wheelRotation + Math.PI / 2, TAU);
          var pocket = Math.floor(relative / SEGMENT) % 37;
          if (pocket !== lastPocket) {
            lastPocket = pocket;
            lastTick = now;
            api.sound('tick');
          }
        }

        drawWheel();
        if (raw < 1) {
          raf = requestAnimationFrame(frame);
        } else {
          wheelRotation = mod(endRotation, TAU);
          ball.angle = mod(finalAngleAbsolute, TAU);
          ball.radiusRatio = 0.705;
          completeSpin(outcome);
        }
      }

      raf = requestAnimationFrame(frame);
    }

    spinButton.addEventListener('click', spin, { signal: signal });

    return function cleanupRoulette() {
      ac.abort();
      if (raf) cancelAnimationFrame(raf);
      running = false;
      if (renderer) renderer.destroy();
    };
  }

  /* Slots */

  var SLOT_PAYOUTS = {
    seven: 25,
    bell: 12,
    melon: 9,
    grapes: 7,
    orange: 6,
    lemon: 5,
    plum: 4,
    cherry: 3
  };

  var SLOT_BASE_STRIP = ['seven', 'cherry', 'plum', 'bell', 'lemon', 'melon', 'orange', 'grapes', 'cherry', 'plum', 'lemon', 'melon', 'orange', 'grapes', 'bell', 'cherry', 'plum', 'lemon', 'melon', 'orange', 'grapes', 'seven', 'cherry', 'plum'];

  function rotateStrip(strip, amount) {
    return strip.slice(amount).concat(strip.slice(0, amount));
  }

  function drawSeven(ctx, s) {
    var g = ctx.createLinearGradient(0, -s * 0.43, 0, s * 0.4);
    g.addColorStop(0, '#ffec79');
    g.addColorStop(0.26, '#ff3867');
    g.addColorStop(1, '#a80e3f');
    ctx.font = '900 ' + s * 1.02 + 'px Barlow, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(91,0,39,0.48)';
    ctx.shadowBlur = s * 0.08;
    ctx.lineWidth = s * 0.13;
    ctx.strokeStyle = '#ffe16d';
    ctx.strokeText('7', 0, s * 0.02);
    ctx.fillStyle = g;
    ctx.fillText('7', 0, s * 0.02);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.48;
    ctx.fillStyle = '#fff';
    ctx.font = '900 ' + s * 0.95 + 'px Barlow, Arial, sans-serif';
    ctx.fillText('7', -s * 0.025, -s * 0.025);
    ctx.globalAlpha = 1;
  }

  function drawBell(ctx, s) {
    var g = ctx.createLinearGradient(-s * 0.25, -s * 0.4, s * 0.3, s * 0.38);
    g.addColorStop(0, '#fff1a6');
    g.addColorStop(0.35, '#f5bc35');
    g.addColorStop(0.74, '#b66b16');
    g.addColorStop(1, '#75400e');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#6b360b';
    ctx.lineWidth = s * 0.035;
    ctx.beginPath();
    ctx.moveTo(-s * 0.33, s * 0.24);
    ctx.bezierCurveTo(-s * 0.31, -s * 0.02, -s * 0.19, -s * 0.32, 0, -s * 0.34);
    ctx.bezierCurveTo(s * 0.19, -s * 0.32, s * 0.31, -s * 0.02, s * 0.33, s * 0.24);
    ctx.quadraticCurveTo(s * 0.16, s * 0.34, 0, s * 0.34);
    ctx.quadraticCurveTo(-s * 0.16, s * 0.34, -s * 0.33, s * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe999';
    ctx.beginPath();
    ctx.ellipse(0, s * 0.25, s * 0.34, s * 0.095, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(107,54,11,0.75)';
    ctx.stroke();
    ctx.fillStyle = '#7d3e0d';
    ctx.beginPath();
    ctx.arc(0, s * 0.4, s * 0.095, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.66)';
    ctx.lineWidth = s * 0.035;
    ctx.beginPath();
    ctx.moveTo(-s * 0.14, -s * 0.22);
    ctx.quadraticCurveTo(-s * 0.23, -s * 0.02, -s * 0.2, s * 0.13);
    ctx.stroke();
    ctx.fillStyle = '#ffeaa0';
    ctx.beginPath();
    ctx.arc(0, -s * 0.39, s * 0.075, 0, TAU);
    ctx.fill();
  }

  function drawCherry(ctx, s) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#2f8a47';
    ctx.lineWidth = s * 0.045;
    ctx.beginPath();
    ctx.moveTo(-s * 0.16, s * 0.02);
    ctx.bezierCurveTo(-s * 0.1, -s * 0.24, s * 0.05, -s * 0.34, s * 0.18, -s * 0.4);
    ctx.moveTo(s * 0.16, s * 0.08);
    ctx.bezierCurveTo(s * 0.15, -s * 0.15, s * 0.18, -s * 0.3, s * 0.18, -s * 0.4);
    ctx.stroke();
    ctx.fillStyle = '#48b95c';
    ctx.beginPath();
    ctx.ellipse(s * 0.27, -s * 0.34, s * 0.18, s * 0.08, -0.35, 0, TAU);
    ctx.fill();

    function cherry(x, y, r) {
      var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.12, x, y, r);
      g.addColorStop(0, '#ff9aa8');
      g.addColorStop(0.32, '#f0184f');
      g.addColorStop(1, '#8b0731');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.beginPath();
      ctx.ellipse(x - r * 0.34, y - r * 0.37, r * 0.17, r * 0.1, -0.6, 0, TAU);
      ctx.fill();
    }

    cherry(-s * 0.18, s * 0.18, s * 0.24);
    cherry(s * 0.17, s * 0.23, s * 0.27);
  }

  function drawLemon(ctx, s) {
    ctx.save();
    ctx.rotate(-0.42);
    var g = ctx.createLinearGradient(-s * 0.35, -s * 0.2, s * 0.34, s * 0.22);
    g.addColorStop(0, '#fff58d');
    g.addColorStop(0.5, '#ffd728');
    g.addColorStop(1, '#d99b00');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#b98200';
    ctx.lineWidth = s * 0.025;
    ctx.beginPath();
    ctx.moveTo(-s * 0.43, 0);
    ctx.bezierCurveTo(-s * 0.34, -s * 0.3, s * 0.24, -s * 0.31, s * 0.43, 0);
    ctx.bezierCurveTo(s * 0.24, s * 0.31, -s * 0.34, s * 0.3, -s * 0.43, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.36)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.08, -s * 0.1, s * 0.2, s * 0.065, -0.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(164,112,0,0.24)';
    [-0.18, 0.02, 0.2].forEach(function (x, i) {
      ctx.beginPath();
      ctx.arc(s * x, s * (i % 2 ? 0.1 : 0.02), s * 0.018, 0, TAU);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawOrange(ctx, s) {
    var g = ctx.createRadialGradient(-s * 0.16, -s * 0.18, s * 0.08, 0, 0, s * 0.39);
    g.addColorStop(0, '#ffd37a');
    g.addColorStop(0.42, '#ff8d1f');
    g.addColorStop(1, '#cf4b00');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, s * 0.05, s * 0.36, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#a83a00';
    ctx.lineWidth = s * 0.025;
    ctx.stroke();
    ctx.strokeStyle = '#6f4112';
    ctx.lineWidth = s * 0.045;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.29);
    ctx.quadraticCurveTo(s * 0.02, -s * 0.4, s * 0.1, -s * 0.43);
    ctx.stroke();
    ctx.fillStyle = '#3aa856';
    ctx.beginPath();
    ctx.ellipse(s * 0.17, -s * 0.36, s * 0.17, s * 0.08, 0.35, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(122,49,0,0.25)';
    [[-0.12, 0.0], [0.1, 0.08], [-0.02, 0.2], [0.16, -0.1], [-0.2, 0.15]].forEach(function (p) {
      ctx.beginPath();
      ctx.arc(s * p[0], s * p[1], s * 0.018, 0, TAU);
      ctx.fill();
    });
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.13, -s * 0.11, s * 0.11, s * 0.055, -0.65, 0, TAU);
    ctx.fill();
  }

  function drawPlum(ctx, s) {
    ctx.save();
    ctx.rotate(0.18);
    var g = ctx.createRadialGradient(-s * 0.15, -s * 0.18, s * 0.06, 0, 0, s * 0.4);
    g.addColorStop(0, '#d98cff');
    g.addColorStop(0.42, '#8432c7');
    g.addColorStop(1, '#401365');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.06, s * 0.32, s * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#2c0c4d';
    ctx.lineWidth = s * 0.025;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(42,8,75,0.38)';
    ctx.lineWidth = s * 0.028;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.28);
    ctx.bezierCurveTo(-s * 0.07, -s * 0.06, -s * 0.05, s * 0.16, 0, s * 0.36);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.13, -s * 0.13, s * 0.09, s * 0.16, -0.35, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#593015';
    ctx.lineWidth = s * 0.04;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.29);
    ctx.quadraticCurveTo(s * 0.04, -s * 0.42, s * 0.12, -s * 0.45);
    ctx.stroke();
    ctx.fillStyle = '#4ebd61';
    ctx.beginPath();
    ctx.ellipse(s * 0.18, -s * 0.36, s * 0.15, s * 0.07, 0.3, 0, TAU);
    ctx.fill();
  }

  function drawGrapes(ctx, s) {
    ctx.strokeStyle = '#5e3517';
    ctx.lineWidth = s * 0.04;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.3);
    ctx.lineTo(s * 0.08, -s * 0.44);
    ctx.stroke();
    ctx.fillStyle = '#48aa58';
    ctx.beginPath();
    ctx.ellipse(s * 0.17, -s * 0.36, s * 0.16, s * 0.075, 0.25, 0, TAU);
    ctx.fill();

    var grapes = [[0, -0.22], [-0.17, -0.08], [0.17, -0.08], [-0.1, 0.1], [0.1, 0.1], [-0.05, 0.28], [0.16, 0.27]];
    grapes.forEach(function (p, index) {
      var x = s * p[0];
      var y = s * p[1];
      var r = s * (index > 4 ? 0.13 : 0.15);
      var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      g.addColorStop(0, '#d998ff');
      g.addColorStop(0.45, '#8231c8');
      g.addColorStop(1, '#3c1264');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(x - r * 0.3, y - r * 0.34, r * 0.18, 0, TAU);
      ctx.fill();
    });
  }

  function drawMelon(ctx, s) {
    ctx.save();
    ctx.rotate(0.06);
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#16834d';
    ctx.beginPath();
    ctx.moveTo(-s * 0.42, s * 0.28);
    ctx.lineTo(s * 0.42, s * 0.28);
    ctx.lineTo(0, -s * 0.39);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b9f27b';
    ctx.beginPath();
    ctx.moveTo(-s * 0.36, s * 0.23);
    ctx.lineTo(s * 0.36, s * 0.23);
    ctx.lineTo(0, -s * 0.33);
    ctx.closePath();
    ctx.fill();
    var g = ctx.createLinearGradient(0, -s * 0.28, 0, s * 0.24);
    g.addColorStop(0, '#ff5e65');
    g.addColorStop(1, '#d8123e');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, s * 0.17);
    ctx.lineTo(s * 0.3, s * 0.17);
    ctx.lineTo(0, -s * 0.27);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2d1025';
    [[0, -0.08], [-0.11, 0.04], [0.11, 0.04], [-0.04, 0.12], [0.05, 0.12]].forEach(function (p) {
      ctx.beginPath();
      ctx.ellipse(s * p[0], s * p[1], s * 0.022, s * 0.038, 0.15, 0, TAU);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawSymbol(ctx, id, cx, cy, size, scale) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(20,8,40,0.28)';
    ctx.shadowBlur = size * 0.06;
    ctx.shadowOffsetY = size * 0.035;
    if (id === 'seven') drawSeven(ctx, size);
    else if (id === 'bell') drawBell(ctx, size);
    else if (id === 'cherry') drawCherry(ctx, size);
    else if (id === 'lemon') drawLemon(ctx, size);
    else if (id === 'orange') drawOrange(ctx, size);
    else if (id === 'plum') drawPlum(ctx, size);
    else if (id === 'grapes') drawGrapes(ctx, size);
    else drawMelon(ctx, size);
    ctx.restore();
  }

  function mountSlots(root, api) {
    root.innerHTML =
      '<div class="spin-game spin-slots">' +
        '<div class="spin-stage spin-slot-stage">' +
          '<canvas class="spin-canvas spin-slot-canvas" aria-label="Lucky 7 Spielautomat"></canvas>' +
        '</div>' +
        '<div class="spin-slot-panel">' +
          '<div class="spin-slot-status" aria-live="polite">Bereit · 3×7 zahlt 25×</div>' +
          '<button type="button" class="primary spin-slot-button">Drehen</button>' +
        '</div>' +
      '</div>';

    var canvas = root.querySelector('.spin-slot-canvas');
    var button = root.querySelector('.spin-slot-button');
    var status = root.querySelector('.spin-slot-status');
    var ac = new AbortController();
    var signal = ac.signal;
    var strips = [SLOT_BASE_STRIP, rotateStrip(SLOT_BASE_STRIP, 8), rotateStrip(SLOT_BASE_STRIP, 16)];
    var reels = strips.map(function (strip, index) {
      return {
        strip: strip,
        pos: index * 5,
        startPos: index * 5,
        endPos: index * 5,
        delay: 0,
        duration: 0,
        finalSymbol: strip[index * 5],
        done: true,
        doneAt: 0
      };
    });
    var running = false;
    var finished = false;
    var raf = 0;
    var renderer;
    var flashUntil = 0;
    var winFlash = false;

    function drawReel(ctx, reel, x, y, w, h, now) {
      var frameGradient = ctx.createLinearGradient(x, y, x, y + h);
      frameGradient.addColorStop(0, '#f0c65f');
      frameGradient.addColorStop(0.45, '#71401d');
      frameGradient.addColorStop(1, '#2a173d');
      roundedRect(ctx, x - 4, y - 4, w + 8, h + 8, 15);
      ctx.fillStyle = frameGradient;
      ctx.fill();

      roundedRect(ctx, x, y, w, h, 11);
      var innerGradient = ctx.createLinearGradient(x, y, x, y + h);
      innerGradient.addColorStop(0, '#fff8df');
      innerGradient.addColorStop(0.52, '#f4e5bb');
      innerGradient.addColorStop(1, '#c8a56f');
      ctx.fillStyle = innerGradient;
      ctx.fill();

      ctx.save();
      roundedRect(ctx, x + 2, y + 2, w - 4, h - 4, 9);
      ctx.clip();

      var stripLength = reel.strip.length;
      var symbolHeight = h / 2.62;
      var centerY = y + h / 2;
      var centerIndex = Math.floor(reel.pos);
      var fraction = reel.pos - centerIndex;
      var symbolSize = Math.min(symbolHeight * 0.86, w * 0.52);

      for (var row = -2; row <= 2; row += 1) {
        var index = mod(centerIndex + row, stripLength);
        var yy = centerY + (row - fraction) * symbolHeight;
        if (yy < y - symbolHeight || yy > y + h + symbolHeight) continue;
        var scale = 1;
        if (reel.done && now - reel.doneAt < 190) {
          var bt = (now - reel.doneAt) / 190;
          scale = 1 + Math.sin(bt * Math.PI) * 0.1;
        }
        drawSymbol(ctx, reel.strip[index], x + w / 2, yy, symbolSize, scale);
      }

      if (!reel.done) {
        var blur = ctx.createLinearGradient(x, y, x, y + h);
        blur.addColorStop(0, 'rgba(255,255,255,0.34)');
        blur.addColorStop(0.5, 'rgba(255,255,255,0.03)');
        blur.addColorStop(1, 'rgba(86,43,123,0.2)');
        ctx.fillStyle = blur;
        ctx.fillRect(x, y, w, h);
      }

      var shade = ctx.createLinearGradient(x, y, x, y + h);
      shade.addColorStop(0, 'rgba(32,14,47,0.46)');
      shade.addColorStop(0.2, 'rgba(32,14,47,0)');
      shade.addColorStop(0.8, 'rgba(32,14,47,0)');
      shade.addColorStop(1, 'rgba(32,14,47,0.48)');
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, w, h);

      var glass = ctx.createLinearGradient(x, y, x + w, y + h);
      glass.addColorStop(0, 'rgba(255,255,255,0.28)');
      glass.addColorStop(0.24, 'rgba(255,255,255,0.05)');
      glass.addColorStop(0.5, 'rgba(255,255,255,0)');
      glass.addColorStop(1, 'rgba(255,255,255,0.14)');
      ctx.fillStyle = glass;
      ctx.fillRect(x, y, w, h);
      ctx.restore();

      ctx.strokeStyle = 'rgba(255,238,177,0.68)';
      ctx.lineWidth = 1.5;
      roundedRect(ctx, x + 1, y + 1, w - 2, h - 2, 10);
      ctx.stroke();
    }

    function drawSlots() {
      if (!renderer) return;
      var ctx = renderer.ctx;
      var w = renderer.size.w;
      var h = renderer.size.h;
      var now = performance.now();
      ctx.clearRect(0, 0, w, h);

      var glow = ctx.createRadialGradient(w / 2, h * 0.5, 10, w / 2, h * 0.5, w * 0.55);
      glow.addColorStop(0, 'rgba(255,92,214,0.18)');
      glow.addColorStop(0.55, 'rgba(96,50,190,0.18)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      var bodyX = w * 0.025;
      var bodyY = h * 0.035;
      var bodyW = w * 0.95;
      var bodyH = h * 0.92;
      var bodyGradient = ctx.createLinearGradient(0, bodyY, 0, bodyY + bodyH);
      bodyGradient.addColorStop(0, '#4c237e');
      bodyGradient.addColorStop(0.48, '#241448');
      bodyGradient.addColorStop(1, '#100b27');
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 8;
      roundedRect(ctx, bodyX, bodyY, bodyW, bodyH, Math.min(26, h * 0.09));
      ctx.fillStyle = bodyGradient;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = winFlash && now < flashUntil ? '#baff39' : 'rgba(255,92,214,0.56)';
      ctx.lineWidth = Math.max(1.5, h * 0.008);
      roundedRect(ctx, bodyX + 1, bodyY + 1, bodyW - 2, bodyH - 2, Math.min(25, h * 0.085));
      ctx.stroke();

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.max(22, h * 0.13) + 'px Barlow, Arial, sans-serif';
      ctx.shadowColor = winFlash && now < flashUntil ? '#baff39' : '#ff5cd6';
      ctx.shadowBlur = 16;
      ctx.lineWidth = Math.max(2, h * 0.012);
      ctx.strokeStyle = '#341044';
      ctx.strokeText('LUCKY 7', w / 2, h * 0.155);
      var titleGradient = ctx.createLinearGradient(0, h * 0.08, 0, h * 0.22);
      titleGradient.addColorStop(0, '#fff9a8');
      titleGradient.addColorStop(0.45, '#baff39');
      titleGradient.addColorStop(1, '#37d889');
      ctx.fillStyle = titleGradient;
      ctx.fillText('LUCKY 7', w / 2, h * 0.155);
      ctx.restore();

      var margin = w * 0.06;
      var gap = Math.max(7, w * 0.018);
      var reelY = h * 0.285;
      var reelH = h * 0.59;
      var reelW = (w - margin * 2 - gap * 2) / 3;
      for (var i = 0; i < 3; i += 1) {
        drawReel(ctx, reels[i], margin + i * (reelW + gap), reelY, reelW, reelH, now);
      }

      var payY = reelY + reelH / 2;
      ctx.save();
      ctx.strokeStyle = winFlash && now < flashUntil ? '#baff39' : 'rgba(186,255,57,0.62)';
      ctx.lineWidth = Math.max(1.5, h * 0.007);
      ctx.shadowColor = '#baff39';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(margin - w * 0.018, payY);
      ctx.lineTo(margin + reelW * 3 + gap * 2 + w * 0.018, payY);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      [margin - w * 0.028, margin + reelW * 3 + gap * 2 + w * 0.028].forEach(function (x, index) {
        ctx.beginPath();
        if (index === 0) {
          ctx.moveTo(x + w * 0.014, payY);
          ctx.lineTo(x - w * 0.004, payY - h * 0.027);
          ctx.lineTo(x - w * 0.004, payY + h * 0.027);
        } else {
          ctx.moveTo(x - w * 0.014, payY);
          ctx.lineTo(x + w * 0.004, payY - h * 0.027);
          ctx.lineTo(x + w * 0.004, payY + h * 0.027);
        }
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();

      for (var bulb = 0; bulb < 9; bulb += 1) {
        var bx = bodyX + bodyW * (0.13 + bulb * 0.0925);
        var by = bodyY + bodyH * 0.925;
        var on = (bulb + Math.floor(now / 280)) % 2 === 0;
        ctx.fillStyle = on ? '#baff39' : '#ff5cd6';
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = on ? 8 : 4;
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(2, h * 0.012), 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      if (winFlash && now < flashUntil) {
        renderer.renderSoon = true;
      }
    }

    renderer = makeCanvasRenderer(canvas, slotsHeight, drawSlots);

    function describeResult(finals) {
      var counts = {};
      finals.forEach(function (id) { counts[id] = (counts[id] || 0) + 1; });
      var ids = Object.keys(counts);
      if (ids.length === 1) {
        var triple = ids[0];
        return { multiplier: SLOT_PAYOUTS[triple], label: '3×' + symbolLabel(triple), win: true };
      }
      for (var i = 0; i < ids.length; i += 1) {
        if (counts[ids[i]] === 2) {
          var pair = ids[i];
          return { multiplier: pair === 'seven' ? 4 : 1.5, label: '2×' + symbolLabel(pair), win: true };
        }
      }
      return { multiplier: 0, label: 'Kein Gewinn', win: false };
    }

    function symbolLabel(id) {
      return {
        seven: '7',
        bell: 'Glocke',
        melon: 'Melone',
        grapes: 'Trauben',
        orange: 'Orange',
        lemon: 'Zitrone',
        plum: 'Pflaume',
        cherry: 'Kirsche'
      }[id] || id;
    }

    function finishSpin(finals) {
      if (finished) return;
      finished = true;
      running = false;
      var result = describeResult(finals);
      var multText = String(result.multiplier).replace('.', ',');
      status.innerHTML = result.win ? '<strong>' + result.label + '</strong> · ' + multText + '×' : 'Kein Gewinn · nochmal';
      status.classList.remove('spin-status-win');
      void status.offsetWidth;
      if (result.win) status.classList.add('spin-status-win');
      button.disabled = false;
      button.textContent = 'Drehen';
      winFlash = result.win;
      flashUntil = performance.now() + 1350;
      if (api.sound) api.sound(result.win ? 'flip' : 'pop');
      api.finish(result.multiplier, result.label);
      drawSlots();
    }

    function spin() {
      if (running) return;

      var finals = [];
      var plan = reels.map(function (reel) {
        var length = reel.strip.length;
        var slot = Math.floor(api.random() * length);
        var current = mod(reel.pos, length);
        var alignment = mod(slot - current, length);
        var turns = 4 + Math.floor(api.random() * 2);
        return {
          slot: slot,
          endPos: reel.pos + turns * length + alignment,
          finalSymbol: reel.strip[slot]
        };
      });
      finals = plan.map(function (item) { return item.finalSymbol; });

      var wager = api.start();
      if (!wager) return;

      running = true;
      finished = false;
      winFlash = false;
      button.disabled = true;
      button.textContent = 'Läuft …';
      status.classList.remove('spin-status-win');
      status.textContent = 'Walzen laufen …';

      var startTime = 0;
      reels.forEach(function (reel, index) {
        reel.startPos = reel.pos;
        reel.endPos = plan[index].endPos + index * reel.strip.length;
        reel.finalSymbol = plan[index].finalSymbol;
        reel.delay = index * 330;
        reel.duration = 1680 + index * 300;
        reel.done = false;
        reel.doneAt = 0;
      });

      var completionTimerStarted = 0;

      function frame(now) {
        if (!running) return;
        if (!startTime) startTime = now;
        var allDone = true;
        var lastDoneAt = 0;
        reels.forEach(function (reel) {
          var local = (now - startTime - reel.delay) / reel.duration;
          if (local < 0) local = 0;
          if (local >= 1) {
            if (!reel.done) {
              reel.pos = reel.endPos;
              reel.done = true;
              reel.doneAt = now;
              if (api.sound) api.sound('pop');
            }
          } else {
            allDone = false;
            var eased = easeOutCubic(local);
            reel.pos = lerp(reel.startPos, reel.endPos, eased);
          }
          if (reel.doneAt) lastDoneAt = Math.max(lastDoneAt, reel.doneAt);
        });

        drawSlots();
        if (!allDone) {
          raf = requestAnimationFrame(frame);
        } else if (!completionTimerStarted) {
          completionTimerStarted = now;
          raf = requestAnimationFrame(frame);
        } else if (now - completionTimerStarted < 420) {
          raf = requestAnimationFrame(frame);
        } else {
          reels.forEach(function (reel) {
            reel.pos = mod(reel.pos, reel.strip.length);
          });
          finishSpin(finals);
        }
      }

      raf = requestAnimationFrame(frame);
    }

    button.addEventListener('click', spin, { signal: signal });

    return function cleanupSlots() {
      ac.abort();
      if (raf) cancelAnimationFrame(raf);
      running = false;
      if (renderer) renderer.destroy();
    };
  }

  window.games.roulette = {
    rules: 'Europäisches Roulette mit einer Null. Setze auf Rot/Schwarz oder Gerade/Ungerade: Ein Gewinn bringt Einsatz ×2 zurück. Setze auf eine Zahl von 0 bis 36: Ein Gewinn bringt Einsatz ×36 zurück. Bei der 0 verlieren Farb- und Paritätswetten. Nur Spielgeld.',
    mount: mountRoulette
  };

  window.games.slots = {
    rules: 'Lucky 7 mit drei Walzen; Gewinne gelten auf der Mittellinie. 3×7 zahlt 25×, 3×Glocke 12×, Melone 9×, Trauben 7×, Orange 6×, Zitrone 5×, Pflaume 4× und Kirsche 3×. Zwei 7en zahlen 4×, jedes andere Paar 1,5×. Nur Spielgeld.',
    mount: mountSlots
  };
}());

(function () {
  'use strict';

  var games = window.games = window.games || {};

  function listen(list, target, type, fn) {
    target.addEventListener(type, fn);
    list.push([target, type, fn]);
  }

  function unlistenAll(list) {
    for (var i = 0; i < list.length; i++) {
      list[i][0].removeEventListener(list[i][1], list[i][2]);
    }
    list.length = 0;
  }

  function randomValue(api) {
    if (api && typeof api.random === 'function') return api.random();
    return Math.random();
  }

  function playSound(api, name) {
    if (api && typeof api.sound === 'function') {
      try { api.sound(name); } catch (err) { }
    }
  }

  function fmtNumber(value, digits) {
    if (!isFinite(value)) return '∞';
    return Number(value).toLocaleString('de-DE', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }

  function fmtMult(value) {
    return fmtNumber(value, 2) + '×';
  }

  function fmtWin(value) {
    return fmtNumber(value, 2);
  }

  games.crash = {
    rules: 'Rakete starten und vor dem zufälligen Crash auszahlen. Der Multiplikator beginnt bei 1,00× und kann bis 50× steigen. Auszahlung = Einsatz × Multiplikator beim Aussteigen; bei einem Crash ist der Einsatz verloren. Der Crashpunkt wird zufällig mit etwa 3 % Hausanteil bestimmt.',
    mount: function (root, api) {
      var listeners = [];
      var raf = 0;
      var points = [];
      var inRound = false;
      var settled = false;
      var finished = false;
      var wager = 0;
      var crashPoint = 1;
      var current = 1;
      var startTime = 0;
      var lastTick = 1;
      var lastX = 7;
      var lastY = 88;
      var maxMultiplier = 50;

      root.innerHTML = '' +
        '<div class="risk-crash" data-state="idle">' +
          '<div class="risk-crash-hud">' +
            '<div class="risk-hud-card risk-hud-main">' +
              '<span class="risk-hud-label">Multiplikator</span>' +
              '<strong class="risk-multiplier">1,00×</strong>' +
            '</div>' +
            '<div class="risk-hud-card">' +
              '<span class="risk-hud-label">Auszahlung</span>' +
              '<strong class="risk-win">0,00</strong>' +
            '</div>' +
            '<div class="risk-hud-card risk-hud-status">' +
              '<span class="risk-hud-label">Status</span>' +
              '<strong class="risk-status">Bereit</strong>' +
            '</div>' +
          '</div>' +
          '<div class="risk-stage">' +
            '<div class="risk-space risk-stars-a"></div>' +
            '<div class="risk-space risk-stars-b"></div>' +
            '<div class="risk-radar"></div>' +
            '<svg class="risk-curve-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
              '<path class="risk-curve-ghost" d=""></path>' +
              '<path class="risk-curve-live" d="M 7 88"></path>' +
              '<circle class="risk-curve-dot" cx="7" cy="88" r="1.8"></circle>' +
            '</svg>' +
            '<div class="risk-rocket" aria-hidden="true">' +
              '<svg class="risk-rocket-svg" viewBox="0 0 120 120">' +
                '<g class="risk-smoke-clouds">' +
                  '<circle class="risk-smoke risk-smoke-one" cx="44" cy="101" r="8"></circle>' +
                  '<circle class="risk-smoke risk-smoke-two" cx="60" cy="108" r="10"></circle>' +
                  '<circle class="risk-smoke risk-smoke-three" cx="76" cy="101" r="7"></circle>' +
                '</g>' +
                '<path class="risk-flame risk-flame-outer" d="M60 108 C49 95 51 82 60 70 C69 82 71 95 60 108 Z"></path>' +
                '<path class="risk-flame risk-flame-inner" d="M60 101 C55 92 56 84 60 77 C64 84 65 92 60 101 Z"></path>' +
                '<path class="risk-fin risk-fin-left" d="M48 67 L29 88 L48 82 Z"></path>' +
                '<path class="risk-fin risk-fin-right" d="M72 67 L91 88 L72 82 Z"></path>' +
                '<path class="risk-rocket-body" d="M60 7 C74 23 78 48 71 76 C67 84 53 84 49 76 C42 48 46 23 60 7 Z"></path>' +
                '<path class="risk-rocket-nose" d="M60 7 C68 16 73 28 74 40 L46 40 C47 28 52 16 60 7 Z"></path>' +
                '<path class="risk-rocket-belly" d="M49 62 L71 62 L71 76 C67 84 53 84 49 76 Z"></path>' +
                '<circle class="risk-window-ring" cx="60" cy="47" r="12"></circle>' +
                '<circle class="risk-window" cx="60" cy="47" r="8"></circle>' +
                '<path class="risk-window-shine" d="M55 43 C57 40 61 39 65 41"></path>' +
                '<path class="risk-rocket-stripe" d="M48 68 L72 68 L72 74 L48 74 Z"></path>' +
              '</svg>' +
            '</div>' +
            '<div class="risk-splash" aria-hidden="true"></div>' +
          '</div>' +
          '<div class="risk-crash-controls">' +
            '<button type="button" class="primary risk-btn risk-start">Start</button>' +
            '<button type="button" class="primary risk-btn risk-cashout" disabled>Auszahlen</button>' +
          '</div>' +
        '</div>';

      function q(selector) { return root.querySelector(selector); }

      var box = q('.risk-crash');
      var stage = q('.risk-stage');
      var multiplierEl = q('.risk-multiplier');
      var winEl = q('.risk-win');
      var statusEl = q('.risk-status');
      var livePath = q('.risk-curve-live');
      var ghostPath = q('.risk-curve-ghost');
      var dot = q('.risk-curve-dot');
      var rocket = q('.risk-rocket');
      var splash = q('.risk-splash');
      var startBtn = q('.risk-start');
      var cashoutBtn = q('.risk-cashout');

      function pointFor(mult) {
        var n = Math.log(Math.max(1, mult)) / Math.log(maxMultiplier);
        var x = 7 + n * 88;
        var y = 88 - Math.pow(n, 0.82) * 74;
        return [Math.min(96, x), Math.max(12, y)];
      }

      function drawGhost() {
        var d = '';
        for (var i = 0; i <= 28; i++) {
          var mult = Math.pow(maxMultiplier, i / 28);
          var p = pointFor(mult);
          d += (i ? ' L ' : 'M ') + p[0].toFixed(2) + ' ' + p[1].toFixed(2);
        }
        ghostPath.setAttribute('d', d);
      }

      function drawLive() {
        var d = '';
        for (var i = 0; i < points.length; i++) {
          d += (i ? ' L ' : 'M ') + points[i][0].toFixed(2) + ' ' + points[i][1].toFixed(2);
        }
        livePath.setAttribute('d', d || 'M 7 88');
        var end = points[points.length - 1] || [7, 88];
        dot.setAttribute('cx', end[0]);
        dot.setAttribute('cy', end[1]);
      }

      function updateRocket(x, y) {
        var rect = stage.getBoundingClientRect();
        var dx = (x - lastX) * Math.max(1, rect.width) / 100;
        var dy = (y - lastY) * Math.max(1, rect.height) / 100;
        var angle = 38;
        if (Math.abs(dx) + Math.abs(dy) > 0.01) {
          angle = Math.atan2(dx, -dy) * 180 / Math.PI;
          angle = Math.max(-8, Math.min(82, angle));
        }
        rocket.style.left = x + '%';
        rocket.style.top = y + '%';
        rocket.style.transform = 'translate(-50%, -70%) rotate(' + angle.toFixed(1) + 'deg)';
        lastX = x;
        lastY = y;
      }

      function updateHud() {
        multiplierEl.textContent = fmtMult(current);
        winEl.textContent = fmtWin(wager * current);
        cashoutBtn.textContent = 'Auszahlen ' + fmtMult(current);
      }

      function resetVisual() {
        current = 1;
        points = [[7, 88]];
        lastX = 7;
        lastY = 88;
        drawLive();
        updateRocket(7, 88);
        updateHud();
        splash.className = 'risk-splash';
        splash.textContent = '';
        box.setAttribute('data-state', 'idle');
      }

      function multiplierAt(now) {
        return Math.exp(Math.max(0, now - startTime) / 2600);
      }

      function finalize(multiplier, outcome) {
        if (finished) return;
        finished = true;
        if (api && typeof api.finish === 'function') api.finish(multiplier, outcome);
      }

      function makeCrashPoint() {
        var r = Math.min(0.999999, Math.max(0, randomValue(api)));
        var value = 0.97 / Math.max(0.000001, 1 - r);
        if (!isFinite(value) || value > maxMultiplier) value = maxMultiplier;
        return Math.max(1, Math.floor(value * 100) / 100);
      }

      function updateFrame(now) {
        if (!inRound || settled) return;
        current = Math.floor(multiplierAt(now) * 100) / 100;
        if (current >= crashPoint) {
          current = crashPoint;
          crashNow();
          return;
        }
        var p = pointFor(current);
        points.push(p);
        if (points.length > 720) points.shift();
        drawLive();
        updateRocket(p[0], p[1]);
        updateHud();
        var whole = Math.floor(current);
        if (whole > lastTick) {
          lastTick = whole;
          playSound(api, 'tick');
        }
        raf = window.requestAnimationFrame(updateFrame);
      }

      function endRoundUi(state, text, splashText) {
        inRound = false;
        settled = true;
        if (raf) window.cancelAnimationFrame(raf);
        raf = 0;
        box.setAttribute('data-state', state);
        statusEl.textContent = text;
        startBtn.disabled = false;
        cashoutBtn.disabled = true;
        if (splashText) {
          splash.textContent = splashText;
          splash.className = 'risk-splash risk-show risk-splash-' + state;
        }
      }

      function crashNow() {
        if (!inRound || settled) return;
        var p = pointFor(crashPoint);
        points.push(p);
        drawLive();
        updateRocket(p[0], p[1]);
        updateHud();
        winEl.textContent = '0,00';
        playSound(api, 'pop');
        endRoundUi('crashed', 'Crashed bei ' + fmtMult(crashPoint), 'CRASH');
        finalize(0, 'Rakete bei ' + fmtMult(crashPoint) + ' gecrasht');
      }

      function cashoutNow() {
        if (!inRound || settled) return;
        var live = multiplierAt(performance.now());
        if (live >= crashPoint) {
          current = crashPoint;
          crashNow();
          return;
        }
        current = Math.max(1, Math.floor(live * 100) / 100);
        updateHud();
        playSound(api, 'pop');
        endRoundUi('cashed', 'Gesichert bei ' + fmtMult(current), 'GESICHERT');
        finalize(current, 'Ausgestiegen bei ' + fmtMult(current));
      }

      function startRound() {
        if (inRound) return;
        var received = api && typeof api.start === 'function' ? api.start() : 0;
        if (!received) return;
        wager = Number(received) || 0;
        if (wager <= 0) return;
        crashPoint = makeCrashPoint();
        inRound = true;
        settled = false;
        finished = false;
        startTime = performance.now();
        lastTick = 1;
        resetVisual();
        box.setAttribute('data-state', 'running');
        statusEl.textContent = 'Fliegt';
        startBtn.disabled = true;
        cashoutBtn.disabled = false;
        playSound(api, 'flip');
        raf = window.requestAnimationFrame(updateFrame);
      }

      drawGhost();
      resetVisual();
      statusEl.textContent = 'Bereit';
      winEl.textContent = '0,00';

      listen(listeners, startBtn, 'click', startRound);
      listen(listeners, cashoutBtn, 'click', cashoutNow);

      return function cleanup() {
        if (raf) window.cancelAnimationFrame(raf);
        unlistenAll(listeners);
      };
    }
  };

  games.mines = {
    rules: 'Wähle 3 bis 20 Minen auf 25 Feldern. Jeder sichere Edelstein erhöht den Multiplikator umgekehrt zur Trefferwahrscheinlichkeit, abzüglich etwa 3 % Hausanteil. Du kannst nach jedem gefundenen Edelstein auszahlen: Einsatz × aktueller Multiplikator. Eine Mine verliert den Einsatz.',
    mount: function (root, api) {
      var listeners = [];
      var mineOptions = [3, 5, 10, 15, 20];
      var mineCount = 5;
      var mines = {};
      var tiles = [];
      var inRound = false;
      var settled = false;
      var finished = false;
      var wager = 0;
      var safeCount = 0;
      var currentMultiplier = 1;

      var gemSvg = '' +
        '<svg class="risk-gem-svg" viewBox="0 0 64 64" aria-hidden="true">' +
          '<polygon class="risk-gem-shadow" points="32,3 55,17 61,29 32,61 3,29 9,17"></polygon>' +
          '<polygon class="risk-gem-face risk-gem-face-a" points="32,3 43,17 32,29 21,17"></polygon>' +
          '<polygon class="risk-gem-face risk-gem-face-b" points="9,17 21,17 32,29 3,29"></polygon>' +
          '<polygon class="risk-gem-face risk-gem-face-c" points="55,17 43,17 32,29 61,29"></polygon>' +
          '<polygon class="risk-gem-face risk-gem-face-d" points="3,29 32,29 32,61"></polygon>' +
          '<polygon class="risk-gem-face risk-gem-face-e" points="61,29 32,29 32,61"></polygon>' +
          '<polyline class="risk-gem-lines" points="9,17 32,29 55,17"></polyline>' +
        '</svg>';

      var mineSvg = '' +
        '<svg class="risk-mine-svg" viewBox="0 0 64 64" aria-hidden="true">' +
          '<g class="risk-mine-spikes">' +
            '<path d="M32 2 L36 17 L28 17 Z"></path>' +
            '<path d="M32 62 L28 47 L36 47 Z"></path>' +
            '<path d="M2 32 L17 28 L17 36 Z"></path>' +
            '<path d="M62 32 L47 36 L47 28 Z"></path>' +
            '<path d="M11 11 L27 20 L21 26 Z"></path>' +
            '<path d="M53 11 L43 27 L37 21 Z"></path>' +
            '<path d="M11 53 L21 37 L27 43 Z"></path>' +
            '<path d="M53 53 L37 43 L43 37 Z"></path>' +
          '</g>' +
          '<circle class="risk-mine-body" cx="32" cy="32" r="20"></circle>' +
          '<circle class="risk-mine-core" cx="32" cy="32" r="9"></circle>' +
          '<circle class="risk-mine-glint" cx="25" cy="25" r="4"></circle>' +
        '</svg>';

      root.innerHTML = '' +
        '<div class="risk-mines" data-state="idle">' +
          '<div class="risk-mines-layout">' +
            '<div class="risk-board-wrap">' +
              '<div class="risk-board" role="group" aria-label="Minenfeld"></div>' +
            '</div>' +
            '<div class="risk-mines-panel">' +
              '<div class="risk-picker">' +
                '<span class="risk-panel-label">Minen</span>' +
                '<div class="risk-mine-options">' +
                  mineOptions.map(function (n) {
                    return '<button type="button" class="risk-mine-option' + (n === mineCount ? ' risk-active' : '') + '" data-mines="' + n + '">' + n + '</button>';
                  }).join('') +
                '</div>' +
              '</div>' +
              '<div class="risk-mine-stats">' +
                '<div><span>Gefunden</span><strong class="risk-found">0</strong></div>' +
                '<div><span>Multiplikator</span><strong class="risk-mine-multiplier">1,00×</strong></div>' +
                '<div><span>Auszahlung</span><strong class="risk-mine-win">0,00</strong></div>' +
              '</div>' +
              '<div class="risk-next">Nächster: <strong class="risk-next-mult">–</strong></div>' +
              '<div class="risk-mine-status">Minen wählen und starten</div>' +
              '<div class="risk-mines-actions">' +
                '<button type="button" class="primary risk-btn risk-mines-start">Start</button>' +
                '<button type="button" class="primary risk-btn risk-mines-cashout" disabled>Auszahlen</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';

      function q(selector) { return root.querySelector(selector); }

      var box = q('.risk-mines');
      var board = q('.risk-board');
      var foundEl = q('.risk-found');
      var multEl = q('.risk-mine-multiplier');
      var winEl = q('.risk-mine-win');
      var nextEl = q('.risk-next-mult');
      var statusEl = q('.risk-mine-status');
      var startBtn = q('.risk-mines-start');
      var cashoutBtn = q('.risk-mines-cashout');
      var optionButtons = Array.prototype.slice.call(root.querySelectorAll('.risk-mine-option'));

      function multiplierFor(picks, minesCount) {
        var probability = 1;
        for (var i = 0; i < picks; i++) {
          probability *= (25 - minesCount - i) / (25 - i);
        }
        return Math.max(1, Math.floor((0.97 / probability) * 100 + 0.000001) / 100);
      }

      function setTileIcon(tile, svg) {
        var icon = tile.querySelector('.risk-tile-icon');
        if (icon) icon.innerHTML = svg;
      }

      function buildBoard() {
        board.innerHTML = '';
        tiles = [];
        for (var i = 0; i < 25; i++) {
          var tile = document.createElement('button');
          tile.type = 'button';
          tile.className = 'risk-tile';
          tile.disabled = true;
          tile.setAttribute('aria-label', 'Feld ' + (i + 1));
          tile.innerHTML = '<span class="risk-tile-core"><span class="risk-tile-glow"></span><span class="risk-tile-icon"></span></span>';
          board.appendChild(tile);
          tiles.push(tile);
        }
      }

      function resetBoard() {
        for (var i = 0; i < tiles.length; i++) {
          tiles[i].className = 'risk-tile';
          tiles[i].disabled = true;
          var icon = tiles[i].querySelector('.risk-tile-icon');
          if (icon) icon.innerHTML = '';
        }
      }

      function updateStats() {
        foundEl.textContent = String(safeCount);
        multEl.textContent = fmtMult(currentMultiplier);
        winEl.textContent = fmtWin(safeCount ? wager * currentMultiplier : 0);
        cashoutBtn.disabled = !inRound || safeCount === 0;
        if (inRound && safeCount < 25 - mineCount) {
          nextEl.textContent = fmtMult(multiplierFor(safeCount + 1, mineCount));
        } else {
          nextEl.textContent = '–';
        }
        cashoutBtn.textContent = safeCount ? 'Auszahlen ' + fmtMult(currentMultiplier) : 'Auszahlen';
      }

      function setMineCount(count) {
        if (inRound) return;
        mineCount = count;
        for (var i = 0; i < optionButtons.length; i++) {
          var active = Number(optionButtons[i].getAttribute('data-mines')) === count;
          optionButtons[i].classList.toggle('risk-active', active);
          optionButtons[i].setAttribute('aria-pressed', String(active));
        }
        resetBoard();
        safeCount = 0;
        currentMultiplier = 1;
        statusEl.textContent = 'Minen wählen und starten';
        updateStats();
      }

      function finalize(multiplier, outcome) {
        if (finished) return;
        finished = true;
        if (api && typeof api.finish === 'function') api.finish(multiplier, outcome);
      }

      function lockBoard() {
        for (var i = 0; i < tiles.length; i++) tiles[i].disabled = true;
      }

      function unlockBoard() {
        for (var i = 0; i < tiles.length; i++) {
          if (!tiles[i].classList.contains('risk-revealed')) tiles[i].disabled = false;
        }
      }

      function setPickerEnabled(enabled) {
        for (var i = 0; i < optionButtons.length; i++) optionButtons[i].disabled = !enabled;
      }

      function revealBoard(hitIndex) {
        for (var i = 0; i < tiles.length; i++) {
          var tile = tiles[i];
          tile.disabled = true;
          if (mines[i]) {
            tile.classList.add('risk-revealed', i === hitIndex ? 'risk-mine-hit' : 'risk-mine-shown');
            setTileIcon(tile, mineSvg);
          } else if (!tile.classList.contains('risk-safe')) {
            tile.classList.add('risk-revealed', 'risk-safe', 'risk-dim');
            setTileIcon(tile, gemSvg);
          }
        }
      }

      function endRound(state, text) {
        inRound = false;
        settled = true;
        nextEl.textContent = '–';
        box.setAttribute('data-state', state);
        statusEl.textContent = text;
        startBtn.disabled = false;
        startBtn.textContent = 'Neue Runde';
        cashoutBtn.disabled = true;
        setPickerEnabled(true);
        lockBoard();
      }

      function cashoutRound(auto) {
        if (!inRound || settled || safeCount < 1) return;
        currentMultiplier = multiplierFor(safeCount, mineCount);
        updateStats();
        playSound(api, 'pop');
        endRound('cashed', auto ? 'Alles gesichert' : 'Gewinn gesichert');
        var gems = safeCount === 1 ? '1 Edelstein' : safeCount + ' Edelsteine';
        finalize(currentMultiplier, gems + ' bei ' + fmtMult(currentMultiplier) + ' gesichert');
      }

      function hitMine(index) {
        if (!inRound || settled) return;
        revealBoard(index);
        playSound(api, 'pop');
        winEl.textContent = '0,00';
        endRound('lost', 'Mine getroffen');
        finalize(0, 'Mine auf Feld ' + (index + 1) + ' getroffen');
      }

      function revealSafe(tile) {
        tile.disabled = true;
        tile.classList.add('risk-revealed', 'risk-safe');
        setTileIcon(tile, gemSvg);
        safeCount++;
        currentMultiplier = multiplierFor(safeCount, mineCount);
        playSound(api, 'flip');
        updateStats();
        statusEl.textContent = safeCount + ' sicher';
        if (safeCount >= 25 - mineCount) cashoutRound(true);
      }

      function onBoardClick(event) {
        var tile = event.target.closest ? event.target.closest('.risk-tile') : null;
        if (!tile || !board.contains(tile) || !inRound || settled || tile.disabled) return;
        var index = tiles.indexOf(tile);
        if (index < 0) return;
        if (mines[index]) hitMine(index);
        else revealSafe(tile);
      }

      function chooseMines() {
        mines = {};
        var available = tiles.map(function (_, index) { return index; });
        for (var i = 0; i < mineCount; i++) {
          var index = Math.floor(randomValue(api) * available.length);
          var position = available.splice(index, 1)[0];
          mines[position] = true;
        }
      }

      function startRound() {
        if (inRound) return;
        var received = api && typeof api.start === 'function' ? api.start() : 0;
        if (!received) return;
        wager = Number(received) || 0;
        if (wager <= 0) return;
        resetBoard();
        chooseMines();
        inRound = true;
        settled = false;
        finished = false;
        safeCount = 0;
        currentMultiplier = 1;
        box.setAttribute('data-state', 'running');
        statusEl.textContent = 'Edelsteine wählen';
        startBtn.disabled = true;
        cashoutBtn.disabled = true;
        setPickerEnabled(false);
        unlockBoard();
        updateStats();
        playSound(api, 'flip');
      }

      function onOptionClick(event) {
        var button = event.target.closest ? event.target.closest('.risk-mine-option') : null;
        if (!button || button.disabled) return;
        setMineCount(Number(button.getAttribute('data-mines')));
      }

      buildBoard();
      setMineCount(mineCount);
      listen(listeners, startBtn, 'click', startRound);
      listen(listeners, cashoutBtn, 'click', function () { cashoutRound(false); });
      listen(listeners, board, 'click', onBoardClick);
      listen(listeners, root.querySelector('.risk-mine-options'), 'click', onOptionClick);

      return function cleanup() {
        unlistenAll(listeners);
      };
    }
  };
})();

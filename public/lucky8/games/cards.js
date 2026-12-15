(function () {
  'use strict';

  window.games = window.games || {};

  var SUITS = ['♠', '♥', '♦', '♣'];
  var RED_SUITS = { '♥': true, '♦': true };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function fmt(number, digits) {
    var fixed = Number(number || 0).toFixed(digits === undefined ? 2 : digits);
    return fixed.replace('.', ',');
  }

  function rankLabel(rank) {
    if (rank === 14) return 'A';
    if (rank === 13) return 'K';
    if (rank === 12) return 'Q';
    if (rank === 11) return 'J';
    return String(rank);
  }

  function randomCard(api, minRank, maxRank) {
    var low = minRank || 2;
    var high = maxRank || 14;
    return {
      rank: low + Math.floor(api.random() * (high - low + 1)),
      suit: SUITS[Math.floor(api.random() * SUITS.length)]
    };
  }

  function makeDeck(api) {
    var deck = [];
    var rank;
    var suit;
    var i;
    var j;
    var tmp;
    for (suit = 0; suit < SUITS.length; suit += 1) {
      for (rank = 2; rank <= 14; rank += 1) {
        deck.push({ rank: rank, suit: SUITS[suit] });
      }
    }
    for (i = deck.length - 1; i > 0; i -= 1) {
      j = Math.floor(api.random() * (i + 1));
      tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function handValue(cards) {
    var total = 0;
    var aces = 0;
    var i;
    for (i = 0; i < cards.length; i += 1) {
      if (cards[i].rank === 14) {
        total += 11;
        aces += 1;
      } else if (cards[i].rank >= 10) {
        total += 10;
      } else {
        total += cards[i].rank;
      }
    }
    while (total > 21 && aces > 0) {
      total -= 10;
      aces -= 1;
    }
    return { total: total, soft: aces > 0 };
  }

  function sound(api, name) {
    if (api && typeof api.sound === 'function') {
      try { api.sound(name); } catch (ignore) {}
    }
  }

  function makeCorner(card, position) {
    var corner = el('div', 'cards-card-corner cards-card-corner-' + position);
    corner.appendChild(el('span', '', rankLabel(card.rank)));
    corner.appendChild(el('small', '', card.suit));
    return corner;
  }

  function makeCard(card, options) {
    options = options || {};
    var red = RED_SUITS[card.suit];
    var outer = el('div', 'cards-card ' + (red ? 'cards-card-red' : 'cards-card-black') + (options.down ? ' cards-card-down' : '') + (options.enter ? ' cards-card-enter' : ''));
    var inner = el('div', 'cards-card-inner');
    var front = el('div', 'cards-card-face cards-card-front');
    var back = el('div', 'cards-card-face cards-card-back');
    front.appendChild(makeCorner(card, 'top'));
    front.appendChild(el('div', 'cards-card-pip', card.suit));
    front.appendChild(makeCorner(card, 'bottom'));
    inner.appendChild(front);
    inner.appendChild(back);
    outer.appendChild(inner);
    return outer;
  }

  function makeTimerBag() {
    var ids = [];
    return {
      later: function (fn, ms) {
        var id = window.setTimeout(function () {
          var index = ids.indexOf(id);
          if (index !== -1) ids.splice(index, 1);
          fn();
        }, ms);
        ids.push(id);
        return id;
      },
      clearAll: function () {
        while (ids.length) window.clearTimeout(ids.pop());
      }
    };
  }

  function setButtonState(button, visible, enabled) {
    button.hidden = !visible;
    button.disabled = !enabled;
  }

  window.games.blackjack = {
    rules: 'Ziel: näher an 21 als der Dealer, ohne dich zu überkaufen. Karten zählen ihren Wert, Bildkarten 10, Ass 1 oder 11. Nach zwei Karten kannst du ziehen oder halten. Der Dealer zieht bis mindestens 17. Gewinn zahlt 2,00× inklusive Einsatz, ein natürlicher Blackjack 2,50× (3:2), Push 1,00×, Verlust 0×.',
    mount: function (root, api) {
      var timers = makeTimerBag();
      var alive = true;
      var state = {
        phase: 'idle',
        busy: false,
        finished: false,
        wager: 0,
        deck: [],
        player: [],
        dealer: [],
        dealerHidden: false,
        payoutText: ''
      };

      var wrap = el('section', 'cards-game cards-blackjack');
      var table = el('div', 'cards-table');
      var dealerZone = el('div', 'cards-zone cards-dealer-zone');
      var dealerLabel = el('div', 'cards-zone-label');
      dealerLabel.appendChild(el('span', '', 'Dealer'));
      var dealerTotal = el('b', 'cards-total', '—');
      dealerLabel.appendChild(dealerTotal);
      var dealerHand = el('div', 'cards-hand cards-dealer-hand');
      dealerZone.appendChild(dealerLabel);
      dealerZone.appendChild(dealerHand);

      var center = el('div', 'cards-centerline');
      var shoe = el('div', 'cards-deck-visual');
      shoe.appendChild(el('span'));
      shoe.appendChild(el('span'));
      shoe.appendChild(el('span'));
      var statusWrap = el('div', 'cards-status-wrap');
      var status = el('div', 'cards-status', 'Bereit');
      var payout = el('div', 'cards-payout', '');
      statusWrap.appendChild(status);
      statusWrap.appendChild(payout);
      var chip = el('div', 'cards-chip');
      var chipAmount = el('span', '', '—');
      chip.appendChild(chipAmount);
      center.appendChild(shoe);
      center.appendChild(statusWrap);
      center.appendChild(chip);

      var playerZone = el('div', 'cards-zone cards-player-zone');
      var playerLabel = el('div', 'cards-zone-label');
      playerLabel.appendChild(el('span', '', 'Du'));
      var playerTotal = el('b', 'cards-total', '—');
      playerLabel.appendChild(playerTotal);
      var playerHand = el('div', 'cards-hand cards-player-hand');
      playerZone.appendChild(playerLabel);
      playerZone.appendChild(playerHand);

      table.appendChild(dealerZone);
      table.appendChild(center);
      table.appendChild(playerZone);

      var actions = el('div', 'cards-actions');
      var startBtn = el('button', 'primary', 'Runde starten');
      var hitBtn = el('button', 'secondary', 'Ziehen');
      var standBtn = el('button', 'secondary', 'Halten');
      startBtn.type = 'button';
      hitBtn.type = 'button';
      standBtn.type = 'button';
      actions.appendChild(startBtn);
      actions.appendChild(hitBtn);
      actions.appendChild(standBtn);

      wrap.appendChild(table);
      wrap.appendChild(actions);
      root.appendChild(wrap);

      function setStatus(text, mood) {
        status.textContent = text;
        status.classList.remove('cards-good');
        status.classList.remove('cards-bad');
        if (mood) status.classList.add(mood);
      }

      function drawCard() {
        var card = state.deck.pop();
        card.fresh = true;
        return card;
      }

      function renderHand(container, cards, hideHole) {
        var i;
        var down;
        clear(container);
        if (!cards.length) {
          container.appendChild(el('div', 'cards-card-slot'));
          container.appendChild(el('div', 'cards-card-slot'));
          return;
        }
        for (i = 0; i < cards.length; i += 1) {
          down = hideHole && i === 1;
          container.appendChild(makeCard(cards[i], { down: down, enter: !!cards[i].fresh && !down }));
          cards[i].fresh = false;
        }
      }

      function updateTotals() {
        var playerValue = handValue(state.player);
        var dealerValue = handValue(state.dealer);
        playerTotal.textContent = state.player.length ? String(playerValue.total) : '—';
        if (!state.dealer.length) {
          dealerTotal.textContent = '—';
        } else if (state.dealerHidden) {
          dealerTotal.textContent = handValue([state.dealer[0]]).total + '+?';
        } else {
          dealerTotal.textContent = String(dealerValue.total);
        }
      }

      function updateButtons() {
        setButtonState(startBtn, state.phase === 'idle' || state.phase === 'done', state.phase === 'idle' && !state.busy);
        setButtonState(hitBtn, state.phase !== 'idle' && state.phase !== 'done', state.phase === 'player' && !state.busy);
        setButtonState(standBtn, state.phase !== 'idle' && state.phase !== 'done', state.phase === 'player' && !state.busy);
      }

      function render() {
        renderHand(dealerHand, state.dealer, state.dealerHidden);
        renderHand(playerHand, state.player, false);
        updateTotals();
        chipAmount.textContent = state.wager ? fmt(state.wager, state.wager % 1 ? 2 : 0) : '—';
        payout.textContent = state.payoutText;
        updateButtons();
      }

      function isNatural(cards) {
        return cards.length === 2 && handValue(cards).total === 21;
      }

      function finishRound(multiplier, outcome) {
        if (state.finished) return;
        state.finished = true;
        state.busy = false;
        state.phase = 'done';
        state.dealerHidden = false;
        state.payoutText = 'Auszahlung: ' + fmt(state.wager * multiplier, 2) + ' Chips';
        setStatus(outcome, multiplier > 1 ? 'cards-good' : (multiplier === 1 ? '' : 'cards-bad'));
        render();
        sound(api, 'pop');
        api.finish(multiplier, outcome);
        timers.later(function () {
          if (!alive || state.phase !== 'done') return;
          state.phase = 'idle';
          state.busy = false;
          setStatus('Bereit');
          render();
        }, 1150);
      }

      function revealAndFinish(multiplier, outcome) {
        state.phase = 'resolving';
        state.busy = true;
        state.dealerHidden = false;
        setStatus(outcome);
        render();
        sound(api, 'flip');
        timers.later(function () {
          finishRound(multiplier, outcome);
        }, 520);
      }

      function dealerStep() {
        var dealerValue;
        var playerValue;
        if (!alive || state.phase !== 'dealer') return;
        dealerValue = handValue(state.dealer);
        if (dealerValue.total < 17) {
          state.dealer.push(drawCard());
          sound(api, 'flip');
          render();
          timers.later(dealerStep, 730);
          return;
        }
        playerValue = handValue(state.player);
        if (dealerValue.total > 21) {
          finishRound(2, 'Dealer überkauft – Gewinn');
        } else if (playerValue.total > dealerValue.total) {
          finishRound(2, 'Gewinn');
        } else if (playerValue.total === dealerValue.total) {
          finishRound(1, 'Push');
        } else {
          finishRound(0, 'Dealer gewinnt');
        }
      }

      function startDealer() {
        state.phase = 'dealer';
        state.busy = true;
        state.dealerHidden = false;
        setStatus('Dealer zieht');
        render();
        sound(api, 'flip');
        timers.later(dealerStep, 680);
      }

      function afterHit() {
        var value = handValue(state.player);
        if (value.total > 21) {
          revealAndFinish(0, 'Überkauft');
        } else if (value.total === 21) {
          setStatus('21 – Dealer zieht');
          startDealer();
        } else {
          state.busy = false;
          setStatus('Dein Zug');
          render();
        }
      }

      function hit() {
        if (state.phase !== 'player' || state.busy) return;
        state.busy = true;
        sound(api, 'tick');
        state.player.push(drawCard());
        setStatus('Karte für dich');
        render();
        sound(api, 'flip');
        timers.later(afterHit, 430);
      }

      function stand() {
        if (state.phase !== 'player' || state.busy) return;
        sound(api, 'tick');
        startDealer();
      }

      function afterInitialDeal() {
        var playerNatural = isNatural(state.player);
        var dealerNatural = isNatural(state.dealer);
        state.busy = false;
        if (playerNatural || dealerNatural) {
          state.phase = 'resolving';
          state.busy = true;
          state.dealerHidden = false;
          render();
          sound(api, 'flip');
          timers.later(function () {
            if (playerNatural && dealerNatural) {
              finishRound(1, 'Zwei Blackjacks – Push');
            } else if (playerNatural) {
              finishRound(2.5, 'Blackjack! 3:2');
            } else {
              finishRound(0, 'Dealer-Blackjack');
            }
          }, 650);
          return;
        }
        state.phase = 'player';
        setStatus('Dein Zug');
        render();
      }

      function startRound() {
        var wager;
        var sequence;
        var i;
        if (state.phase !== 'idle' || state.busy) return;
        state.busy = true;
        updateButtons();
        wager = api.start();
        if (!wager) {
          state.busy = false;
          setStatus('Bereit');
          render();
          return;
        }
        state.phase = 'dealing';
        state.finished = false;
        state.wager = wager;
        state.deck = makeDeck(api);
        state.player = [];
        state.dealer = [];
        state.dealerHidden = true;
        state.payoutText = '';
        setStatus('Karten werden gegeben');
        render();
        sequence = [state.player, state.dealer, state.player, state.dealer];
        for (i = 0; i < sequence.length; i += 1) {
          (function (target, index) {
            timers.later(function () {
              target.push(drawCard());
              sound(api, 'flip');
              render();
              if (index === sequence.length - 1) {
                timers.later(afterInitialDeal, 390);
              }
            }, 260 * (index + 1));
          })(sequence[i], i);
        }
      }

      startBtn.addEventListener('click', startRound);
      hitBtn.addEventListener('click', hit);
      standBtn.addEventListener('click', stand);
      render();

      return function cleanup() {
        alive = false;
        timers.clearAll();
        if (wrap.parentNode === root) root.removeChild(wrap);
      };
    }
  };

  window.games.hilo = {
    rules: 'Starte mit einer offenen Karte und tippe, ob die nächste Karte höher oder niedriger ist. Ass ist hoch. Die Gewinnchance und der mögliche Multiplikator passen sich der aktuellen Karte an. Jeder richtige Tipp erhöht deinen Multiplikator; danach kannst du auszahlen oder weitermachen. Falsch geraten oder gleiche Karte zahlt 0×, Auszahlung zahlt den aktuellen Multiplikator inklusive Einsatz.',
    mount: function (root, api) {
      var timers = makeTimerBag();
      var alive = true;
      var state = {
        phase: 'idle',
        busy: false,
        finished: false,
        wager: 0,
        current: null,
        next: null,
        revealBack: false,
        multiplier: 1,
        wins: 0,
        statusMood: ''
      };

      var wrap = el('section', 'cards-game cards-hilo');
      var panel = el('div', 'cards-hilo-panel');
      var stage = el('div', 'cards-hilo-stage');

      var currentColumn = el('div', 'cards-hilo-card-column');
      currentColumn.appendChild(el('div', 'cards-mini-label', 'Aktuell'));
      var currentBox = el('div', 'cards-hilo-card-box cards-hilo-current');
      currentColumn.appendChild(currentBox);

      var core = el('div', 'cards-hilo-core');
      var orb = el('div', 'cards-multi-orb');
      var orbInner = el('div');
      var multiValue = el('div', 'cards-multi-value', '1,00×');
      var multiCaption = el('div', 'cards-multi-caption', 'Multiplikator');
      orbInner.appendChild(multiValue);
      orbInner.appendChild(multiCaption);
      orb.appendChild(orbInner);
      var streak = el('div', 'cards-streak');
      var streakDots = [];
      var dotIndex;
      for (dotIndex = 0; dotIndex < 6; dotIndex += 1) {
        var dot = el('span');
        streakDots.push(dot);
        streak.appendChild(dot);
      }
      var status = el('div', 'cards-status', 'Bereit');
      core.appendChild(orb);
      core.appendChild(streak);
      core.appendChild(status);

      var nextColumn = el('div', 'cards-hilo-card-column');
      nextColumn.appendChild(el('div', 'cards-mini-label', 'Nächste'));
      var nextBox = el('div', 'cards-hilo-card-box cards-hilo-next');
      nextColumn.appendChild(nextBox);

      stage.appendChild(currentColumn);
      stage.appendChild(core);
      stage.appendChild(nextColumn);

      var odds = el('div', 'cards-odds');
      var highOdds = el('div', 'cards-odds-card');
      var lowOdds = el('div', 'cards-odds-card');

      function buildOdds(container, title) {
        var row = el('div', 'cards-odds-row');
        row.appendChild(el('span', 'cards-odds-title', title));
        var chance = el('b', 'cards-odds-chance', '—');
        row.appendChild(chance);
        var pay = el('span', 'cards-odds-pay', '—');
        var meter = el('div', 'cards-odds-meter');
        var fill = el('span', 'cards-odds-fill');
        meter.appendChild(fill);
        container.appendChild(row);
        container.appendChild(pay);
        container.appendChild(meter);
        return { chance: chance, pay: pay, fill: fill };
      }

      var highUi = buildOdds(highOdds, '▲ Höher');
      var lowUi = buildOdds(lowOdds, '▼ Niedriger');
      odds.appendChild(highOdds);
      odds.appendChild(lowOdds);

      panel.appendChild(stage);
      panel.appendChild(odds);

      var actions = el('div', 'cards-actions');
      var startBtn = el('button', 'primary', 'Start');
      var highBtn = el('button', 'secondary', '▲ Höher');
      var lowBtn = el('button', 'secondary', '▼ Niedriger');
      var cashBtn = el('button', 'primary', 'Auszahlen');
      startBtn.type = 'button';
      highBtn.type = 'button';
      lowBtn.type = 'button';
      cashBtn.type = 'button';
      actions.appendChild(startBtn);
      actions.appendChild(highBtn);
      actions.appendChild(lowBtn);
      actions.appendChild(cashBtn);

      wrap.appendChild(panel);
      wrap.appendChild(actions);
      root.appendChild(wrap);

      function chanceFor(rank, direction) {
        if (direction === 'high') return (14 - rank) / 13;
        return (rank - 2) / 13;
      }

      function stepFactor(chance) {
        if (chance <= 0) return 0;
        return Math.max(1.05, 0.96 / chance);
      }

      function round2(number) {
        return Math.round(number * 100) / 100;
      }

      function setStatus(text, mood) {
        status.textContent = text;
        status.classList.remove('cards-good');
        status.classList.remove('cards-bad');
        if (mood) status.classList.add(mood);
      }

      function renderCardBox(box, card, options) {
        clear(box);
        if (card) {
          box.appendChild(makeCard(card, options));
        } else {
          box.appendChild(el('div', 'cards-card-slot'));
        }
      }

      function updateOdds(ui, direction) {
        var chance;
        var factor;
        var projected;
        if (!state.current || state.phase === 'idle') {
          ui.chance.textContent = '—';
          ui.pay.textContent = 'Nach Start aktiv';
          ui.fill.style.width = '0%';
          return;
        }
        chance = chanceFor(state.current.rank, direction);
        factor = stepFactor(chance);
        projected = factor ? state.multiplier * factor : 0;
        ui.chance.textContent = chance > 0 ? Math.round(chance * 100) + '%' : '0%';
        ui.pay.textContent = chance > 0 ? '→ ' + fmt(projected, 2) + '×' : 'nicht möglich';
        ui.fill.style.width = Math.max(0, Math.min(100, chance * 100)) + '%';
      }

      function updateButtons() {
        var playing = state.phase === 'playing';
        var canAct = playing && !state.busy;
        var highChance = state.current ? chanceFor(state.current.rank, 'high') : 0;
        var lowChance = state.current ? chanceFor(state.current.rank, 'low') : 0;
        setButtonState(startBtn, state.phase === 'idle' || state.phase === 'done', state.phase === 'idle' && !state.busy);
        setButtonState(highBtn, state.phase !== 'idle' && state.phase !== 'done', canAct && highChance > 0);
        setButtonState(lowBtn, state.phase !== 'idle' && state.phase !== 'done', canAct && lowChance > 0);
        setButtonState(cashBtn, state.phase !== 'idle' && state.phase !== 'done', canAct && state.wins > 0);
        cashBtn.textContent = state.wins > 0 ? 'Auszahlen ' + fmt(state.multiplier, 2) + '×' : 'Auszahlen';
      }

      function render() {
        var i;
        renderCardBox(currentBox, state.current, { enter: !!(state.current && state.current.fresh) });
        if (state.current) state.current.fresh = false;
        if (state.next) {
          renderCardBox(nextBox, state.next, { down: state.revealBack, enter: !state.revealBack && !!state.next.fresh });
          if (!state.revealBack) state.next.fresh = false;
        } else if (state.revealBack) {
          renderCardBox(nextBox, { rank: 14, suit: '♠' }, { down: true, enter: true });
        } else {
          renderCardBox(nextBox, null);
        }
        multiValue.textContent = fmt(state.multiplier, 2) + '×';
        for (i = 0; i < streakDots.length; i += 1) {
          streakDots[i].classList.toggle('cards-on', i < Math.min(state.wins, streakDots.length));
        }
        updateOdds(highUi, 'high');
        updateOdds(lowUi, 'low');
        updateButtons();
      }

      function finishRound(multiplier, outcome) {
        if (state.finished) return;
        state.finished = true;
        state.busy = false;
        state.phase = 'done';
        setStatus(outcome, multiplier > 1 ? 'cards-good' : 'cards-bad');
        render();
        sound(api, multiplier > 1 ? 'pop' : 'tick');
        api.finish(round2(multiplier), outcome);
        timers.later(function () {
          if (!alive || state.phase !== 'done') return;
          state.phase = 'idle';
          state.busy = false;
          setStatus('Bereit');
          render();
        }, 1050);
      }

      function resolveGuess(direction, drawn, chance) {
        var correct;
        var factor;
        if (!alive || state.phase !== 'playing') return;
        state.revealBack = false;
        if (drawn.rank === state.current.rank) {
          render();
          timers.later(function () {
            finishRound(0, 'Gleiche Karte – verloren');
          }, 520);
          return;
        }
        correct = direction === 'high' ? drawn.rank > state.current.rank : drawn.rank < state.current.rank;
        if (!correct) {
          render();
          timers.later(function () {
            finishRound(0, 'Leider falsch');
          }, 520);
          return;
        }
        factor = stepFactor(chance);
        state.multiplier = round2(state.multiplier * factor);
        state.current = drawn;
        state.current.fresh = false;
        state.next = null;
        state.wins += 1;
        state.busy = false;
        setStatus('Richtig – weiter oder auszahlen?', 'cards-good');
        render();
        sound(api, 'pop');
      }

      function guess(direction) {
        var chance;
        var drawn;
        if (state.phase !== 'playing' || state.busy || !state.current) return;
        chance = chanceFor(state.current.rank, direction);
        if (chance <= 0) return;
        state.busy = true;
        state.next = null;
        state.revealBack = true;
        setStatus('Karte kommt …');
        render();
        updateButtons();
        sound(api, 'tick');
        drawn = randomCard(api);
        drawn.fresh = true;
        timers.later(function () {
          if (!alive || state.phase !== 'playing') return;
          state.next = drawn;
          state.revealBack = false;
          sound(api, 'flip');
          render();
          timers.later(function () {
            resolveGuess(direction, drawn, chance);
          }, 540);
        }, 430);
      }

      function cashOut() {
        if (state.phase !== 'playing' || state.busy || state.wins < 1) return;
        state.busy = true;
        sound(api, 'tick');
        finishRound(state.multiplier, 'Ausgezahlt');
      }

      function startRound() {
        var wager;
        if (state.phase !== 'idle' || state.busy) return;
        state.busy = true;
        updateButtons();
        wager = api.start();
        if (!wager) {
          state.busy = false;
          setStatus('Bereit');
          render();
          return;
        }
        state.wager = wager;
        state.phase = 'playing';
        state.finished = false;
        state.current = randomCard(api, 3, 13);
        state.current.fresh = true;
        state.next = null;
        state.revealBack = false;
        state.multiplier = 1;
        state.wins = 0;
        state.busy = false;
        setStatus('Höher oder niedriger?');
        render();
        sound(api, 'flip');
      }

      startBtn.addEventListener('click', startRound);
      highBtn.addEventListener('click', function () { guess('high'); });
      lowBtn.addEventListener('click', function () { guess('low'); });
      cashBtn.addEventListener('click', cashOut);
      render();

      return function cleanup() {
        alive = false;
        timers.clearAll();
        if (wrap.parentNode === root) root.removeChild(wrap);
      };
    }
  };
})();

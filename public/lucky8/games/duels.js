(() => {
  'use strict'

  const roll = (sample, sides) => 1 + Math.floor(sample * sides)
  const sides = ['Kopf', 'Zahl']
  const designs = {
    coin: {
      color: '#fb4ec4',
      intro: 'Eine Münze, zwei Seiten. Wer sichert sich den Pot?',
      rules: 'Spieler 1 wählt Kopf oder Zahl. Spieler 2 übernimmt die andere Seite und wirft die Münze. Beide Seiten haben dieselbe Chance.',
      prompt: seat => seat ? 'Wirf die Münze für beide Seiten.' : 'Wähle deine Seite.',
      options: seat => seat ? ['Münze werfen'] : sides,
      score(seat, moves, cards, random) {
        const side = seat ? 1 - moves[0] : moves[0]
        const face = roll(random[0], 2) - 1
        return { points: Number(side === face), value: sides[side], detail: 'Wurf · ' + sides[face] }
      },
    },
    duel: {
      color: '#51bdff',
      intro: 'Wählt euren Würfelmix. Die höhere Summe gewinnt.',
      rules: 'Sicher bringt 6 Punkte plus einen Sechserwürfel. Duo würfelt mit zwei Achterwürfeln. Risiko würfelt mit einem 18er. Die höhere Summe gewinnt.',
      prompt: () => 'Welchen Wurf riskierst du?',
      options: () => ['Sicher · 7–12', 'Duo · 2–16', 'Risiko · 1–18'],
      score(seat, moves, cards, random) {
        const a = random[seat * 2]
        const b = random[seat * 2 + 1]
        const dice = [[6, roll(a, 6)], [roll(a, 8), roll(b, 8)], [roll(a, 18)]][moves[seat]]
        const points = dice.reduce((sum, die) => sum + die)
        return { points, value: points, detail: dice.length === 1 ? 'Risiko · W18' : dice.join(' + ') }
      },
    },
    blitz: {
      color: '#30d99c',
      intro: 'Ein letzter Zug. Wer kommt näher an die 21?',
      rules: 'Beide erhalten zwei offene Zahlenkarten von 2 bis 10. Jede Karte wird unabhängig gezogen. Ihr könnt halten oder genau eine weitere Karte nehmen. Wer näher an 21 bleibt, gewinnt. Über 21 verliert. Überziehen beide, gibt es ein Unentschieden.',
      prompt: () => 'Halten oder eine Karte riskieren?',
      options: () => ['Halten', 'Ziehen'],
      score(seat, moves, cards, random) {
        const hand = cards.slice(seat * 2, seat * 2 + 2)
        if (moves[seat]) hand.push(roll(random[seat], 9) + 1)
        const sum = hand.reduce((total, value) => total + value)
        return { points: sum > 21 ? 0 : sum, value: sum, detail: hand.join(' + ') }
      },
    },
    gold: {
      color: '#ffad35',
      intro: 'Wie viele Truhen öffnest du, bevor die Falle zuschnappt?',
      rules: 'Jeder wählt verdeckt 1 bis 5 Truhen. Jede eigene Truhe enthält mit 25 % Wahrscheinlichkeit eine Falle. Eine einzige Falle kostet die ganze Beute. Sonst bringt jede Truhe ein Goldstück. Mehr Gold gewinnt.',
      prompt: () => 'Wie viele Truhen öffnest du?',
      options: () => ['1', '2', '3', '4', '5'],
      score(seat, moves, cards, random) {
        const count = moves[seat] + 1
        const trap = random.slice(seat * 5, seat * 5 + count).findIndex(n => n < 0.25)
        const points = trap < 0 ? count : 0
        return { points, value: points + ' Gold', detail: trap < 0 ? 'Alle sicher' : 'Falle in Truhe ' + (trap + 1) }
      },
    },
  }

  const codePattern = /^[A-Z2-9]{6}$/
  const roomPrefix = 'lucky8-v1-'
  const amount = n => n.toLocaleString('de-DE')
  const button = (action, label, primary = false) =>
    `<button type="button" class="${primary ? 'primary' : 'secondary'}" data-do="${action}">${label}</button>`

  function mount(root, api, id, game) {
    let network
    let seat = 0
    let round = 1
    let local = false
    let phase = 'menu'
    let stake = 0
    let ready = [false, false]
    let moves = [null, null]
    let cards = []
    let lastResult = ''
    let partnerLocked = false

    root.style.setProperty('--duo', game.color)
    const { title, icon, art } = api
    const player = index => local ? 'Spieler ' + (index + 1) : index === seat ? 'Du' : 'Gegenüber'
    const validMove = (index, move) => Number.isInteger(move) && move >= 0 && move < game.options(index).length

    function render(content, footer = '') {
      root.innerHTML = `<div class="duo">
        <div class="duo-top">${icon('users')} ${local ? 'Ein Gerät' : network ? 'Online' : 'Multiplayer'} · 1v1
          <span>${stake ? 'Pot · ' + amount(2 * stake) : title}</span>
        </div>
        <div class="duo-body" aria-live="polite">${content}</div>
        ${footer ? '<div class="duo-footer">' + footer + '</div>' : ''}
      </div>`
    }

    function menu(error = '') {
      phase = 'menu'
      seat = 0
      local = false
      round = 1
      lastResult = ''
      stake = 0
      render(`<img class="duo-art" alt="${title}" src="${art(id)}">
        <p>${game.intro}</p>
        ${error ? '<strong role="alert">' + error + '</strong>' : ''}
        <div class="duo-actions">${button('local', 'Ein Gerät', true)}${button('host', 'Online einladen')}</div>`,
        `<form class="duo-join"><input aria-label="Raumcode" placeholder="Raumcode" maxlength="6"
          autocomplete="off" autocapitalize="characters" spellcheck="false" required>
          <button class="secondary">Beitreten</button></form>`)
    }

    function leave(message) {
      if (network) network.close()
      network = null
      api.refund()
      api.tableBet(null)
      menu(message)
    }

    function banner(index, content, detail, winner = false) {
      return `<div class="duo-player ${winner ? 'duo-winner' : ''}">
        <small>${player(index)}</small><strong>${content}</strong><span>${detail}</span>
      </div>`
    }

    function preview(index) {
      if (id === 'blitz') {
        const pair = cards.slice(index * 2, index * 2 + 2)
        return banner(index, pair.map(n => '<i>' + n + '</i>').join(''), pair[0] + pair[1] + ' Punkte')
      }
      if (id === 'coin') return banner(index, '<b class="duo-coin">' + (index ? '2' : '1') + '</b>', index ? 'Wurf' : 'Seitenwahl')
      if (id === 'duel') return banner(index, '<b class="duo-die">⚄</b>', 'Würfelmix')
      return banner(index, '<b class="duo-chest"></b>', '1–5 Truhen')
    }

    function actionScreen() {
      phase = 'move'
      const options = game.options(seat).map((label, i) => button('move-' + i, label, true)).join('')
      render(`<small>Runde ${round} · ${local ? player(seat) + ' am Zug' : 'Dein Zug'}</small>
        <div class="duo-versus">${preview(0)}${preview(1)}</div>
        <h3>${game.prompt(seat)}</h3>
        <div class="duo-actions">${options}</div>`)
    }

    function begin() {
      moves = [null, null]
      partnerLocked = false
      cards = id === 'blitz' ? Array.from({ length: 4 }, () => roll(api.random(), 9) + 1) : []
      if (!local) network.send({ type: 'deal', round, cards })
      actionScreen()
    }

    function localStart() {
      stake = api.start(true)
      if (!stake) return
      seat = 0
      local = true
      begin()
    }

    function settle(random) {
      const results = [0, 1].map(i => game.score(i, moves, cards, random))
      const difference = Math.sign(results[0].points - results[1].points)
      const winner = difference === 0 ? -1 : difference > 0 ? 0 : 1
      const label = winner === -1 ? 'Unentschieden' : local ? player(winner) + ' gewinnt!' :
        winner === seat ? 'Du gewinnst!' : 'Runde verloren'
      const perspective = local ? 0 : seat
      api.finish(1 + (perspective ? -difference : difference), label)
      const panels = results.map((r, i) => banner(i, r.value, r.detail, i === winner)).join('')
      lastResult = `<small>Runde ${round} · ${amount(stake * 2)} Chips</small>
        <div class="duo-versus duo-reveal">${panels}</div><h3>${label}</h3>`
      round++
      ready = [false, false]
      phase = 'ready'
      if (local) {
        render(lastResult + `<p>Spieler 2 · ${amount(api.guestChips())} Chips</p>
          <div class="duo-actions">${button('exit', 'Zur Auswahl')}${button('local', 'Revanche', true)}</div>`)
      } else readyScreen()
    }

    function resolveAsHost() {
      const random = Array.from({ length: 10 }, () => api.random())
      if (!local) network.send({ type: 'result', round, moves, random })
      settle(random)
    }

    function choose(move) {
      if (phase !== 'move' || !validMove(seat, move)) return
      api.sound('flip')
      moves[seat] = move
      if (local) {
        if (seat === 1) return resolveAsHost()
        seat = 1
        phase = 'pass'
        render(`<small>Runde ${round}</small><h3>Weiter an Spieler 2</h3>
          <p>Spieler 1 hat gewählt. Die Wahl bleibt bis zur Auswertung verdeckt.</p>${button('pass', 'Ich bin Spieler 2', true)}`)
        return
      }
      phase = 'waiting'
      render('<h3>Zug abgegeben</h3><p>Warte auf die Auswertung …</p>')
      // The guest sends their choice only after the host has locked theirs.
      if (seat === 0) network.send({ type: 'locked', round })
      else if (partnerLocked) network.send({ type: 'move', round, move })
    }

    function readyScreen() {
      phase = 'ready'
      const status = ready[seat] ? 'Warte auf dein Gegenüber …' :
        ready[1 - seat] ? 'Dein Gegenüber ist bereit.' : 'Beide müssen den Einsatz bestätigen.'
      const action = ready[seat] ? '' : button('accept', amount(stake) + ' Chips setzen', true)
      render((lastResult || `<img class="duo-art" src="${art(id)}" alt="${title}"><h3>Zu zweit verbunden</h3>`) +
        `<p>${status}</p>${action}`, button('exit', 'Tisch verlassen'))
    }

    function accept() {
      if (phase !== 'ready' || ready[seat] || !api.start()) return
      ready[seat] = true
      network.send({ type: 'ready', round })
      if (!seat && ready[1]) begin()
      else readyScreen()
    }

    function receive(msg) {
      if (!msg || !network) return
      if (msg.type === 'welcome' && seat === 1 && phase === 'connecting') {
        if (!Number.isInteger(msg.stake) || msg.stake < 1 || msg.stake > 10000) return leave('Ungültiger Einsatz.')
        stake = msg.stake
        api.tableBet(stake)
        readyScreen()
        return
      }
      if (msg.round !== round) return
      if (msg.type === 'ready' && phase === 'ready') {
        ready[1 - seat] = true
        if (!seat && ready[0]) begin()
        else readyScreen()
      } else if (msg.type === 'deal' && seat && phase === 'ready' && ready.every(Boolean)) {
        if (!Array.isArray(msg.cards) || msg.cards.length !== (id === 'blitz' ? 4 : 0) ||
          !msg.cards.every(n => Number.isInteger(n) && n >= 2 && n <= 10)) return leave('Ungültige Karten.')
        cards = msg.cards
        partnerLocked = false
        moves = [null, null]
        actionScreen()
      } else if (msg.type === 'locked' && seat && !partnerLocked && ['move', 'waiting'].includes(phase)) {
        partnerLocked = true
        if (phase === 'waiting') network.send({ type: 'move', round, move: moves[1] })
      } else if (msg.type === 'move' && !seat && phase === 'waiting' && validMove(1, msg.move)) {
        moves[1] = msg.move
        resolveAsHost()
      } else if (msg.type === 'result' && seat && phase === 'waiting' && partnerLocked) {
        if (!Array.isArray(msg.moves) || !validMove(0, msg.moves[0]) || msg.moves[1] !== moves[1] ||
          !Array.isArray(msg.random) || msg.random.length !== 10 ||
          !msg.random.every(n => Number.isFinite(n) && n >= 0 && n < 1)) return leave('Ungültige Auswertung.')
        moves[0] = msg.moves[0]
        settle(msg.random)
      }
    }

    function online(code) {
      if (!window.Peer || !window.RTCPeerConnection) return menu('Dieser Browser unterstützt keine Direktverbindung.')
      seat = code ? 1 : 0
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
      const room = code || Array.from({ length: 6 }, () => alphabet[Math.floor(api.random() * alphabet.length)]).join('')
      const roomId = roomPrefix + id + '-' + room
      stake = seat ? 0 : api.bet()
      ready = [false, false]
      api.tableBet(stake || api.bet())
      phase = 'connecting'
      network = connect(roomId, seat, {
        receive,
        error: leave,
        waiting() {
          phase = 'invite'
          const share = location.protocol.startsWith('http') ? button('copy', 'Link kopieren', true) : ''
          render(`<small>${title} · Raumcode</small><h3 class="duo-code">${room}</h3>
            <p>Dein Gegenüber gibt den Code in ${title} ein. Lass diesen Tisch geöffnet.</p>
            ${share}<p class="duo-info">Warte auf Spieler 2 …</p>`, button('exit', 'Abbrechen'))
        },
        connected() {
          if (!seat) {
            network.send({ type: 'welcome', stake })
            readyScreen()
          }
        },
      })
      render('<h3>Verbinde …</h3><p>' + title + ' · ' + room + '</p>', button('exit', 'Abbrechen'))
    }

    async function copyLink() {
      const link = new URL(location.href)
      link.hash = id + '-' + root.querySelector('.duo-code').textContent
      const info = root.querySelector('.duo-info')
      try {
        await navigator.clipboard.writeText(link.href)
        info.textContent = 'Link kopiert · Warte auf Spieler 2 …'
      } catch {
        const input = document.createElement('input')
        input.readOnly = true
        input.value = link.href
        input.setAttribute('aria-label', 'Einladungslink')
        info.replaceChildren(input)
        input.select()
      }
    }

    root.onsubmit = event => {
      event.preventDefault()
      const code = event.target.querySelector('input').value.trim().toUpperCase()
      if (codePattern.test(code)) online(code)
      else menu('Bitte gib den sechsstelligen Raumcode ein.')
    }
    root.onclick = event => {
      const action = event.target.closest('[data-do]')?.dataset.do
      if (!action) return
      if (action === 'local') localStart()
      if (action === 'exit') leave()
      if (action === 'pass' && phase === 'pass') actionScreen()
      if (action.startsWith('move-')) choose(Number(action.slice(5)))
      if (action === 'host') online()
      if (action === 'copy') copyLink()
      if (action === 'accept') accept()
    }
    if (api.room) {
      try { history.replaceState(null, '', location.href.split('#')[0]) } catch {}
      online(api.room)
    } else menu()
    return () => {
      network?.close()
      root.onclick = root.onsubmit = null
    }
  }

  function connect(roomId, guest, handlers) {
    let closed = false
    let channel
    let peer
    let deadline
    function close() {
      closed = true
      clearTimeout(deadline)
      channel?.close()
      peer?.destroy()
    }
    function fail(message) {
      if (closed) return
      close()
      handlers.error(message)
    }
    function timeout() {
      clearTimeout(deadline)
      deadline = setTimeout(() => fail('Keine Verbindung. Prüft den Code und das Netzwerk.'), 20000)
    }
    function bind(connection) {
      if (channel || closed) {
        connection.on('open', () => connection.close())
        return
      }
      channel = connection
      timeout()
      channel.on('open', () => {
        if (closed) return
        clearTimeout(deadline)
        handlers.connected()
      })
      channel.on('data', data => {
        if (!closed) handlers.receive(data)
      })
      channel.on('close', () => fail('Dein Gegenüber hat den Tisch verlassen.'))
      channel.on('error', () => fail('Die Verbindung wurde unterbrochen.'))
    }
    // PeerJS introduces the two browsers. Only the data channel carries game moves.
    queueMicrotask(() => {
      if (closed) return
      timeout()
      try {
        peer = new window.Peer(guest ? undefined : roomId)
        peer.on('error', error => {
          if (channel?.open && error.type === 'network') return
          fail(error.type === 'peer-unavailable' ? 'Raum nicht gefunden. Prüft Spiel und Code.' :
            'Verbindung fehlgeschlagen. Bitte erneut versuchen.')
        })
        peer.on('disconnected', () => {
          if (!channel?.open) fail('Die Raumverbindung wurde getrennt.')
        })
        peer.on('connection', connection => {
          if (!guest) bind(connection)
          else connection.close()
        })
        peer.on('open', () => {
          if (closed) return
          clearTimeout(deadline)
          if (guest) bind(peer.connect(roomId, { reliable: true, serialization: 'json' }))
          else handlers.waiting()
        })
      } catch {
        fail('Raum konnte nicht geöffnet werden.')
      }
    })
    return { close, send: message => channel.send(message) }
  }

  for (const [id, game] of Object.entries(designs)) {
    window.games[id] = {
      rules: game.rules + ' Beide setzen gleich viel. Der Gewinner bekommt den Pot, bei Gleichstand bekommen beide ihren Einsatz zurück. Am selben Gerät gehört das Hauptguthaben Spieler 1. Spieler 2 hat eigene 10.000 Chips und erhält bei Bedarf kostenlos Nachschub. Online spielt jeder mit seinem eigenen Guthaben.',
      mount: (root, api) => mount(root, api, id, game),
    }
  }
})()

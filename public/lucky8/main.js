'use strict'

const $ = (selector) => document.querySelector(selector)
const sprite = $('#i-house') ? '' : 'icons.svg'
const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="${sprite}#i-${name}"/></svg>`
// Reuse a short URL for each embedded image, especially in the 50-round history.
const imageUrls = new Map()
function art(id) {
  if (imageUrls.has(id)) return imageUrls.get(id)
  const data = window.luckyArt?.[id]
  if (!data) return `assets/${id}.webp`
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }))
  imageUrls.set(id, url)
  delete window.luckyArt[id]
  return url
}
const catalog = {
  slots: { name: 'Lucky 7', type: 'Klassiker' },
  roulette: { name: 'Roulette', type: 'Klassiker' },
  blackjack: { name: 'Blackjack', type: 'Karten' },
  crash: { name: 'Crash', type: 'Arcade' },
  plinko: { name: 'Plinko', type: 'Arcade' },
  mines: { name: 'Mines', type: 'Arcade' },
  dice: { name: 'Dice', type: 'Klassiker' },
  hilo: { name: 'Hi-Lo', type: 'Karten' },
  coin: { name: 'Coin Clash', type: 'Multiplayer', host: 'slots' },
  duel: { name: 'Dice Duel', type: 'Multiplayer', host: 'dice' },
  blitz: { name: '21 Blitz', type: 'Multiplayer', host: 'blackjack' },
  gold: { name: 'Gold Rush', type: 'Multiplayer', host: 'mines' },
}
const featured = [
  ['blackjack', 'Schlag den Dealer und knack die 21.', '#27105a', '#771ce6aa'],
  ['crash', 'Steig aus, bevor die Rakete abstürzt.', '#0a1341', '#313adfaa'],
  ['roulette', 'Rot oder Schwarz? Die Kugel entscheidet.', '#032b26', '#00956499'],
]
const filters = { Alle: 'grid-2x2', Multiplayer: 'users', Karten: 'spade', Klassiker: 'layers', Arcade: 'rocket' }
const digits = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 1 })
const fmt = (n) => digits.format(n)
const main = $('#main')
const modal = $('#modal')
const storageKey = 'lucky8.v1'
let state = {
  balance: 1000000,
  guestBalance: 1000000,
  bet: 100,
  favorites: [],
  history: [],
  sound: true,
  count: 0,
  wins: 0,
  best: 0,
}
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (!saved || !Number.isSafeInteger(saved.balance) || saved.balance < 0) return
    if (!Number.isSafeInteger(saved.guestBalance) || saved.guestBalance < 0) saved.guestBalance = 1000000
    saved.history = saved.history
      .filter((entry) => entry && Object.hasOwn(catalog, entry.id))
      .slice(0, 50)
    saved.favorites = saved.favorites.filter((id) => Object.hasOwn(catalog, id))
    saved.bet = Math.max(1, Math.min(10000, Math.round(saved.bet) || 100))
    Object.assign(state, saved)
  } catch {}
}
loadState()
let page = 'lobby'
let category = 'Alle'
let slide = 0
let activeGame
let toastTimer
let audio

document
  .querySelectorAll('[data-icon]')
  .forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)))

function displayBalance() {
  const chips = state.balance / 100
  $('#balance').textContent = chips >= 1000000 ? compact.format(chips) : fmt(chips)
  $('#wallet').ariaLabel = `${fmt(chips)} Spielchips, Spielgeld aufladen`
}

function save() {
  displayBalance()
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {}
}

function sound(effect) {
  if (!state.sound) return
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)()
    if (audio.state === 'suspended') audio.resume().catch(() => {})
    const tones = {
      tick: [530],
      flip: [320, 405],
      pop: [715],
      win: [523, 659, 784, 1046],
      lost: [392, 294],
    }
    const notes = tones[effect] || tones.tick
    notes.forEach((pitch, i) => {
      const start = audio.currentTime + i * 0.075
      const osc = audio.createOscillator()
      const gain = audio.createGain()
      osc.frequency.value = pitch
      osc.type = 'sine'
      gain.gain.setValueAtTime(0.055, start)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18)
      osc.connect(gain).connect(audio.destination)
      osc.start(start)
      osc.stop(start + 0.2)
    })
  } catch {}
}

function toast(message, tone = '') {
  const box = $('#toast')
  if (tone === 'won') $('#balance').classList.add('collect')
  box.textContent = message
  box.className = `visible ${tone}`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (box.className = ''), 2600)
}

function dialog(title, html, action) {
  $('#modal-title').textContent = title
  $('#modal-body').innerHTML = html
  if (action)
    $('#confirm').onclick = () => {
      modal.close()
      action()
    }
  if (!modal.open) modal.showModal()
}

function wallet() {
  dialog(
    'Spielgeld',
    `<p>Du hast <b>${fmt(state.balance / 100)} Chips</b>. Füll dein Guthaben jederzeit kostenlos auf. Die Chips haben keinen Geldwert.</p>
    <button class="primary" id="confirm">${icon('plus')} 10.000 Chips holen</button>`,
    () => {
      state.balance += 1000000
      save()
      sound('win')
      toast('+10.000 Chips', 'won')
    },
  )
}

function syncSound() {
  const button = $('#sound')
  button.innerHTML = icon(state.sound ? 'volume-2' : 'volume-x')
  button.title = button.ariaLabel = state.sound ? 'Ton aus' : 'Ton an'
}

function heart(id) {
  return `<button data-heart="${id}" class="circle heart" aria-label="${catalog[id].name} als Favorit" aria-pressed="${state.favorites.includes(id)}">${icon('heart')}</button>`
}

function showSlide(index) {
  slide = (index + featured.length) % featured.length
  const [id, text, color, glow] = featured[slide]
  const hero = $('.hero')
  hero.style.setProperty('--hero', color)
  hero.style.setProperty('--glow', glow)
  hero.innerHTML = `
    <img class="hero-art" alt="" src="${art('hero-' + id)}">
    <div class="hero-copy">
      <div class="eyebrow">${icon('flame')} Im Spotlight</div>
      <h1>${catalog[id].name}</h1>
      <p>${text}</p>
      <button class="primary" data-page="${id}">${icon('play')}Jetzt spielen</button>
    </div>
    <div class="dots">${featured.map(([key], i) => `<button aria-label="${catalog[key].name} anzeigen" data-slide="${i}" class="${i === slide ? 'selected' : ''}"></button>`).join('')}</div>
    <div class="arrows">
      <button class="circle" aria-label="Vorheriges Spiel" data-slide="${slide - 1}">${icon('chevron-left')}</button>
      <button class="circle" aria-label="Nächstes Spiel" data-slide="${slide + 1}">${icon('chevron-right')}</button>
    </div>`
}

function empty(symbol, text) {
  return `<div class="empty">${icon(symbol)}<p>${text}</p><button class="primary" data-page="lobby">Zur Lobby</button></div>`
}

function renderGrid() {
  const saved = page === 'favorites'
  const ids = Object.keys(catalog).filter((id) =>
    saved ? state.favorites.includes(id) : category === 'Alle' || catalog[id].type === category,
  )
  $('#listing').innerHTML = `
    <div class="section-head">
      <h2>${icon(saved ? 'heart' : 'gamepad-2')}${saved ? 'Favoriten' : 'Casino-Spiele'}</h2>
      ${
        saved
          ? ''
          : `<div class="filters">${Object.entries(filters)
              .map(
                ([type, symbol]) =>
                  `<button class="${category === type ? 'selected' : ''}" aria-pressed="${category === type}" data-filter="${type}">${icon(symbol)}${type}</button>`,
              )
              .join('')}</div>`
      }
    </div>
    ${
      ids.length
        ? `<div class="catalog">${ids
            .map(
              (id) => `
      <article class="tile">
        <button class="cover" aria-label="${catalog[id].name} spielen" data-page="${id}">
          <img src="${art(id)}" alt="${catalog[id].name}">
          ${catalog[id].type === 'Multiplayer' ? '<span class="duo-badge">' + icon('users') + ' 1v1</span>' : ''}
          <span class="tile-play">${icon('play')}</span>
        </button>${heart(id)}
      </article>`,
            )
            .join('')}</div>`
        : empty('heart', 'Tippe auf das Herz an einem Spiel, um es hier zu speichern.')
    }`
}

function showLobby() {
  main.innerHTML =
    '<section class="hero" aria-label="Empfohlene Spiele"></section><section id="listing"></section>'
  showSlide(slide)
  let start
  $('.hero').ontouchstart = (e) => (start = e.touches[0].clientX)
  $('.hero').ontouchend = (e) => {
    const distance = start - e.changedTouches[0].clientX
    if (Math.abs(distance) > 48) showSlide(slide + Math.sign(distance))
  }
  renderGrid()
}

function showHistory() {
  const content = state.history
    .map(({ id, time, stake, net }) => {
      const date = new Date(time).toLocaleString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
      return `<button class="row" data-page="${id}">
      <img src="${art(id)}" alt="">
      <span><b>${catalog[id].name}</b><small>${date}</small></span>
      <span>Einsatz <b>${fmt(stake)}</b></span>
      <strong class="${net > 0 ? 'won' : net < 0 ? 'lost' : ''}">${net > 0 ? '+' : ''}${fmt(net / 100)}</strong>
      ${icon('chevron-right')}</button>`
    })
    .join('')
  main.innerHTML = `<div class="section-head"><h2>${icon('history')}Verlauf</h2></div>
    ${content || empty('history', 'Deine letzten 50 Runden erscheinen hier.')}`
}

function showGame(id) {
  const game = window.games[id]
  main.innerHTML = `
    <div class="table-heading">
      <button class="circle" data-page="lobby" aria-label="Zur Lobby">${icon('arrow-left')}</button>
      <h1>${catalog[id].name}</h1>
      <div class="actions">${heart(id)}<button class="secondary" id="rules">${icon('circle-help')}Regeln</button></div>
    </div>
    <div class="table">
      <aside class="stake">
        <img class="host" alt="" src="${art('host-' + (catalog[id].host || id))}">
        <label for="bet">Einsatz</label>
        <div class="adjust">
          <button class="circle" data-factor=".5" aria-label="Einsatz halbieren">${icon('minus')}</button>
          <input id="bet" type="text" inputmode="numeric" maxlength="5" value="${state.bet}" autocomplete="off">
          <button class="circle" data-factor="2" aria-label="Einsatz verdoppeln">${icon('plus')}</button>
        </div>
        <div class="quick">${[10, 50, 100, 500].map((value) => `<button data-value="${value}">${value}</button>`).join('')}</div>
        <div class="result" role="status">Bereit zum Spielen</div>
      </aside>
      <section id="board" aria-label="${catalog[id].name}"></section>
    </div>`
  const input = $('#bet')
  const stake = $('.stake')
  const result = $('.result')
  const session = { id, wager: 0, multiplayer: catalog[id].type === 'Multiplayer' }
  activeGame = session
  function setBet(value) {
    if (session.wager || session.fixedBet) return
    state.bet = Math.min(10000, Math.max(1, Math.round(Number(value)) || 1))
    input.value = state.bet
    stake
      .querySelectorAll('[data-value]')
      .forEach((b) => b.classList.toggle('chosen', Number(b.dataset.value) === state.bet))
    save()
  }
  function lock(playing) {
    stake.querySelectorAll('button,input').forEach((el) => (el.disabled = playing || !!session.fixedBet))
    stake.classList.toggle('playing', playing)
    if (playing) window.addEventListener('beforeunload', confirmLeave)
    else window.removeEventListener('beforeunload', confirmLeave)
  }
  function confirmLeave(event) {
    event.preventDefault()
    event.returnValue = true
  }
  setBet(state.bet)
  input.onfocus = () => input.select()
  input.onchange = () => setBet(input.value)
  input.onkeydown = (e) => {
    if (e.key === 'Enter') input.blur()
  }
  stake.onclick = (e) => {
    const b = e.target.closest('button')
    if (b) setBet(b.dataset.value || state.bet * Number(b.dataset.factor))
  }
  $('#rules').onclick = () => {
    dialog(
      catalog[id].name + ' – Regeln',
      '<p class="rules"></p><button class="primary" id="confirm">Verstanden</button>',
      () => {},
    )
    $('.rules').textContent = game.rules
  }

  const api = {
    title: catalog[id].name,
    icon,
    art,
    room: invitation?.[1] === id && location.hash ? invitation[2] : null,
    random() {
      const sample = new Uint32Array(1)
      crypto.getRandomValues(sample)
      return sample[0] / 4294967296
    },
    sound: (name) => {
      if (session === activeGame) sound(name)
    },
    bet: () => state.bet,
    tableBet(value) {
      if (session !== activeGame || session.wager) return
      session.fixedBet = false
      if (value) setBet(value)
      session.fixedBet = !!value
      lock(false)
    },
    guestChips: () => state.guestBalance / 100,
    start(localDuel = false) {
      if (session !== activeGame || session.wager) return 0
      setBet(input.value)
      if (state.bet * 100 > state.balance) {
        wallet()
        return 0
      }
      $('#toast').className = ''
      session.wager = state.bet
      session.localDuel = localDuel
      if (localDuel) {
        if (state.guestBalance < session.wager * 100) {
          state.guestBalance += 1000000
          toast('Spieler 2 erhält 10.000 Chips', 'won')
        }
        state.guestBalance -= session.wager * 100
      }
      state.balance -= session.wager * 100
      save()
      lock(true)
      result.className = 'result'
      result.removeAttribute('title')
      result.textContent = 'Runde läuft'
      sound('flip')
      return session.wager
    },
    refund() {
      if (session !== activeGame || !session.wager) return
      state.balance += session.wager * 100
      if (session.localDuel) state.guestBalance += session.wager * 100
      session.wager = 0
      lock(false)
      save()
      result.textContent = 'Einsatz zurück'
    },
    finish(multiplier, message) {
      if (session !== activeGame || !session.wager) return
      const wager = session.wager
      const payout = Math.round(multiplier * wager * 100)
      if (!Number.isSafeInteger(payout) || payout < 0) throw new Error('Ungültige Auszahlung')
      session.wager = 0
      const net = payout - wager * 100
      state.balance += payout
      if (session.localDuel) state.guestBalance += 2 * wager * 100 - payout
      state.count++
      if (net > 0) state.wins++
      state.best = Math.max(state.best, net)
      state.history.unshift({ id, time: Date.now(), stake: wager, net })
      state.history.length = Math.min(50, state.history.length)
      save()
      lock(false)
      const tone = net > 0 ? 'won' : net < 0 ? 'lost' : ''
      const amount = `${net > 0 ? '+' : ''}${fmt(net / 100)} Chips`
      result.className = 'result ' + tone
      result.textContent = `${message} · ${amount}`
      result.title = result.textContent
      sound(net > 0 ? 'win' : net < 0 ? 'lost' : 'pop')
      toast(amount, tone)
    },
  }
  session.abandon = session.multiplayer ? api.refund : () => api.finish(0, 'Abgebrochen')
  session.cleanup = game.mount($('#board'), api)
}

function openPage(next) {
  if (activeGame) {
    activeGame.cleanup?.()
    activeGame = null
  }
  page = next
  document
    .querySelectorAll('nav button')
    .forEach((b) => b.classList.toggle('current', b.dataset.page === page))
  if (page === 'lobby') showLobby()
  else if (page === 'history') showHistory()
  else if (page === 'favorites') {
    main.innerHTML = '<section id="listing"></section>'
    renderGrid()
  } else showGame(page)
  window.scrollTo(0, 0)
}

function navigate(next) {
  if (activeGame?.wager) {
    dialog(
      'Runde verlassen?',
      `<p>${activeGame.multiplayer ? 'Das Duell wird abgebrochen. Beide bekommen ihren Einsatz zurück.' :
        'Dein Einsatz von ' + fmt(activeGame.wager) + ' Chips verfällt, wenn du die laufende Runde verlässt.'}</p>
      <button class="primary" id="stay">Weiterspielen</button>
      <button class="secondary" id="confirm">Verlassen</button>`,
      () => {
        activeGame.abandon()
        openPage(next)
      },
    )
    $('#stay').onclick = () => modal.close()
    return
  }
  openPage(next)
}

document.addEventListener('click', (e) => {
  const button = e.target.closest('button')
  if (!button) return
  const data = button.dataset
  if (data.page) {
    if (page === 'lobby' && data.page === 'lobby') category = 'Alle'
    navigate(data.page)
  } else if (data.filter) {
    category = data.filter
    renderGrid()
  } else if (data.slide !== undefined) showSlide(Number(data.slide))
  else if (data.heart) {
    const id = data.heart
    if (state.favorites.includes(id)) state.favorites = state.favorites.filter((item) => item !== id)
    else state.favorites.push(id)
    save()
    sound('pop')
    if (page === 'favorites') renderGrid()
    else button.setAttribute('aria-pressed', state.favorites.includes(id))
  }
})
$('#wallet').onclick = wallet
$('#balance').onanimationend = () => $('#balance').classList.remove('collect')
$('#close').onclick = () => modal.close()
modal.addEventListener('click', (e) => {
  const rect = modal.getBoundingClientRect()
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
    modal.close()
})
$('#sound').onclick = () => {
  state.sound = !state.sound
  syncSound()
  save()
  sound('pop')
}
$('#profile').onclick = () =>
  dialog(
    'Meine Statistik',
    `
  <div class="stat">${icon('gamepad-2')} Runden <strong>${fmt(state.count)}</strong></div>
  <div class="stat">${icon('trophy')} Siege <strong>${fmt(state.wins)}</strong></div>
  <div class="stat">${icon('coins')} Höchster Gewinn <strong>${fmt(state.best / 100)} Chips</strong></div>
  <button class="primary" id="confirm">Verlauf ansehen</button>`,
    () => navigate('history'),
  )

window.addEventListener('storage', (event) => {
  if (event.key !== storageKey) return
  const bet = state.bet
  loadState()
  if (activeGame) state.bet = bet
  displayBalance()
  syncSound()
  if (page === 'history') showHistory()
  else if (page === 'favorites' || page === 'lobby') renderGrid()
  else $('.actions .heart').setAttribute('aria-pressed', state.favorites.includes(page))
})
displayBalance()
syncSound()
const invitation = /^#(coin|duel|blitz|gold)-([A-Z2-9]{6})$/.exec(location.hash)
openPage(invitation ? invitation[1] : 'lobby')

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')

const script = fs.readFileSync(path.join(__dirname, '..', 'assets', 'client.js'), 'utf8')
const KEY = 'dsh-stand-reminder:v1'
const MINUTE = 60000
const TICK_MS = 15 * 1000

function fixture(seed = null) {
  const dom = new JSDOM('<!doctype html><body><textarea></textarea></body>', {
    url: 'http://127.0.0.1:3674/', pretendToBeVisual: true, runScripts: 'outside-only',
  })
  const { window } = dom
  let now = new Date(2026, 10, 16, 10).getTime()
  const DateClass = window.Date
  window.Date = class extends DateClass {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  const timers = new Map()
  let id = 0
  const schedule = (fn, delay, repeat) => {
    timers.set(++id, { fn, at: now + delay, repeat })
    return id
  }
  window.setTimeout = (fn, delay) => schedule(fn, delay, 0)
  window.setInterval = (fn, delay) => schedule(fn, delay, delay)
  window.clearTimeout = window.clearInterval = (id) => timers.delete(id)
  Object.defineProperty(window.navigator, 'language', { value: 'zh-CN' })
  let saves = 0
  const nativeSetItem = window.Storage.prototype.setItem
  window.Storage.prototype.setItem = function (key, value) {
    if (key === KEY) saves++
    return nativeSetItem.call(this, key, value)
  }
  if (seed) window.localStorage.setItem(KEY, JSON.stringify(seed))
  window.eval(script)
  const api = window.__dshStandReminder
  const host = window.document.getElementById('dsh-stand-reminder')
  const el = (id) => host.shadowRoot.getElementById(id)
  return {
    window, api, host, el,
    now: () => now,
    saveCount: () => saves,
    resetSaves: () => { saves = 0 },
    tickNow() {
      for (const timer of timers.values()) if (timer.repeat === TICK_MS) timer.fn()
    },
    skip(ms) {
      now += ms
      for (const timer of timers.values()) timer.at += ms
    },
    change(id, value) {
      const field = el(id)
      if (typeof value === 'boolean') field.checked = value
      else field.value = String(value)
      field.dispatchEvent(new window.Event('change'))
    },
    sync(patch) {
      const saved = JSON.parse(window.localStorage.getItem(KEY))
      const settings = Object.assign({}, saved.settings, patch.settings)
      window.localStorage.setItem(KEY, JSON.stringify(Object.assign(saved, patch, { settings })))
      window.dispatchEvent(new window.StorageEvent('storage', { key: KEY }))
    },
    advance(ms) {
      const end = now + ms
      while (true) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0]
        if (!next || next[1].at > end) break
        const [key, timer] = next
        now = timer.at
        if (timer.repeat) timer.at += timer.repeat
        else timers.delete(key)
        timer.fn()
      }
      now = end
    },
    jump(hour, minute = 0, day = 16) {
      const previous = now
      now = new Date(2026, 10, day, hour, minute).getTime()
      const shift = now - previous
      const ticks = []
      for (const timer of timers.values()) {
        timer.at += shift
        if (timer.repeat === TICK_MS) ticks.push(timer.fn)
      }
      ticks.forEach((fn) => fn())
      window.document.dispatchEvent(new window.Event('visibilitychange'))
    },
    close: () => dom.window.close(),
  }
}

function scenario(name, run) {
  test(name, () => {
    const f = fixture()
    try { run(f) } finally { f.close() }
  })
}

function multiFixture(useWebLocks = true, options = {}) {
  let now = new Date(2026, 10, 16, 10).getTime()
  let timerId = 0
  const fixtureId = ++multiFixture.id
  const fixtureScript = script.replace(
    "var TIMER_LOCK = STORAGE_KEY + ':timer'",
    "var TIMER_LOCK = STORAGE_KEY + ':timer:" + fixtureId + "'",
  )
  const timers = new Map()
  const backing = new Map()
  if (options.seed) backing.set(KEY, JSON.stringify(options.seed))
  const pages = []
  const lockStats = { requests: 0, nullCallbacks: 0, acquired: 0 }
  let lockOwner = null
  let releaseLock = null
  const schedule = (fn, delay, repeat, owner) => {
    const id = ++timerId
    timers.set(id, { fn, at: now + delay, repeat, owner })
    return id
  }
  const deliver = (key, oldValue, newValue, source) => {
    schedule(() => {
      for (const page of pages) {
        if (page === source || page.closed) continue
        page.window.dispatchEvent(new page.window.StorageEvent('storage', {
          key,
          oldValue,
          newValue,
        }))
      }
    }, 1, 0)
  }
  const createPage = () => {
    const dom = new JSDOM('<!doctype html><body><textarea></textarea></body>', {
      url: 'http://127.0.0.1:3674/', pretendToBeVisual: true, runScripts: 'outside-only',
    })
    const { window } = dom
    const DateClass = window.Date
    window.Date = class extends DateClass {
      constructor(...args) { super(...(args.length ? args : [now])) }
      static now() { return now }
    }
    window.setTimeout = (fn, delay) => schedule(fn, Number(delay) || 0, 0, page)
    window.setInterval = (fn, delay) => schedule(fn, delay, delay, page)
    window.clearTimeout = window.clearInterval = (id) => timers.delete(id)
    Object.defineProperty(window.navigator, 'language', { value: 'zh-CN', configurable: true })
    let hidden = false
    Object.defineProperty(window.document, 'hidden', {
      get: () => hidden,
      configurable: true,
    })
    Object.defineProperty(window.document, 'visibilityState', {
      get: () => window.document.hidden ? 'hidden' : 'visible',
      configurable: true,
    })
    const storageListeners = []
    const localStorage = {
      getItem: (key) => backing.has(key) ? backing.get(key) : null,
      setItem(key, value) {
        const oldValue = backing.has(key) ? backing.get(key) : null
        const next = String(value)
        backing.set(key, next)
        deliver(key, oldValue, next, page)
      },
      removeItem(key) {
        const oldValue = backing.has(key) ? backing.get(key) : null
        backing.delete(key)
        deliver(key, oldValue, null, page)
      },
    }
    Object.defineProperty(window, 'localStorage', { value: localStorage, configurable: true })
    if (useWebLocks) Object.defineProperty(window.navigator, 'locks', {
      value: options.realLocks ? navigator.locks : {
        request(name, opts, callback) {
          lockStats.requests++
          if (lockOwner) {
            return Promise.resolve().then(() => {
              lockStats.nullCallbacks++
              return callback(null)
            })
          }
          lockOwner = page
          lockStats.acquired++
          const finish = (result, failed) => {
            if (lockOwner === page) {
              lockOwner = null
              releaseLock = null
            }
            return failed ? Promise.reject(result) : Promise.resolve(result)
          }
          releaseLock = () => {
            if (lockOwner !== page) return
            lockOwner = null
            releaseLock = null
          }
          try {
            return Promise.resolve().then(() => callback({ name })).then(
              (result) => finish(result, false),
              (error) => finish(error, true),
            )
          } catch (error) {
            return finish(error, true)
          }
        },
      },
      configurable: true,
    })
    const page = {
      window, localStorage, storageListeners, closed: false,
      api: null, host: null, el: null, gets: [], writes: [],
    }
    window.fetch = (url, fetchOptions = {}) => {
      if (fetchOptions.method === 'PUT') {
        page.writes.push(JSON.parse(fetchOptions.body))
        return Promise.resolve({ status: 200 })
      }
      if (options.pendingGets) {
        return new Promise((resolve) => page.gets.push(resolve))
      }
      return Promise.resolve({ status: 204 })
    }
    window.addEventListener('storage', (event) => {
      for (const listener of storageListeners) listener(event)
    })
    let mounted = false
    window.addEventListener('dsh-stand-reminder-ready', () => { mounted = true })
    window.eval(fixtureScript)
    page.api = window.__dshStandReminder
    page.host = window.document.getElementById('dsh-stand-reminder')
    page.el = (id) => page.host.shadowRoot.getElementById(id)
    page.change = (id, value) => {
      const field = page.el(id)
      if (typeof value === 'boolean') field.checked = value
      else field.value = String(value)
      field.dispatchEvent(new window.Event('change'))
    }
    page.ready = () => mounted
    page.resolveGet = (data, status) => {
      const resolve = page.gets.shift()
      if (!resolve) throw new Error('没有待处理的 GET')
      resolve({ status: status || (data === null ? 204 : 200), json: () => Promise.resolve(data) })
    }
    page.hide = () => {
      hidden = true
      window.document.dispatchEvent(new window.Event('visibilitychange'))
    }
    page.show = () => {
      hidden = false
      window.document.dispatchEvent(new window.Event('visibilitychange'))
    }
    page.pagehide = () => {
      window.dispatchEvent(new window.Event('pagehide'))
    }
    page.pageshow = () => {
      window.dispatchEvent(new window.Event('pageshow'))
    }
    page.close = () => {
      if (page.closed) return
      page.pagehide()
      if (lockOwner === page && releaseLock) releaseLock()
      page.closed = true
      pages.splice(pages.indexOf(page), 1)
      for (const [id, timer] of timers) if (timer.owner === page) timers.delete(id)
      dom.window.close()
    }
    pages.push(page)
    return page
  }
  const a = createPage()
  while (!a.ready()) advance(300)
  const b = createPage()
  while (!b.ready()) advance(300)
  return {
    pages: [a, b],
    addPage: createPage,
    fixtureId,
    lockStats,
    now: () => now,
    jump(ms) {
      now += ms
      for (const timer of timers.values()) timer.at += ms
    },
    advance(ms) {
      const end = now + ms
      let guard = 0
      while (true) {
        const next = [...timers].sort((x, y) => x[1].at - y[1].at || x[0] - y[0])[0]
        if (!next || next[1].at > end) break
        if (++guard > 100000) throw new Error('定时器循环')
        const [id, timer] = next
        if (timer.owner && timer.owner.closed) { timers.delete(id); continue }
        now = timer.at
        if (timer.repeat) timer.at += timer.repeat
        else timers.delete(id)
        timer.fn()
      }
      now = end
    },
    async settle() {
      for (let i = 0; i < 12; i++) {
        await new Promise(setImmediate)
        this.advance(0)
      }
    },
    close() { a.close(); b.close() },
  }
}

multiFixture.id = 0

const turn = async () => {
  await new Promise(setImmediate)
  await new Promise(setImmediate)
}

function localDaySeed() {
  return {
    settings: { interval: 30, sound: false, volume: 70, scale: 1, sizeVer: 2, uiFont: 32, waterOn: true, waterGoal: 8, showWork: true, lang: 'zh' },
    pcOn: true, away: false, offWork: false, dayKey: '2026-11-16',
    workedMs: 10 * MINUTE, waterMs: 5 * MINUTE, drinks: 0,
    fullSince: null, chimeCup: -1, fullRetried: false,
    nextDueAt: new Date(2026, 10, 16, 10).getTime() + 30 * MINUTE,
    pausedUntil: null, rev: 1, timingAt: new Date(2026, 10, 16, 10).getTime(),
  }
}

function remoteDay() {
  return {
    settings: { scale: 1, sizeVer: 2, lang: 'en' },
    pos: { h: 'right', hOff: 28, v: 'bottom', vOff: 300, left: 0, flip: false },
    miniPos: null,
    day: { dayKey: '2026-11-16', workedMs: 60 * MINUTE, waterMs: 20 * MINUTE, drinks: 3, fullSince: null },
  }
}

function progress(page) {
  return {
    workedMs: page.api.state.workedMs,
    waterMs: page.api.state.waterMs,
    drinks: page.api.state.drinks,
  }
}

function dragPet(page) {
  const pet = page.el('pet')
  pet.dispatchEvent(new page.window.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 71, clientX: 200, clientY: 300 }))
  pet.dispatchEvent(new page.window.PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 71, clientX: 120, clientY: 260 }))
  pet.dispatchEvent(new page.window.PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 71, clientX: 120, clientY: 260 }))
}

async function handoffOwner(m, owner, follower, kind) {
  if (kind === 'hide') owner.hide()
  else owner.close()
  await m.settle()
  m.advance(2501)
  await m.settle()
  assert.equal(follower.api.debug().timerLeader, true)
}

scenario('重复注入只挂载一份', ({ window }) => {
  window.eval(script)
  assert.equal(window.document.querySelectorAll('#dsh-stand-reminder').length, 1)
})

scenario('每轮提醒自动收起、重试一次，再回到正常间隔', ({ api, el, advance, now }) => {
  api.togglePc()
  advance(30 * MINUTE)
  assert.equal(api.mode, 'stand')
  assert.equal(el('card').hidden, false)
  assert.equal(api.state.nextDueAt, now() + 10 * MINUTE)
  advance(MINUTE)
  assert.equal(el('card').hidden, true)
  advance(9 * MINUTE)
  assert.equal(api.mode, 'stand')
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
  advance(30 * MINUTE)
  assert.equal(api.mode, 'stand')
  assert.equal(api.state.nextDueAt, now() + 10 * MINUTE)
})

scenario('稍后提醒五分钟，确认后重新计时', ({ api, el, advance, now }) => {
  api.togglePc()
  api.preview()
  el('snooze').click()
  assert.equal(api.state.nextDueAt, now() + 5 * MINUTE)
  advance(5 * MINUTE)
  assert.equal(el('card').hidden, false)
  el('ack').click()
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
  assert.equal(el('card').hidden, true)
})

scenario('当天暂停与手动恢复', ({ api, el, advance, now }) => {
  api.togglePc()
  api.preview()
  el('pauseToday').click()
  assert.equal(api.mode, 'paused')
  assert.equal(api.state.nextDueAt, null)
  assert.ok(api.state.pausedUntil > now())
  advance(30 * MINUTE)
  assert.equal(el('card').hidden, true)
  el('resumeBtn').click()
  assert.equal(api.state.pausedUntil, null)
  assert.equal(api.mode, 'sit')
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
})

scenario('暂停持续到当天结束，跨天回到未开机', ({ api, el, jump, now }) => {
  jump(8)
  api.preview()
  el('pauseToday').click()
  const midnight = new Date(now())
  midnight.setDate(midnight.getDate() + 1)
  midnight.setHours(0, 0, 0, 0)
  assert.equal(api.state.pausedUntil, midnight.getTime())
  jump(23, 50)
  assert.equal(api.mode, 'paused')
  assert.equal(el('card').hidden, true)
  jump(0, 1, 17)
  assert.equal(api.mode, 'boot')
  assert.equal(api.state.pausedUntil, null)
})

scenario('午休与傍晚钟点也按间隔提醒（无固定工作时段）', ({ api, el, jump, advance, now }) => {
  jump(12, 10)
  api.togglePc()
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
  advance(30 * MINUTE)
  assert.equal(api.mode, 'stand')
  el('ack').click()
  jump(17, 50)
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
  advance(30 * MINUTE)
  assert.equal(api.mode, 'stand')
})

scenario('深夜开机也正常提醒与累计工时', ({ api, jump, advance }) => {
  jump(22, 0)
  api.togglePc()
  advance(30 * MINUTE)
  assert.equal(api.mode, 'stand')
  assert.ok(api.state.workedMs >= 30 * MINUTE)
})

scenario('休眠错过提醒超过五分钟时不补弹且不累计睡眠工时', ({ api, el, jump, now }) => {
  api.togglePc()
  const worked = api.state.workedMs
  jump(11)
  assert.equal(el('card').hidden, true)
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
  assert.equal(api.state.workedMs, worked)
})

scenario('只修改喝水目标或语言不会重置站立计时', ({ api, change }) => {
  api.togglePc()
  const due = api.state.nextDueAt
  change('fWaterGoal', 10)
  change('fLang', 'en')
  assert.equal(api.state.nextDueAt, due)
  change('fInterval', 45)
  assert.notEqual(api.state.nextDueAt, due)
})

scenario('离开停止工时和蓄水，回来重启计时', ({ api, advance, now }) => {
  api.togglePc()
  advance(MINUTE)
  api.goAway()
  const { waterMs, workedMs } = api.state
  advance(2 * MINUTE)
  assert.equal(api.mode, 'away')
  assert.equal(api.state.waterMs, waterMs)
  assert.equal(api.state.workedMs, workedMs)
  api.comeBack()
  advance(1200)
  assert.equal(api.mode, 'sit')
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
})

scenario('关机后回来动画不能重新开机或计时', ({ api, advance }) => {
  api.togglePc()
  api.goAway()
  api.comeBack()
  api.togglePc()
  advance(1300)
  assert.equal(api.mode, 'off')
  assert.equal(api.state.nextDueAt, null)
  assert.equal(api.state.pcOn, false)
})

scenario('跨天打断动画并同步未开机画面', ({ api, host, el, jump, advance }) => {
  api.togglePc()
  api.drink()
  api.state.dayKey = '2026-11-15'
  jump(10)
  assert.equal(api.mode, 'boot')
  assert.equal(host.getAttribute('data-pc'), 'off')
  assert.equal(api.state.drinks, 0)
  assert.equal(api.state.workedMs, 0)
  assert.equal(api.state.nextDueAt, null)
  assert.equal(api.state.pausedUntil, null)
  assert.equal(el('card').hidden, true)
  advance(1300)
  assert.equal(api.mode, 'boot')
})

scenario('喝水立即清空满杯时刻和提示音标记', ({ api, sync }) => {
  api.togglePc()
  sync({ waterMs: 4 * 60 * MINUTE, fullSince: 123, chimeCup: 0 })
  assert.ok(api.state.fullSince)
  api.drink()
  assert.equal(api.state.fullSince, null)
  assert.equal(api.state.chimeCup, -1)
  assert.equal(api.state.fullRetried, false)
  assert.equal(api.state.waterMs, 0)
})

scenario('满杯被忽略十分钟后补响一声，每杯只补一次', ({ window, api, advance, sync }) => {
  let tones = 0
  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {} }
    resume() {}
    createOscillator() { return { frequency: {}, connect() {}, start() { tones++ }, stop() {} } }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
  }
  api.setMini(true)
  sync({ waterMs: 60 * MINUTE, fullSince: null, chimeCup: -1, fullRetried: false })
  assert.equal(api.state.chimeCup, 0)
  assert.equal(tones, 2) // 第一声：两个短音
  advance(9 * MINUTE)
  assert.equal(api.state.fullRetried, false)
  assert.equal(tones, 2)
  advance(1 * MINUTE)
  assert.equal(api.state.fullRetried, true)
  assert.equal(tones, 4) // 补响一声
  advance(30 * MINUTE)
  assert.equal(tones, 4) // 不再继续催
  api.drinkTo(0)
  assert.equal(api.state.fullRetried, false)
  assert.equal(tones, 6) // 喝掉时本身响一声
  advance(60 * MINUTE)
  assert.equal(tones, 8) // 下一杯满杯重新响第一声
})

scenario('迷你模式禁用站立测试并持续蓄水', ({ api, el, advance }) => {
  api.setMini(true)
  assert.equal(el('testNow').disabled, true)
  api.preview()
  advance(30 * MINUTE)
  assert.equal(el('card').hidden, true)
  assert.ok(api.state.waterMs > 0)
  api.setMini(false)
  assert.equal(api.mode, 'sit')
  assert.equal(el('testNow').disabled, false)
})

scenario('迷你模式关掉喝水提醒会恢复完整挂件', ({ api, host, el, change }) => {
  api.setMini(true)
  change('fWaterOn', false)
  assert.equal(host.hasAttribute('data-mini'), false)
  assert.equal(el('miniBar').hidden, true)
  assert.equal(api.state.settings.mini, false)
  assert.equal(el('miniBtn').disabled, true)
})

scenario('满杯喝掉后下一杯从正常大小开始，达到目标不再提醒空杯', ({ api, el, sync, advance }) => {
  api.setMini(true)
  sync({ waterMs: 4 * 60 * MINUTE, fullSince: 1, chimeCup: 0 })
  api.drinkTo(0)
  assert.equal(el('miniCups').children[1].style.transform, 'scale(1.000)')
  api.drinkTo(7)
  advance(60 * MINUTE)
  assert.equal(api.state.chimeCup, -1)
  assert.equal(api.state.fullSince, null)
})

scenario('非整点关机、离开、回来、喝酒和重置先结算旧状态且只存一次', ({ api, skip, resetSaves, saveCount }) => {
  api.togglePc()
  resetSaves()
  skip(7000)
  api.goAway()
  assert.equal(api.state.workedMs, 7000)
  assert.equal(api.state.waterMs, 7000)
  assert.equal(saveCount(), 1)
  skip(2000)
  resetSaves()
  api.comeBack()
  assert.equal(api.state.workedMs, 7000)
  assert.equal(api.state.waterMs, 7000)
  assert.equal(saveCount(), 1)
  skip(3000)
  resetSaves()
  api.drink()
  assert.equal(api.state.workedMs, 10000)
  assert.equal(api.state.waterMs, 0)
  assert.equal(saveCount(), 1)
  resetSaves()
  api.togglePc()
  assert.equal(api.state.workedMs, 10000)
  assert.equal(api.state.pcOn, false)
  assert.equal(saveCount(), 1)
  resetSaves()
  api.togglePc()
  assert.equal(api.state.workedMs, 0)
  assert.equal(api.state.waterMs, 0)
  assert.equal(api.state.drinks, 0)
  assert.equal(saveCount(), 1)
})

scenario('暂停与迷你切换先结算在座时长，不递归 tick 或重复存档', ({ api, skip, advance, tickNow, resetSaves, saveCount, now }) => {
  api.togglePc()
  resetSaves()
  skip(7000)
  api.pauseToday()
  assert.equal(api.state.workedMs, 7000)
  assert.equal(api.state.waterMs, 7000)
  assert.equal(saveCount(), 1)
  skip(7000)
  resetSaves()
  api.resume()
  assert.equal(api.state.workedMs, 14000)
  assert.equal(api.state.waterMs, 14000)
  assert.equal(api.state.nextDueAt, now() + 30 * MINUTE)
  assert.equal(saveCount(), 1)
  skip(7000)
  resetSaves()
  api.setMini(true)
  assert.equal(api.state.workedMs, 21000)
  assert.equal(api.state.waterMs, 21000)
  assert.equal(saveCount(), 1)
  skip(8000)
  resetSaves()
  api.setMini(false)
  assert.equal(api.state.workedMs, 29000)
  assert.equal(api.state.waterMs, 29000)
  assert.equal(saveCount(), 1)
  resetSaves()
  advance(1000)
  tickNow()
  assert.equal(api.state.workedMs, 30000)
  assert.equal(api.state.waterMs, 30000)
  assert.equal(saveCount(), 1)
})

scenario('不足两分钟的动作间隔累计，恰好两分钟视为休眠不累计', () => {
  for (const gap of [2 * MINUTE - 1, 2 * MINUTE]) {
    const f = fixture()
    try {
      f.jump(10)
      f.api.togglePc()
      f.resetSaves()
      f.skip(gap)
      f.api.drink()
      assert.equal(f.api.state.workedMs, gap < 2 * MINUTE ? gap : 0)
      assert.equal(f.api.state.waterMs, 0)
      assert.equal(f.saveCount(), 1)
    } finally { f.close() }
  }
})

scenario('迷你模式跨天重置卡片、面板、动画和暂停，刷新后仍为未开机', ({ api, host, el, window, jump, advance, tickNow }) => {
  jump(23, 59)
  api.togglePc()
  api.drink()
  api.setMini(true)
  api.pauseToday()
  el('miniGear').click()
  api.setMode('sip')
  assert.equal(host.hasAttribute('data-mini'), true)
  assert.equal(el('panel').hidden, false)
  assert.ok(api.state.pausedUntil)
  advance(60000)
  tickNow()
  assert.equal(host.hasAttribute('data-mini'), false)
  assert.equal(api.mode, 'boot')
  assert.equal(host.getAttribute('data-pc'), 'off')
  assert.equal(api.state.pcOn, false)
  assert.equal(api.state.pausedUntil, null)
  assert.equal(api.state.nextDueAt, null)
  assert.equal(api.state.workedMs, 0)
  assert.equal(api.state.waterMs, 0)
  assert.equal(api.state.drinks, 0)
  assert.equal(el('card').hidden, true)
  assert.equal(el('panel').hidden, true)
  assert.equal(el('miniBar').hidden, true)
  const refreshed = fixture(JSON.parse(window.localStorage.getItem(KEY)))
  try {
    assert.equal(refreshed.host.hasAttribute('data-mini'), false)
    assert.equal(refreshed.api.mode, 'boot')
    assert.equal(refreshed.api.state.pcOn, false)
    assert.equal(refreshed.api.state.workedMs, 0)
    assert.equal(refreshed.api.state.settings.mini, false)
  } finally { refreshed.close() }
})

scenario('卡片和面板在四角、缩放、双语及大宿主字号下均夹在视口内', ({ api, host, el, window, change }) => {
  const vp = { w: 640, h: 480 }
  Object.defineProperty(window, 'innerWidth', { get: () => vp.w, configurable: true })
  Object.defineProperty(window, 'innerHeight', { get: () => vp.h, configurable: true })
  const rect = (left, top, width, height) => ({
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
  })
  Object.defineProperty(host, 'offsetWidth', { get: () => 180 * api.state.settings.scale, configurable: true })
  Object.defineProperty(host, 'offsetHeight', { get: () => 160 * api.state.settings.scale, configurable: true })
  host.getBoundingClientRect = () => rect(parseFloat(host.style.left) || 0, parseFloat(host.style.top) || 0, host.offsetWidth, host.offsetHeight)
  let anchor = rect(0, 0, 80, 100)
  let cardHeight = 140
  let panelHeight = 280
  el('pet').getBoundingClientRect = () => anchor
  el('menuBtn').getBoundingClientRect = () => anchor
  Object.defineProperty(el('card'), 'offsetWidth', { get: () => parseFloat(el('card').style.width) || 340, configurable: true })
  Object.defineProperty(el('card'), 'offsetHeight', { get: () => Math.min(cardHeight, vp.h - 20), configurable: true })
  Object.defineProperty(el('panel'), 'offsetWidth', { get: () => parseFloat(el('panel').style.width) || 340, configurable: true })
  Object.defineProperty(el('panel'), 'offsetHeight', { get: () => Math.min(panelHeight, vp.h - 20), configurable: true })
  const corners = [
    ['左上', 0, 0], ['右上', vp.w - 80, 0],
    ['左下', 0, vp.h - 100], ['右下', vp.w - 80, vp.h - 100],
  ]
  const inViewport = (node, label) => {
    const left = parseFloat(node.style.left)
    const top = parseFloat(node.style.top)
    assert.ok(left >= 10 && left + node.offsetWidth <= vp.w - 10, label + ' 横向越界')
    assert.ok(top >= 10 && top + node.offsetHeight <= vp.h - 10, label + ' 纵向越界')
    if (anchor.top >= node.offsetHeight + 20) assert.ok(top + node.offsetHeight <= anchor.top - 10, label + ' 未优先向上')
    else if (anchor.bottom + 10 + node.offsetHeight <= vp.h - 10) assert.ok(top >= anchor.bottom + 10, label + ' 未向下避让')
  }
  api.togglePc()
  host.setAttribute('data-flip', '')
  for (const lang of ['zh', 'en']) {
    change('fLang', lang)
    for (const fontSize of [14, 28]) {
      host.style.setProperty('--hsize', fontSize + 'px')
      cardHeight = 120 + (lang === 'en' ? 30 : 0) + (fontSize > 20 ? 160 : 0)
      panelHeight = 240 + (lang === 'en' ? 40 : 0) + (fontSize > 20 ? 220 : 0)
      for (const scale of [50, 100, 300]) {
        change('fScale', scale)
        for (const [name, left, top] of corners) {
          anchor = rect(left, top, 80, 100)
          api.state.pos = { h: left < vp.w / 2 ? 'left' : 'right', hOff: 0, v: 'bottom', vOff: 0, left: 0, flip: left < vp.w / 2 }
          window.dispatchEvent(new window.Event('resize'))
          api.preview()
          inViewport(el('card'), lang + ' ' + fontSize + 'px ' + scale + '% ' + name + '卡片')
          assert.equal(el('card').style.transform, '')
          el('ack').click()
          el('menuBtn').click()
          inViewport(el('panel'), lang + ' ' + fontSize + 'px ' + scale + '% ' + name + '面板')
          assert.equal(el('panel').style.transform, '')
          el('panelClose').click()
        }
      }
    }
  }
  vp.w = 320
  vp.h = 240
  corners.splice(0, corners.length, ['缩小视口左上', 0, 0])
  anchor = rect(0, 0, 80, 100)
  window.dispatchEvent(new window.Event('resize'))
  api.preview()
  inViewport(el('card'), '缩小视口卡片')
  el('ack').click()
  el('menuBtn').click()
  inViewport(el('panel'), '缩小视口面板')
})

test('无 Web Locks 时本地租约也只允许一个窗口计时并同步动作', async () => {
  const m = multiFixture(false)
  const [a, b] = m.pages
  try {
    await m.settle()
    assert.equal(a.api.debug().timerLeader, true)
    assert.equal(b.api.debug().timerLeader, false)
    a.api.togglePc()
    m.advance(5)
    m.advance(30 * MINUTE)
    assert.equal(a.api.state.workedMs, 30 * MINUTE)
    assert.equal(b.api.state.workedMs, 30 * MINUTE)
    b.api.drink()
    m.advance(10)
    assert.equal(a.api.state.drinks, 1)
    assert.equal(b.api.state.drinks, 1)
    assert.equal(a.api.state.waterMs, b.api.state.waterMs)
  } finally { m.close() }
})

test('双窗口异步同步且重叠 tick 不重复计时，设置/杯子/暂停一致，迷你形态独立', async () => {
  const m = multiFixture()
  const [a, b] = m.pages
  try {
    await m.settle()
    assert.equal(a.api.debug().timerLeader, true)
    assert.equal(b.api.debug().timerLeader, false)
    a.api.togglePc()
    m.advance(5)
    assert.equal(b.api.state.pcOn, true)
    m.advance(30 * MINUTE)
    m.advance(5)
    assert.equal(a.api.state.workedMs, 30 * MINUTE)
    assert.equal(b.api.state.workedMs, 30 * MINUTE)
    assert.equal(a.api.state.waterMs, b.api.state.waterMs)

    b.change('fInterval', 45)
    b.change('fLang', 'en')
    b.api.drink()
    b.api.pauseToday()
    m.advance(10)
    assert.equal(a.api.state.settings.interval, 45)
    assert.equal(b.api.state.settings.interval, 45)
    assert.equal(a.host.lang, 'en')
    assert.equal(b.host.lang, 'en')
    const waterAfterDrink = a.api.state.waterMs
    assert.equal(b.api.state.waterMs, waterAfterDrink)
    const input = (id, value) => {
      b.el(id).value = String(value)
      b.el(id).dispatchEvent(new b.window.Event('input'))
    }
    input('fScale', 175)
    input('fFont', 40)
    input('fVolume', 25)
    m.advance(10)
    assert.equal(a.api.state.settings.scale, 1.75)
    assert.equal(b.api.state.settings.uiFont, 40)
    assert.equal(a.api.state.settings.volume, 25)
    b.el('pet').dispatchEvent(new b.window.WheelEvent('wheel', { deltaY: -100, cancelable: true }))
    m.advance(10)
    assert.equal(a.api.state.settings.scale, 1.8)
    assert.equal(b.api.state.settings.scale, 1.8)
    assert.equal(a.api.state.drinks, 1)
    assert.equal(b.api.state.drinks, 1)
    assert.ok(a.api.state.waterMs >= waterAfterDrink)
    assert.equal(a.api.state.waterMs, b.api.state.waterMs)
    assert.equal(a.api.state.pausedUntil, b.api.state.pausedUntil)

    b.api.setMini(true)
    assert.equal(b.host.hasAttribute('data-mini'), true)
    assert.equal(a.host.hasAttribute('data-mini'), false)
    assert.equal(b.el('miniCups').children[0].getAttribute('aria-label'), 'Cup 1')
    a.api.resume()
    m.advance(10)
    assert.equal(a.api.state.pausedUntil, null)
    assert.equal(b.api.state.pausedUntil, null)
    assert.equal(b.host.hasAttribute('data-mini'), true)
    assert.equal(a.host.hasAttribute('data-mini'), false)
  } finally { m.close() }
})

test('双窗口隐藏/关闭交接不丢时间，无归属瞬间的动作先于后续结算', async () => {
  const m = multiFixture()
  const [a, b] = m.pages
  try {
    await m.settle()
    a.api.togglePc()
    m.advance(10 * 1000)
    a.hide()
    const workedBefore = a.api.state.workedMs
    b.api.drink()
    await m.settle()
    m.advance(2000)
    m.advance(2000)
    m.advance(1000)
    await m.settle()
    assert.equal(b.api.debug().timerLeader, true)
    assert.equal(b.api.state.waterMs, 5000)
    assert.equal(b.api.state.workedMs, workedBefore + 5000)

    a.show()
    await m.settle()
    m.advance(5000)
    assert.equal(a.api.debug().timerLeader, false)
    assert.equal(b.api.debug().timerLeader, true)
    b.close()
    await m.settle()
    m.advance(2000)
    await m.settle()
    a.window.dispatchEvent(new a.window.Event('focus'))
    assert.equal(a.api.debug().timerLeader, true)
    assert.equal(a.api.state.workedMs, workedBefore + 12000)
    assert.equal(a.api.state.waterMs, 12000)
    m.advance(5)
    assert.equal(a.api.state.workedMs, workedBefore + 12000)
    assert.equal(a.api.state.waterMs, 12000)
  } finally { m.close() }
})

test('规范 Web Locks 空锁回调不会成为 owner，重复抢锁仍只计时一次', async () => {
  const m = multiFixture()
  const [a, b] = m.pages
  try {
    await m.settle()
    assert.equal(a.api.debug().timerLeader, true)
    assert.equal(b.api.debug().timerLeader, false)
    assert.ok(m.lockStats.nullCallbacks > 0)
    a.api.togglePc()
    m.advance(30 * MINUTE)
    m.advance(6000)
    await m.settle()
    assert.equal(a.api.state.workedMs, 30 * MINUTE)
    assert.equal(b.api.state.workedMs, 30 * MINUTE)
    assert.equal(a.api.state.waterMs, b.api.state.waterMs)
    assert.equal(m.pages.filter((page) => page.api.debug().timerLeader).length, 1)
    assert.ok(a.writes.length > 0)
    assert.equal(b.writes.length, 0)
  } finally { m.close() }
})

test('Node 原生 Web Locks 下独立窗口单 owner，隐藏页关闭后安全交接', async () => {
  assert.equal(typeof navigator.locks?.request, 'function')
  const m = multiFixture(true, { realLocks: true })
  const [a, b] = m.pages
  try {
    await m.settle()
    assert.equal(m.pages.filter((page) => page.api.debug().timerLeader).length, 1)
    const first = m.pages.find((page) => page.api.debug().timerLeader)
    const second = m.pages.find((page) => page !== first)
    first.api.togglePc()
    m.advance(30 * MINUTE)
    m.advance(1)
    await m.settle()
    assert.equal(first.api.state.workedMs, 30 * MINUTE)
    assert.equal(second.api.state.workedMs, 30 * MINUTE)
    second.hide()
    first.close()
    await m.settle()
    m.advance(2500)
    await m.settle()
    assert.equal(second.api.debug().timerLeader, true)
    m.advance(15 * 1000)
    await m.settle()
    assert.ok(second.api.state.workedMs >= 30 * MINUTE)
    assert.ok(second.api.state.workedMs <= 30 * MINUTE + 15 * 1000)
    assert.ok(second.writes.length > 0)
  } finally { m.close() }
})

async function nativeTimerLocks(m) {
  const query = await navigator.locks.query()
  const name = 'dsh-stand-reminder:v1:timer:' + m.fixtureId
  return query.held.filter((lock) => lock.name === name)
}

for (const lockMode of ['spec', 'native', 'lease']) {
  for (const actor of ['owner', 'follower']) {
    for (const exit of ['hide', 'close']) {
      test(`${lockMode} 锁未水合 ${exit}：${actor} 清零后释放并交接，不恢复旧基线`, async () => {
        if (lockMode === 'native') assert.equal(typeof navigator.locks?.request, 'function')
        const m = multiFixture(lockMode !== 'lease', {
          realLocks: lockMode === 'native',
          pendingGets: true,
          seed: localDaySeed(),
        })
        const [a, b] = m.pages
        try {
          await m.settle()
          const owner = m.pages.find((page) => page.api.debug().timerLeader)
          const follower = m.pages.find((page) => page !== owner)
          assert.ok(owner)
          assert.ok(follower)
          let lockName = null
          if (lockMode === 'native') {
            const locks = await nativeTimerLocks(m)
            assert.equal(locks.length, 1)
            lockName = locks[0].name
          }
          const remote = remoteDay()
          remote.day.workedMs = 3600000
          remote.day.waterMs = 1200000
          remote.day.drinks = 3
          const resetBy = actor === 'owner' ? owner : follower
          resetBy.api.togglePc()
          resetBy.api.togglePc()
          m.advance(10)
          await m.settle()
          assert.deepEqual(progress(resetBy), { workedMs: 0, waterMs: 0, drinks: 0 })
          assert.equal(m.pages.reduce((sum, page) => sum + page.writes.length, 0), 0)

          if (exit === 'hide') owner.hide()
          else owner.close()
          await m.settle()
          m.advance(2501)
          await m.settle()
          for (let i = 0; i < 8; i++) {
            m.advance(2000)
            await m.settle()
          }

          assert.equal(owner.api.debug().timerLeader, false)
          assert.equal(follower.api.debug().timerLeader, true)
          if (lockName) assert.deepEqual((await nativeTimerLocks(m)).map((lock) => lock.name), [lockName])
          const handedOff = progress(follower)
          assert.ok(handedOff.workedMs > 0 && handedOff.workedMs < 120000)
          assert.equal(handedOff.waterMs, handedOff.workedMs)
          assert.equal(handedOff.drinks, 0)
          assert.equal(m.pages.reduce((sum, page) => sum + page.writes.length, 0), 0)

          follower.resolveGet(remote)
          await m.settle()
          m.advance(501)
          await m.settle()
          const afterRead = progress(follower)
          assert.deepEqual(afterRead, handedOff)
          assert.equal(follower.writes.length, 1)
          assert.deepEqual(
            {
              workedMs: follower.writes[0].day.workedMs,
              waterMs: follower.writes[0].day.waterMs,
              drinks: follower.writes[0].day.drinks,
            },
            afterRead,
          )

          owner.resolveGet(remote)
          await m.settle()
          m.advance(501)
          await m.settle()
          assert.equal(owner.api.debug().timerLeader, false)
          assert.equal(owner.writes.length, 0)
          assert.deepEqual(progress(follower), afterRead)
          if (lockName) assert.deepEqual((await nativeTimerLocks(m)).map((lock) => lock.name), [lockName])
        } finally {
          m.close()
          await m.settle()
        }
      })
    }
  }
}

test('Node 原生锁未水合冻结页不重抢，pageshow 后恢复唯一 owner', async () => {
  assert.equal(typeof navigator.locks?.request, 'function')
  const m = multiFixture(true, { realLocks: true, pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  try {
    await m.settle()
    const first = m.pages.find((page) => page.api.debug().timerLeader)
    const second = m.pages.find((page) => page !== first)
    assert.ok(first)
    assert.ok(second)
    const lockName = (await nativeTimerLocks(m))[0].name
    first.api.togglePc()
    first.api.togglePc()
    m.advance(10)
    await m.settle()
    assert.deepEqual(progress(first), { workedMs: 0, waterMs: 0, drinks: 0 })

    first.pagehide()
    await m.settle()
    m.advance(2501)
    await m.settle()
    assert.equal(first.api.debug().timerLeader, false)
    assert.equal(second.api.debug().timerLeader, true)

    second.close()
    await m.settle()
    for (let i = 0; i < 8; i++) {
      m.advance(2000)
      await m.settle()
    }
    assert.equal(first.api.debug().timerLeader, false)
    assert.equal((await nativeTimerLocks(m)).length, 0)

    first.pageshow()
    await m.settle()
    m.advance(2501)
    await m.settle()
    assert.equal(first.api.debug().timerLeader, true)
    assert.deepEqual((await nativeTimerLocks(m)).map((lock) => lock.name), [lockName])
    const beforeResume = progress(first)
    m.advance(15000)
    await m.settle()
    assert.ok(progress(first).workedMs > beforeResume.workedMs)
    assert.equal(m.pages.reduce((sum, page) => sum + page.writes.length, 0), 0)
  } finally {
    m.close()
    await m.settle()
  }
})

test('唯一页面隐藏后正常 15 秒检查持续 40 分钟仍计时并提醒', async () => {
  const m = multiFixture()
  const [a, b] = m.pages
  try {
    await m.settle()
    b.close()
    a.api.togglePc()
    m.advance(MINUTE)
    const before = a.api.state.workedMs
    a.hide()
    let reminded = false
    for (let i = 0; i < 160; i++) {
      m.advance(TICK_MS)
      await m.settle()
      assert.equal(a.api.debug().timerLeader, true)
      if (a.api.mode === 'stand' || !a.el('card').hidden) reminded = true
    }
    assert.equal(reminded, true)
    assert.equal(a.api.state.workedMs - before, 40 * MINUTE)
    assert.equal(a.api.state.waterMs - before, 40 * MINUTE)
  } finally { m.close() }
})

test('所有页面隐藏时仍恰好一个 owner，可见接替后不会无条件释放', async () => {
  const m = multiFixture()
  const [a, b] = m.pages
  try {
    await m.settle()
    a.api.togglePc()
    m.advance(MINUTE)
    a.hide()
    await m.settle()
    m.advance(1)
    m.advance(2500)
    await m.settle()
    assert.equal(b.api.debug().timerLeader, true)
    b.hide()
    const before = b.api.state.workedMs
    m.advance(15 * MINUTE)
    m.advance(5)
    await m.settle()
    assert.equal(m.pages.filter((page) => page.api.debug().timerLeader).length, 1)
    assert.equal(b.api.debug().timerLeader, true)
    assert.ok(a.api.state.workedMs >= before + 14 * MINUTE)
    assert.ok(a.api.state.workedMs <= before + 15 * MINUTE)
    assert.equal(a.api.state.workedMs, b.api.state.workedMs)
  } finally { m.close() }
})

test('隐藏页关闭、重开与恰好两分钟唤醒不追计休眠', async () => {
  const m = multiFixture()
  const [a, b] = m.pages
  let c
  try {
    await m.settle()
    a.api.togglePc()
    m.advance(MINUTE)
    a.hide()
    await m.settle()
    m.advance(1)
    m.advance(10)
    b.hide()
    const before = b.api.state.workedMs
    m.jump(2 * MINUTE)
    b.window.dispatchEvent(new b.window.Event('focus'))
    assert.equal(b.api.state.workedMs, before)
    b.close()
    await m.settle()
    m.advance(5000)
    await m.settle()
    assert.equal(a.api.debug().timerLeader, true)
    c = m.addPage()
    await m.settle()
    for (let i = 0; i < 3; i++) {
      m.advance(2000)
      await m.settle()
    }
    assert.equal(c.api.debug().timerLeader, true)
    assert.equal(a.api.debug().timerLeader, false)
    const handedOff = c.api.state.workedMs
    m.advance(16 * 1000)
    m.advance(1)
    await m.settle()
    assert.ok(c.api.state.workedMs > handedOff)
    assert.ok(c.api.state.workedMs <= handedOff + 15 * 1000)
    assert.equal(a.api.state.workedMs, c.api.state.workedMs)
  } finally { m.close(); c?.close() }
})

for (const first of ['a', 'b']) {
  test(`成功 GET 错峰水合只应用一次基线（${first.toUpperCase()} 先完成）`, async () => {
    const m = multiFixture(true, { pendingGets: true })
    const [a, b] = m.pages
    try {
      await m.settle()
      const owner = a.api.debug().timerLeader ? a : b
      const follower = owner === a ? b : a
      const firstPage = first === 'a' ? a : b
      const secondPage = first === 'a' ? b : a
      firstPage.resolveGet(remoteDay())
      await m.settle()
      m.advance(1)
      await m.settle()
      secondPage.resolveGet(remoteDay())
      await m.settle()
      m.advance(1)
      await m.settle()
      for (const page of [a, b]) {
        assert.equal(page.api.state.workedMs, 60 * MINUTE)
        assert.equal(page.api.state.waterMs, 20 * MINUTE)
        assert.equal(page.api.state.drinks, 3)
      }
      m.advance(500)
      await m.settle()
      for (const page of [a, b]) {
        assert.equal(page.api.state.workedMs, 60 * MINUTE)
        assert.equal(page.api.state.waterMs, 20 * MINUTE)
        assert.equal(page.api.state.drinks, 3)
      }
      assert.equal(follower.writes.length, 0)
      assert.ok(owner.writes.length > 0)
      assert.equal(owner.writes.at(-1).day.workedMs, 60 * MINUTE)
      assert.equal(owner.writes.at(-1).day.waterMs, 20 * MINUTE)
    } finally { m.close() }
  })
}

test('慢 GET 期间 15 秒自然增量只叠加到远端基线一次', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  try {
    await m.settle()
    assert.equal(a.api.debug().timerLeader, true)
    m.advance(15 * 1000)
    a.resolveGet(remoteDay())
    await m.settle()
    m.advance(1)
    b.resolveGet(remoteDay())
    await m.settle()
    assert.equal(a.api.state.workedMs, 60 * MINUTE + 15 * 1000)
    assert.equal(b.api.state.workedMs, 60 * MINUTE + 15 * 1000)
    assert.equal(a.api.state.waterMs, 20 * MINUTE + 15 * 1000)
    assert.equal(b.api.state.waterMs, 20 * MINUTE + 15 * 1000)
    assert.equal(b.writes.length, 0)
  } finally { m.close() }
})

test('慢 GET 期间 follower 喝水与改设置优先于旧远端基线', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  try {
    await m.settle()
    b.change('fInterval', 45)
    b.api.drink()
    m.advance(10)
    await m.settle()
    a.resolveGet(remoteDay())
    await m.settle()
    b.resolveGet(remoteDay())
    await m.settle()
    assert.equal(a.api.state.settings.interval, 45)
    assert.equal(b.api.state.settings.interval, 45)
    assert.equal(a.api.state.drinks, 1)
    assert.equal(b.api.state.drinks, 1)
    assert.equal(a.api.state.waterMs, 0)
    assert.equal(b.api.state.waterMs, 0)
    assert.equal(a.api.state.workedMs, 60 * MINUTE)
    assert.equal(b.writes.length, 0)
  } finally { m.close() }
})

test('慢 GET 期间 follower 清零优先于旧远端基线', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  try {
    await m.settle()
    b.api.togglePc()
    b.api.togglePc()
    m.advance(10)
    await m.settle()
    a.resolveGet(remoteDay())
    await m.settle()
    b.resolveGet(remoteDay())
    await m.settle()
    for (const page of [a, b]) {
      assert.equal(page.api.state.workedMs, 0)
      assert.equal(page.api.state.waterMs, 0)
      assert.equal(page.api.state.drinks, 0)
    }
    assert.equal(b.writes.length, 0)
  } finally { m.close() }
})

for (const source of ['owner', 'follower']) {
  for (const kind of ['hide', 'close']) {
    test(`慢 GET 期间 ${source} 清零经${kind === 'hide' ? '隐藏' : '关闭'}交接不被旧基线复活`, async () => {
      const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
      const [a, b] = m.pages
      try {
        await m.settle()
        assert.equal(a.api.debug().timerLeader, true)
        const actor = source === 'owner' ? a : b
        actor.api.togglePc()
        actor.api.togglePc()
        m.advance(10)
        await m.settle()
        assert.deepEqual(progress(a), { workedMs: 0, waterMs: 0, drinks: 0 })
        assert.deepEqual(progress(b), { workedMs: 0, waterMs: 0, drinks: 0 })
        const pending = JSON.parse(b.localStorage.getItem(KEY)).pendingHydrate
        assert.equal(pending.day.workedMs, true)
        assert.equal(pending.day.waterMs, true)
        assert.equal(pending.day.drinks, true)
        await handoffOwner(m, a, b, kind)
        const before = progress(b)
        b.resolveGet(remoteDay())
        await m.settle()
        m.advance(501)
        await m.settle()
        assert.deepEqual(progress(b), before)
        assert.equal(b.writes.length, 1)
        assert.deepEqual(b.writes[0].day, {
          dayKey: '2026-11-16',
          workedMs: before.workedMs,
          waterMs: before.waterMs,
          drinks: 0,
          fullSince: null,
        })
      } finally { m.close() }
    })
  }
}

for (const source of ['owner', 'follower']) {
  for (const kind of ['hide', 'close']) {
    test(`慢 GET 期间 ${source} 喝水经${kind === 'hide' ? '隐藏' : '关闭'}交接保留显式杯数`, async () => {
      const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
      const [a, b] = m.pages
      try {
        await m.settle()
        const actor = source === 'owner' ? a : b
        actor.api.drink()
        m.advance(10)
        await m.settle()
        await handoffOwner(m, a, b, kind)
        const before = progress(b)
        b.resolveGet(remoteDay())
        await m.settle()
        m.advance(501)
        await m.settle()
        assert.equal(b.api.state.workedMs, 60 * MINUTE + before.workedMs - 10 * MINUTE)
        assert.equal(b.api.state.waterMs, before.waterMs)
        assert.equal(b.api.state.drinks, 1)
        assert.equal(b.writes.length, 1)
        assert.equal(b.writes[0].day.waterMs, before.waterMs)
        assert.equal(b.writes[0].day.drinks, 1)
      } finally { m.close() }
    })
  }
}

for (const source of ['owner', 'follower']) {
  for (const kind of ['hide', 'close']) {
    test(`慢 GET 期间 ${source} 设置与拖拽经${kind === 'hide' ? '隐藏' : '关闭'}交接优先于远端`, async () => {
      const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
      const [a, b] = m.pages
      try {
        await m.settle()
        const actor = source === 'owner' ? a : b
        actor.change('fInterval', 45)
        actor.change('fWaterGoal', 12)
        dragPet(actor)
        m.advance(10)
        await m.settle()
        await handoffOwner(m, a, b, kind)
        const beforePos = b.api.debug().pos
        b.resolveGet(remoteDay())
        await m.settle()
        m.advance(501)
        await m.settle()
        assert.equal(b.api.state.settings.interval, 45)
        assert.equal(b.api.state.settings.waterGoal, 12)
        assert.equal(JSON.stringify(b.api.debug().pos), JSON.stringify(beforePos))
        assert.equal(b.writes.length, 1)
        assert.equal(b.writes[0].settings.interval, 45)
        assert.equal(b.writes[0].settings.waterGoal, 12)
        assert.equal(JSON.stringify(b.writes[0].pos), JSON.stringify(beforePos))
      } finally { m.close() }
    })
  }
}

for (const delta of [15, 45]) {
  for (const kind of ['hide', 'close']) {
    test(`慢 GET 自然 ${delta} 秒增量经${kind === 'hide' ? '隐藏' : '关闭'}交接只叠加一次`, async () => {
      const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
      const a = m.pages[0]
      m.pages[1].close()
      let b
      try {
        await m.settle()
        m.advance(delta * 1000)
        b = m.addPage()
        await m.settle()
        await handoffOwner(m, a, b, kind)
        const before = progress(b)
        b.resolveGet(remoteDay())
        await m.settle()
        m.advance(501)
        await m.settle()
        assert.equal(b.api.state.workedMs, 60 * MINUTE + before.workedMs - 10 * MINUTE)
        assert.equal(b.api.state.waterMs, 20 * MINUTE + before.waterMs - 5 * MINUTE)
        assert.equal(b.api.state.drinks, 3)
        assert.equal(b.writes.length, 1)
        assert.equal(b.writes[0].day.workedMs, b.api.state.workedMs)
        assert.equal(b.writes[0].day.waterMs, b.api.state.waterMs)
      } finally { m.close(); b?.close() }
    })
  }
}

test('清零交接水合成功后移除意图元数据，下次加载可接受新远端基线', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  let next
  try {
    await m.settle()
    b.api.togglePc()
    b.api.togglePc()
    m.advance(10)
    await m.settle()
    await handoffOwner(m, a, b, 'hide')
    b.resolveGet(remoteDay())
    await m.settle()
    m.advance(501)
    await m.settle()
    const snapshot = JSON.parse(b.localStorage.getItem(KEY))
    assert.equal(snapshot.pendingHydrate, undefined)
    const freshRemote = remoteDay()
    freshRemote.day.workedMs = 90 * MINUTE
    freshRemote.day.waterMs = 30 * MINUTE
    freshRemote.day.drinks = 5
    next = multiFixture(true, { pendingGets: true, seed: snapshot })
    const [c, d] = next.pages
    await next.settle()
    c.resolveGet(freshRemote)
    await next.settle()
    next.advance(1)
    await next.settle()
    for (const page of [c, d]) {
      assert.equal(page.api.state.workedMs, 90 * MINUTE)
      assert.equal(page.api.state.waterMs, 30 * MINUTE)
      assert.equal(page.api.state.drinks, 5)
    }
  } finally { m.close(); next?.close() }
})

test('未水合快照重启后仍保留清零意图，不被旧宿主基线复活', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  let next
  try {
    await m.settle()
    b.api.togglePc()
    b.api.togglePc()
    m.advance(10)
    await m.settle()
    const snapshot = JSON.parse(b.localStorage.getItem(KEY))
    assert.equal(snapshot.pendingHydrate.day.workedMs, true)
    m.close()
    next = multiFixture(true, { pendingGets: true, seed: snapshot })
    const [c, d] = next.pages
    await next.settle()
    c.resolveGet(remoteDay())
    await next.settle()
    next.advance(1)
    await next.settle()
    for (const page of [c, d]) {
      assert.equal(page.api.state.workedMs, 0)
      assert.equal(page.api.state.waterMs, 0)
      assert.equal(page.api.state.drinks, 0)
    }
  } finally { m.close(); next?.close() }
})

test('旧日未消费意图不跨日覆盖新日远端基线', async () => {
  const seed = localDaySeed()
  seed.dayKey = '2026-11-15'
  seed.pendingHydrate = {
    dayKey: '2026-11-15',
    base: {
      at: seed.timingAt,
      day: { dayKey: seed.dayKey, workedMs: seed.workedMs, waterMs: seed.waterMs },
    },
    settings: { interval: true },
    pos: true,
    day: { workedMs: true, waterMs: true, drinks: true },
    dayReset: true,
  }
  const m = multiFixture(true, { pendingGets: true, seed })
  const [a, b] = m.pages
  try {
    await m.settle()
    a.resolveGet(remoteDay())
    await m.settle()
    m.advance(1)
    await m.settle()
    for (const page of [a, b]) {
      assert.equal(page.api.state.dayKey, '2026-11-16')
      assert.equal(page.api.state.workedMs, 60 * MINUTE)
      assert.equal(page.api.state.waterMs, 20 * MINUTE)
      assert.equal(page.api.state.drinks, 3)
    }
  } finally { m.close() }
})

test('清零交接后读取持续失败仍禁止 PUT，valid 200 恢复后只写清零状态', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  try {
    await m.settle()
    b.api.togglePc()
    b.api.togglePc()
    m.advance(10)
    await m.settle()
    await handoffOwner(m, a, b, 'hide')
    for (const delay of [500, 1000, 1500]) {
      b.resolveGet(remoteDay(), 500)
      await m.settle()
      assert.equal(b.gets.length, 0)
      m.advance(delay)
      await m.settle()
      assert.equal(b.gets.length, 1)
    }
    b.resolveGet(remoteDay(), 500)
    await m.settle()
    assert.equal(b.api.debug().hydrateFailed, true)
    assert.equal(b.writes.length, 0)
    m.advance(30000)
    await m.settle()
    const before = progress(b)
    b.resolveGet(remoteDay())
    await m.settle()
    m.advance(501)
    await m.settle()
    assert.deepEqual(progress(b), before)
    assert.equal(b.api.state.drinks, 0)
    assert.equal(b.writes.length, 1)
    assert.equal(b.writes[0].day.workedMs, before.workedMs)
    assert.equal(b.writes[0].day.waterMs, before.waterMs)
    assert.equal(b.writes[0].day.drinks, 0)
  } finally { m.close() }
})

test('读档中隐藏交接由新 owner 应用基线且只写一次', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  try {
    await m.settle()
    a.hide()
    await m.settle()
    m.advance(1)
    m.advance(2500)
    await m.settle()
    assert.equal(b.api.debug().timerLeader, true)
    b.resolveGet(remoteDay())
    await m.settle()
    m.advance(500)
    assert.ok(a.api.state.workedMs >= 60 * MINUTE)
    assert.ok(a.api.state.workedMs < 60 * MINUTE + 15 * 1000)
    assert.equal(a.api.state.workedMs, b.api.state.workedMs)
    assert.ok(a.api.state.waterMs >= 20 * MINUTE)
    assert.ok(a.api.state.waterMs < 20 * MINUTE + 15 * 1000)
    assert.equal(a.api.state.waterMs, b.api.state.waterMs)
    assert.equal(a.writes.length, 0)
    assert.ok(b.writes.length > 0)
  } finally { m.close() }
})

test('读档中关闭 owner 后隐藏 follower 接任，不重复套共享基线', async () => {
  const m = multiFixture(true, { pendingGets: true, seed: localDaySeed() })
  const [a, b] = m.pages
  try {
    await m.settle()
    b.hide()
    a.close()
    m.advance(2500)
    await m.settle()
    assert.equal(b.api.debug().timerLeader, true)
    b.resolveGet(remoteDay())
    await m.settle()
    m.advance(500)
    assert.ok(b.api.state.workedMs >= 60 * MINUTE)
    assert.ok(b.api.state.workedMs < 60 * MINUTE + 15 * 1000)
    assert.ok(b.api.state.waterMs >= 20 * MINUTE)
    assert.ok(b.api.state.waterMs < 20 * MINUTE + 15 * 1000)
    assert.equal(a.writes.length, 0)
    assert.ok(b.writes.length > 0)
  } finally { m.close() }
})

scenario('已有杯子切换语言时更新无障碍标签', ({ api, el, change }) => {
  api.setMini(true)
  change('fLang', 'en')
  assert.equal(el('miniCups').children[0].getAttribute('aria-label'), 'Cup 1')
  change('fLang', 'zh')
  assert.equal(el('miniCups').children[0].getAttribute('aria-label'), '第 1 杯水')
})

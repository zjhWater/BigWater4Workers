const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')

const script = fs.readFileSync(path.join(__dirname, '..', 'assets', 'client.js'), 'utf8')
const KEY = 'dsh-stand-reminder:v1'

// 固定「今天 10:00」：不冻住时钟的话，读档那几毫秒会被累进 workedMs，
// 严格相等断言就会随运行时刻（是否在工作时段）时过时不过
const NOW = (() => { const d = new Date(); d.setHours(10, 0, 0, 0); return d.getTime() })()

function todayKey() {
  const d = new Date(NOW)
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
}

function remoteState() {
  return {
    // mini / workStart 是旧版本存档里的键：形态不跨重启恢复，工作时段已废除
    settings: { scale: 1.4, sizeVer: 2, waterGoal: 8, mini: true, lang: 'en', workStart: '08:00', lunch: true },
    pos: { h: null, hOff: 0, v: 'top', vOff: 210, left: 137, flip: false },
    miniPos: { left: 640, top: 700 },
    day: { dayKey: todayKey(), drinks: 3, waterMs: 1200000, workedMs: 3600000, fullSince: null },
  }
}

function fixture(response = remoteState(), seed = null) {
  const dom = new JSDOM('<!doctype html><body></body>', {
    url: 'http://127.0.0.1:3013/', pretendToBeVisual: true, runScripts: 'outside-only',
  })
  const { window } = dom
  let now = NOW
  const DateClass = window.Date
  window.Date = class extends DateClass {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  const timers = []
  let timerId = 0
  window.setTimeout = (fn, delay) => {
    const id = ++timerId
    timers.push({ id, fn, delay })
    return id
  }
  window.clearTimeout = (id) => {
    const index = timers.findIndex((timer) => timer.id === id)
    if (index >= 0) timers.splice(index, 1)
  }
  const errors = []
  const writes = []
  const pendingGets = []
  let gets = 0
  window.addEventListener('error', (e) => errors.push(e.message))
  window.fetch = (url, options = {}) => {
    if (options.method === 'PUT') {
      writes.push(JSON.parse(options.body))
      return Promise.resolve({ status: 200 })
    }
    gets++
    return new Promise((resolve, reject) => { pendingGets.push({ resolve, reject }) })
  }
  if (seed) window.localStorage.setItem(KEY, JSON.stringify(seed))
  window.eval(script)
  const api = window.__dshStandReminder
  const host = window.document.getElementById('dsh-stand-reminder')
  return {
    window, api, host, writes, errors,
    el: (id) => host.shadowRoot.getElementById(id),
    gets: () => gets,
    advance(ms) { now += ms },
    resolve(data = response) {
      const pending = pendingGets.shift()
      if (!pending) throw new Error('没有待处理的 GET')
      pending.resolve({ status: data === null ? 204 : 200, json: () => Promise.resolve(data) })
    },
    reject(message = 'network failed') {
      const pending = pendingGets.shift()
      if (!pending) throw new Error('没有待处理的 GET')
      pending.reject(new Error(message))
    },
    respond(status, data) {
      const pending = pendingGets.shift()
      if (!pending) throw new Error('没有待处理的 GET')
      pending.resolve({ status, json: () => Promise.resolve(data) })
    },
    rejectJson() {
      const pending = pendingGets.shift()
      if (!pending) throw new Error('没有待处理的 GET')
      pending.resolve({ status: 200, json: () => Promise.reject(new Error('invalid json')) })
    },
    flushTimers() {
      let guard = 0
      while (timers.length) {
        if (++guard > 30) throw new Error('定时器循环')
        const timer = timers.shift()
        if (timer.delay === 30000) now += timer.delay
        timer.fn()
      }
    },
    async ready() {
      const deadline = Date.now() + 2000
      while (!api.debug().hydrated) {
        if (Date.now() > deadline) throw new Error('读档超时')
        await new Promise(setImmediate)
      }
      assert.deepEqual(errors, [])
    },
    close: () => window.close(),
  }
}

function scenario(name, run, seed = null) {
  test(name, async () => {
    const f = fixture(remoteState(), seed)
    try { await run(f) } finally { f.close() }
  })
}

const turn = async () => {
  await new Promise(setImmediate)
  await new Promise(setImmediate)
}

scenario('启动恢复位置、当天进度和语言；旧存档的杯排形态不恢复', async ({ api, host, el, window, gets, resolve, ready }) => {
  resolve()
  await ready()
  assert.equal(gets(), 1)
  assert.equal(host.hasAttribute('data-mini'), false)
  assert.equal(api.state.settings.mini, false)
  assert.equal(api.state.settings.workStart, undefined)
  assert.equal(host.lang, 'en')
  assert.equal(api.state.drinks, 3)
  assert.equal(api.state.workedMs, 3600000)
  assert.equal(JSON.parse(window.localStorage.getItem(KEY)).drinks, 3)
  assert.equal(JSON.parse(window.localStorage.getItem(KEY)).settings.mini, undefined)
  api.setMini(true)
  assert.equal(el('miniCups').children.length, 8)
  assert.equal(el('miniBar').style.left, '640px')
  assert.equal(el('miniBar').style.top, '700px')
  api.setMini(false)
  assert.equal(host.style.left, '137px')
  assert.equal(host.style.top, '210px')
})

scenario('上一版本留下的本地 mini 存档也不恢复，重开总是小人', async ({ api, host, resolve, ready }) => {
  resolve()
  await ready()
  assert.equal(host.hasAttribute('data-mini'), false)
  assert.equal(api.state.settings.mini, false)
  assert.equal(api.state.pcOn, true)
  assert.equal(api.mode, 'sit')
}, { settings: { mini: true, waterOn: true }, pcOn: true, away: false, offWork: false, dayKey: todayKey() })

scenario('读档完成前关闭页面不会用默认状态覆盖宿主存档', async ({ window, writes, resolve, ready }) => {
  window.dispatchEvent(new window.Event('pagehide'))
  assert.equal(writes.length, 0)
  window.dispatchEvent(new window.Event('pageshow'))
  resolve()
  await ready()
  window.dispatchEvent(new window.Event('pagehide'))
  assert.equal(writes.length, 1)
  assert.equal(writes[0].day.drinks, 3)
})

scenario('慢读档保留刚修改的设置和喝水次数，同时恢复未修改项', async ({ api, el, window, resolve, ready, writes }) => {
  el('fInterval').value = '45'
  el('fInterval').dispatchEvent(new window.Event('change'))
  api.drink()
  resolve()
  await ready()
  assert.equal(api.state.settings.interval, 45)
  assert.equal(api.state.settings.scale, 1.4)
  assert.equal(api.state.drinks, 1)
  assert.equal(api.state.pos.left, 137)
  window.dispatchEvent(new window.Event('pagehide'))
  assert.equal(writes[0].settings.interval, 45)
  assert.equal(writes[0].day.drinks, 1)
})

scenario('慢读档不能覆盖刚拖动的位置', async ({ api, host, el, window, resolve, ready }) => {
  const pet = el('pet')
  pet.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 7, clientX: 10, clientY: 10 }))
  pet.dispatchEvent(new window.PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 7, clientX: 410, clientY: 210 }))
  pet.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 7, clientX: 410, clientY: 210 }))
  assert.equal(api.state.pos.left, 400)
  const topBefore = host.style.top
  resolve()
  await ready()
  assert.equal(api.state.pos.left, 400)
  assert.equal(host.style.top, topBefore)
})

scenario('旧日期进度不恢复，空宿主存档可保存当前状态', async ({ api, window, writes, resolve, ready }) => {
  const remote = remoteState()
  remote.day.dayKey = '2000-1-1'
  resolve(remote)
  await ready()
  assert.equal(api.state.drinks, 0)
  assert.equal(api.state.workedMs, 0)
  window.dispatchEvent(new window.Event('pagehide'))
  assert.equal(writes[0].day.dayKey, todayKey())
})

scenario('宿主无存档时保留读档期间的本地修改', async ({ api, el, window, writes, resolve, ready }) => {
  el('fWaterGoal').value = '10'
  el('fWaterGoal').dispatchEvent(new window.Event('change'))
  resolve(null)
  await ready()
  assert.equal(api.state.settings.waterGoal, 10)
  window.dispatchEvent(new window.Event('pagehide'))
  assert.equal(writes[0].settings.waterGoal, 10)
})

const localDay = {
  settings: { interval: 30, sound: true, volume: 70, scale: 1, sizeVer: 2, uiFont: 32, waterOn: true, waterGoal: 8, showWork: true, lang: 'auto' },
  pcOn: true, away: false, offWork: false, dayKey: todayKey(), workedMs: 10 * 60000,
  waterMs: 5 * 60000, drinks: 0, fullSince: null, chimeCup: -1, fullRetried: false,
  nextDueAt: NOW + 30 * 60000, pausedUntil: null, rev: 1, timingAt: NOW,
}

scenario('慢读档把远端当天基线加上本地合法在座时长', async ({ api, advance, resolve, ready }) => {
  advance(45000)
  api.setMini(true)
  resolve()
  await ready()
  assert.equal(api.state.workedMs, 3600000 + 45000)
  assert.equal(api.state.waterMs, 1200000 + 45000)
  assert.equal(api.state.drinks, 3)
}, localDay)

scenario('慢读档不复活已显式喝掉的水杯', async ({ api, advance, resolve, ready }) => {
  advance(45000)
  api.drink()
  resolve()
  await ready()
  assert.equal(api.state.workedMs, 3600000 + 45000)
  assert.equal(api.state.waterMs, 0)
  assert.equal(api.state.drinks, 1)
  assert.equal(api.state.fullSince, null)
}, localDay)

scenario('慢读档不复活已显式清零的当天进度', async ({ api, advance, resolve, ready }) => {
  advance(45000)
  api.togglePc()
  api.togglePc()
  resolve()
  await ready()
  assert.equal(api.state.workedMs, 0)
  assert.equal(api.state.waterMs, 0)
  assert.equal(api.state.drinks, 0)
}, localDay)

for (const [label, fail] of [
  ['网络失败', (f) => f.reject('offline')],
  ['HTTP 500', (f) => f.respond(500, { error: 'failed' })],
  ['无效 JSON', (f) => f.rejectJson()],
  ['无效 schema', (f) => f.respond(200, { settings: {}, pos: {}, day: { dayKey: todayKey() } })],
]) {
  scenario(`${label} 四次失败后禁止宿主回写，后台重试可安全恢复`, async (f) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) f.flushTimers()
      fail(f)
      await turn()
    }
    assert.equal(f.gets(), 4)
    assert.equal(f.api.debug().hydrated, false)
    assert.equal(f.api.debug().hydrateFailed, true)
    assert.equal(f.writes.length, 0)
    f.api.togglePc()
    f.flushTimers()
    assert.equal(f.gets(), 5)
    f.window.dispatchEvent(new f.window.Event('pagehide'))
    assert.equal(f.writes.length, 0)
    f.window.dispatchEvent(new f.window.Event('pageshow'))
    f.resolve()
    await f.ready()
    assert.equal(f.api.debug().hydrateFailed, false)
    f.window.dispatchEvent(new f.window.Event('pagehide'))
    assert.equal(f.writes.length, 1)
    assert.equal(f.writes[0].day.drinks, 3)
  })
}

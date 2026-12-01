// 前端：像素小人 + 久坐提醒状态机
// 提醒不碰会话或模型；存档通过本机宿主接口读写。
// 样式挂在 Shadow DOM 里，和页面主题、其他挂件互不影响。
(function () {
  'use strict'

  // 同一个页面只跑一份（热刷新、重复注入都安全）
  if (window.__DSH_STAND_REMINDER__) return
  window.__DSH_STAND_REMINDER__ = true

  var STORAGE_KEY = 'dsh-stand-reminder:v1'
  // 端口每次启动都可能变，localStorage 不跨端口，所以配置和位置同步到宿主侧的 JSON 文件
  var STATE_URL = '/dsh-stand-reminder/state'
  var RETRY_MS = 10 * 60 * 1000       // 无人响应 10 分钟后再催：站立卡片重试 / 满杯补响
  var SNOOZE_MS = 5 * 60 * 1000       // 点「5 分钟后再提醒」
  var AUTO_HIDE_MS = 60 * 1000        // 卡片 60 秒后自动收起
  var GRACE_MS = 5 * 60 * 1000        // 休眠/关页面错过太久就安静顺延，不补弹
  var TICK_MS = 15 * 1000
  var CUP_MS = 60 * 60 * 1000         // 水杯固定节奏：一小时在座蓄满一杯

  var DEFAULTS = {
    interval: 30,
    sound: true,
    volume: 70,        // 提示音量（0–100），映射到 0–0.9 的增益
    scale: 1,        // 在 --base（随窗口算出的基准尺寸）上再乘的倍数
    sizeVer: 2,      // 尺寸方案版本：2 = 基准尺寸跟随窗口，旧数据的 scale 不再沿用
    uiFont: 32,          // 时间字号，只影响画面，不影响设置面板
    waterOn: true,
    waterGoal: 8,        // 每天目标杯数（默认 8，可改）
    showWork: true,
    mini: false,         // 收起到输入框底部的杯排（仅当前会话，不落盘）
    lang: 'auto'         // 界面语言：auto = 跟随 Harness/浏览器语言，另可强制 zh / en
  }

  // ---------- 文案（中英双语） ----------
  // 所有界面上看得见的字都在这里；带函数的几项是「带参数」的句子
  var TEXT = {
    zh: {
      tagSettings: '设置',
      close: '关闭',
      lang: '语言',
      langAuto: '跟随系统',
      statWork: '今日工作',
      interval: '提醒间隔',
      unitMinute: '分钟',
      sound: '提示音',
      volume: '提示音量',
      waterOn: '喝水提醒',
      unitCup: '杯',
      workRecord: '工作记录',
      workRecordAuto: '累计开机且在座的时长',
      size: '画面大小',
      fontSize: '角标字号',
      testNow: '立即测试',
      resume: '恢复提醒',
      guide: '参考《中国居民膳食指南（2022）》：成年男性每天饮水 1700ml、女性 1500ml。',
      cardTitle: '站起来活动活动，喝点水',
      ack: '我站起来了！',
      snooze: '再过 5 分钟',
      pauseToday: '不再提醒',
      miniCollapse: '收起到输入框',
      settings: '设置',
      petLabel: '久坐提醒',
      pcLabel: '开机关机',
      chairLabel: '回来工作',
      cupLabel: '喝一杯',
      miniExpand: '展开挂件',
      badgeWork: '工作',
      badgeLeave: '离开',
      badgeOff: '收工',
      titleAway: '离开中 · 点椅子回来',
      titleOffWork: '今天已收工 · 点电脑重新开机',
      titleOff: '点一下显示器开始今天的工作',
      titlePaused: '今天不再提醒 · 收工或跨天后恢复',
      titleNext: function (c) { return '下次提醒 ' + c + ' · 点小人离开，点电脑关机' },
      titleIdle: '点小人离开 · 点电脑关机',
      hintAway: '已离开电脑，点椅子回来继续工作',
      hintOffWork: '今天已收工，点电脑可以重新开机',
      hintOff: '点一下画面里的显示器，开始今天的工作',
      hintPaused: '已暂停到今天结束，可点「恢复提醒」提前恢复',
      hintNext: function (c) { return '下次提醒 ' + c },
      titleWater: function (d, g) { return ' · 水 ' + d + '/' + g + ' 杯' },
      waterNote: '每 60 分钟蓄满一杯（人在电脑前就蓄水）',
      durHM: function (h, m) { return h + ' 小时 ' + m + ' 分' },
      durMin: function (m) { return m + ' 分钟' },
      cupN: function (i) { return '第 ' + i + ' 杯水' }
    },
    en: {
      tagSettings: 'Settings',
      close: 'Close',
      lang: 'Language',
      langAuto: 'Follow system',
      statWork: 'Worked',
      interval: 'Remind every',
      unitMinute: 'min',
      sound: 'Sound',
      volume: 'Volume',
      waterOn: 'Water',
      unitCup: 'cups',
      workRecord: 'Work log',
      workRecordAuto: 'desk time since boot',
      size: 'Size',
      fontSize: 'Badge size',
      testNow: 'Test now',
      resume: 'Resume',
      guide: 'Reference: Chinese Dietary Guidelines (2022) — 1700 ml a day for adult men, 1500 ml for adult women.',
      cardTitle: 'Time to stand up and drink some water',
      ack: 'I stood up!',
      snooze: 'In 5 minutes',
      pauseToday: 'Not today',
      miniCollapse: 'Collapse to composer',
      settings: 'Settings',
      petLabel: 'Stand-up reminder',
      pcLabel: 'Power',
      chairLabel: 'Back to work',
      cupLabel: 'Drink a cup',
      miniExpand: 'Expand widget',
      badgeWork: 'Working',
      badgeLeave: 'Away',
      badgeOff: 'Off',
      titleAway: 'Away — click the chair to come back',
      titleOffWork: 'Done for today — click the monitor to start again',
      titleOff: 'Click the monitor to start your day',
      titlePaused: 'No reminders today · resumes after shutdown or tomorrow',
      titleNext: function (c) { return 'Next reminder ' + c + ' · click the worker to leave, the monitor to shut down' },
      titleIdle: 'Click the worker to leave · click the monitor to shut down',
      hintAway: 'Away from the desk — click the chair to come back',
      hintOffWork: 'Done for today — click the monitor to start again',
      hintOff: 'Click the monitor in the scene to start your day',
      hintPaused: 'Paused until end of day — Resume restores it earlier',
      hintNext: function (c) { return 'Next reminder ' + c },
      titleWater: function (d, g) { return ' · water ' + d + '/' + g },
      waterNote: 'One cup per hour of desk time',
      durHM: function (h, m) { return h + 'h ' + m + 'm' },
      durMin: function (m) { return m + ' min' },
      cupN: function (i) { return 'Cup ' + i }
    }
  }

  function langTag() {
    var l = state.settings.lang
    if (l === 'zh' || l === 'en') return l
    var n = String((typeof navigator !== 'undefined' && navigator.language) || 'en').toLowerCase()
    return n.indexOf('zh') === 0 ? 'zh' : 'en'
  }

  function t(key) {
    var dict = TEXT[langTag()] || TEXT.zh
    return dict[key] !== undefined ? dict[key] : TEXT.zh[key]
  }

  var state = {
    settings: Object.assign({}, DEFAULTS),
    nextDueAt: null,
    pausedUntil: null,
    away: false,
    pcOn: false,        // 电脑是否开机（开机才开始计时和提醒）
    offWork: false,     // 今天是否已经手动收工
    waterMs: 0,        // 当前这一杯的蓄水时长
    drinks: 0,         // 今天已喝几杯
    fullSince: null,   // 当前杯蓄满的时刻（满了之后开始变大）
    chimeCup: -1,      // 已经为哪一杯响过提示音
    fullRetried: false, // 满杯被忽略 10 分钟后的补响是否已发
    workedMs: 0,
    dayKey: '',
    // 位置用锚点保存：h='left'/'right' 贴边（hOff 为离边距离），h=null 用 left 自由摆放；
    // v 目前只有 'bottom'（顶部不吸附），vOff 为离底距离
    pos: { h: 'right', hOff: 28, v: 'bottom', vOff: 300, left: 0, flip: false },
    // 迷你杯排被拖走后记住绝对坐标；null 表示跟随输入框
    miniPos: null
  }

  // ---------- 持久化 ----------

  function restore(saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return
    if (saved.settings && typeof saved.settings === 'object') {
      Object.keys(DEFAULTS).forEach(function (key) {
        if (key === 'mini') return // 杯排形态只活在当前会话，重开一律回到小人
        if (typeof saved.settings[key] === typeof DEFAULTS[key]) state.settings[key] = saved.settings[key]
      })
      if (saved.settings.sizeVer !== 2 && saved.settings.scale !== undefined) state.settings.scale = 1
    }
    ;['nextDueAt', 'pausedUntil', 'fullSince'].forEach(function (key) {
      if (saved[key] === null || Number.isFinite(saved[key])) state[key] = saved[key]
    })
    ;['waterMs', 'drinks', 'workedMs', 'chimeCup'].forEach(function (key) {
      if (Number.isFinite(saved[key])) state[key] = key === 'chimeCup' ? saved[key] : Math.max(0, saved[key])
    })
    ;['away', 'pcOn', 'offWork', 'fullRetried'].forEach(function (key) {
      if (typeof saved[key] === 'boolean') state[key] = saved[key]
    })
    if (typeof saved.dayKey === 'string') state.dayKey = saved.dayKey
    var mp = saved.miniPos
    if (mp === null) state.miniPos = null
    else if (mp && Number.isFinite(mp.left) && Number.isFinite(mp.top)) state.miniPos = { left: mp.left, top: mp.top }
    var p = saved.pos
    if (p && typeof p === 'object') {
      if (Number.isFinite(p.hOff) || p.h === null) {
        state.pos = {
          h: p.h === 'left' || p.h === 'right' ? p.h : null,
          hOff: Number.isFinite(p.hOff) ? p.hOff : 28,
          v: p.v === 'top' ? 'top' : 'bottom',
          vOff: Number.isFinite(p.vOff) ? p.vOff : 300,
          left: Number.isFinite(p.left) ? p.left : 0,
          flip: !!p.flip
        }
      } else if (Number.isFinite(p.right) && Number.isFinite(p.bottom)) {
        state.pos = { h: 'right', hOff: p.right, v: 'bottom', vOff: p.bottom, left: 0, flip: false }
      }
    }
  }

  function load() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
      restore(saved)
      if (saved && saved.hostHydrated !== true) adoptPendingHydration(saved)
      if (saved && Number.isFinite(saved.rev)) revision = saved.rev
      initialRevision = revision
      if (saved && Number.isFinite(saved.timingAt)) lastTick = saved.timingAt
      return saved
    } catch (err) {}
  }

  // ---------- 跨启动持久化（宿主侧 JSON） ----------

  var INSTANCE_ID = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
  var COMMAND_KEY = STORAGE_KEY + ':commands'
  var OWNER_KEY = STORAGE_KEY + ':owner'
  var PRESENCE_KEY = STORAGE_KEY + ':presence'
  var TIMER_LOCK = STORAGE_KEY + ':timer'
  var pushTimer = null
  var hydrating = false   // hydrate 期间不要用「当前屏幕位置」反推存档坐标
  var hydrated = false    // 成功读到并验证存档，或确认 204 不存在后才允许宿主回写
  var hydrateFailed = false
  var hydrateTimer = null
  var hydratePending = false
  var sharedHostSnapshot = false
  var initialRevision = 0
  var revision = 0
  var lastHostPush = 0
  var dirtySettings = {}
  var dirtyPos = false
  var dirtyDay = {}
  var localDayReset = false
  var hydrateBase = null
  var hydrateBaseAt = 0

  function markSettings() {
    Array.prototype.forEach.call(arguments, function (key) { dirtySettings[key] = true })
  }

  function markDay() {
    Array.prototype.forEach.call(arguments, function (key) { dirtyDay[key] = true })
  }

  function hydrationBaseState() {
    return {
      day: {
        dayKey: state.dayKey,
        workedMs: state.workedMs,
        waterMs: state.waterMs
      }
    }
  }

  function validHydrationBase(base) {
    return !!base && typeof base === 'object' && base.day &&
      typeof base.day.dayKey === 'string' && Number.isFinite(base.at) &&
      Number.isFinite(base.day.workedMs) && base.day.workedMs >= 0 &&
      Number.isFinite(base.day.waterMs) && base.day.waterMs >= 0
  }

  function pendingHydration() {
    if (hydrated || sharedHostSnapshot || !hydrateBase) return null
    return {
      dayKey: state.dayKey,
      base: Object.assign({}, hydrateBase, { at: hydrateBaseAt }),
      settings: Object.assign({}, dirtySettings),
      pos: dirtyPos,
      day: Object.assign({}, dirtyDay),
      dayReset: localDayReset
    }
  }

  function adoptPendingHydration(saved) {
    var pending = saved && saved.pendingHydrate
    if (!pending || typeof pending !== 'object' || Array.isArray(pending)) return
    if (pending.dayKey !== state.dayKey || pending.dayKey !== dayKeyOf(Date.now())) return
    if (validHydrationBase(pending.base) &&
        (!hydrateBase || !Number.isFinite(hydrateBaseAt) || pending.base.at < hydrateBaseAt)) {
      hydrateBase = {
        day: {
          dayKey: pending.base.day.dayKey,
          workedMs: pending.base.day.workedMs,
          waterMs: pending.base.day.waterMs
        }
      }
      hydrateBaseAt = pending.base.at
    }
    if (pending.settings && typeof pending.settings === 'object' && !Array.isArray(pending.settings)) {
      Object.keys(pending.settings).forEach(function (key) {
        if (pending.settings[key] === true) dirtySettings[key] = true
      })
    }
    if (pending.pos === true) dirtyPos = true
    if (pending.day && typeof pending.day === 'object' && !Array.isArray(pending.day)) {
      Object.keys(pending.day).forEach(function (key) {
        if (pending.day[key] === true) dirtyDay[key] = true
      })
    }
    if (pending.dayReset === true) localDayReset = true
  }

  function hostState() {
    var settings = Object.assign({}, state.settings)
    delete settings.mini
    return {
      settings: settings,
      pos: Object.assign({}, state.pos),
      miniPos: state.miniPos && Object.assign({}, state.miniPos),
      day: {
        dayKey: state.dayKey,
        drinks: state.drinks,
        waterMs: state.waterMs,
        workedMs: state.workedMs,
        fullSince: state.fullSince
      }
    }
  }

  function flushState() {
    if (!hydrated || !timerLeader) return
    lastHostPush = Date.now()
    try {
      fetch(STATE_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hostState()),
        keepalive: true
      }).catch(function () {})
    } catch (err) {}
  }

  function pushState() {
    if (pushTimer) clearTimeout(pushTimer)
    pushTimer = setTimeout(function () {
      pushTimer = null
      flushState()
    }, 400)
  }

  function save(forceHost) {
    try {
      revision++
      var snapshot = Object.assign({}, state, {
        settings: Object.assign({}, state.settings),
        rev: revision,
        updatedAt: Date.now(),
        timingAt: Date.now(),
        hostHydrated: hydrated
      })
      delete snapshot.settings.mini
      if (!hydrated && !sharedHostSnapshot) {
        var pending = pendingHydration()
        if (pending) snapshot.pendingHydrate = pending
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
    } catch (err) {}
    if (timerLeader && hydrated && (forceHost !== false || Date.now() - lastHostPush >= 60000)) pushState()
  }

  function validRemote(data) {
    return !!data && typeof data === 'object' && !Array.isArray(data) &&
      data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) &&
      data.pos && typeof data.pos === 'object' && !Array.isArray(data.pos) &&
      data.day && typeof data.day === 'object' && !Array.isArray(data.day) &&
      typeof data.day.dayKey === 'string' &&
      ['workedMs', 'waterMs', 'drinks'].every(function (key) {
        return Number.isFinite(data.day[key]) && data.day[key] >= 0
      })
  }

  function mergeRemote(data, initial) {
    if (data === null) {
      state.dayKey = dayKeyOf(Date.now())
      return
    }
    if (!validRemote(data)) throw new Error('invalid state')
    var current = hostState()
    var saved = { settings: {} }
    Object.keys(DEFAULTS).forEach(function (key) {
      if (!dirtySettings[key]) saved.settings[key] = data.settings[key]
    })
    if (!dirtyPos) {
      saved.pos = data.pos
      saved.miniPos = data.miniPos
    }
    if (data.day.dayKey === dayKeyOf(Date.now()) && current.day.dayKey === initial.day.dayKey) {
      var workedDelta = Math.max(0, current.day.workedMs - initial.day.workedMs)
      saved.dayKey = data.day.dayKey
      saved.workedMs = Math.max(0, data.day.workedMs) + workedDelta
      if (dirtyDay.workedMs) saved.workedMs = current.day.workedMs
      saved.drinks = dirtyDay.drinks ? current.day.drinks : data.day.drinks
      if (!dirtyDay.waterMs && !dirtyDay.drinks) {
        saved.waterMs = Math.max(0, data.day.waterMs) +
          Math.max(0, current.day.waterMs - initial.day.waterMs)
      } else {
        saved.waterMs = current.day.waterMs
      }
      saved.fullSince = dirtyDay.waterMs || dirtyDay.drinks
        ? current.day.fullSince
        : (data.day.fullSince !== null && data.day.fullSince !== undefined ? data.day.fullSince : current.day.fullSince)
    }
    restore(saved)
    if (localDayReset) {
      state.pcOn = false
      state.away = false
      state.offWork = false
      state.nextDueAt = null
      state.pausedUntil = null
    }
  }

  function hydrate(attempt, initial, initialAt) {
    attempt = attempt || 0
    initial = initial || hostState()
    initialAt = initialAt || lastTick
    hydratePending = true
    try {
      fetch(STATE_URL, { cache: 'no-store' }).then(function (res) {
        if (res.status === 204) return null
        if (res.status !== 200) throw new Error('state ' + res.status)
        return res.json()
      }).then(function (data) {
        hydratePending = false
        if (data !== null && !validRemote(data)) throw new Error('invalid state')
        if (timerLeader && !sharedHostSnapshot) mergeRemote(data, hydrateBase || initial)
        if (data === null || timerLeader || sharedHostSnapshot) {
          hydrated = true
          hydrateFailed = false
          lastTick = Date.now()
          syncView()
          if (timerLeader) save()
        }
      }).catch(function () {
        hydratePending = false
        if (attempt < 3) { setTimeout(function () { hydrate(attempt + 1, initial, initialAt) }, 500 * (attempt + 1)); return }
        hydrated = false
        hydrateFailed = true
        scheduleHydrate(initial, initialAt)
      })
    } catch (err) {
      hydratePending = false
      hydrated = false
      hydrateFailed = true
      scheduleHydrate(initial, initialAt)
    }
  }

  function scheduleHydrate(initial, initialAt) {
    if (hydrateTimer) clearTimeout(hydrateTimer)
    hydrateTimer = setTimeout(function () {
      hydrateTimer = null
      hydrate(0, initial, initialAt)
    }, 30000)
  }

  function syncView() {
    hydrating = true
    syncMini()
    applyFont()
    applyScale()
    hydrating = false
    applyLang()
    fillForm()
    tick()
  }

  // ---------- 时间计算 ----------

  function clampInt(value, min, max, fallback) {
    var n = Number(value)
    if (!isFinite(n)) return fallback
    n = Math.round(n)
    return Math.min(max, Math.max(min, n))
  }

  function startOfDay(ts) {
    var d = new Date(ts)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }

  function clockText(ts) {
    var d = new Date(ts)
    var hh = String(d.getHours()).padStart(2, '0')
    var mm = String(d.getMinutes()).padStart(2, '0')
    return hh + ':' + mm
  }

  function intervalMin() {
    return clampInt(state.settings.interval, 5, 180, 30)
  }

  // ---------- 提示音 ----------

  var audio = null

  function unlockAudio() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      if (!audio) audio = new Ctx()
      if (audio.state === 'suspended') audio.resume()
    } catch (err) {}
  }

  function volumePct() {
    return clampInt(state.settings.volume, 0, 100, 70)
  }

  function playChime() {
    if (!state.settings.sound) return
    if (volumePct() <= 0) return
    unlockAudio()
    if (!audio || audio.state !== 'running') return
    try {
      var t0 = audio.currentTime
      var peak = Math.max(0.02, 0.9 * volumePct() / 100)
      ;[880, 660].forEach(function (freq, i) {
        var at = t0 + i * 0.17
        var osc = audio.createOscillator()
        var gain = audio.createGain()
        osc.type = 'triangle'
        osc.frequency.value = freq
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.exponentialRampToValueAtTime(peak, at + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.24)
        osc.connect(gain)
        gain.connect(audio.destination)
        osc.start(at)
        osc.stop(at + 0.26)
      })
    } catch (err) {}
  }

  // ---------- 界面 ----------

  var TEMPLATE = [
    '<style>',
    ':host{all:initial;display:block;position:fixed;z-index:2147481500;right:28px;bottom:300px;--scale:1;--ui:32px;--base:clamp(160px,min(100vw,100vh) * .26,320px);',
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",system-ui,sans-serif;',
    'font-size:15px;line-height:1.5;color:#1f2430;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}',
    // 只有小人参与布局；卡片、面板固定定位，开关时不会改变挂件盒子大小，位置就不会漂移
    '.stack{position:relative;display:flex;flex-direction:column;align-items:flex-end}',
    // 缩放只作用在舞台（像素场景）上；卡片、面板、角标都是固定尺寸
    '.stage{display:block;line-height:0;transform-origin:center bottom;transition:transform .25s ease}',
    ':host([data-flip]) .stage{transform:scaleX(-1)}',
    '[hidden]{display:none!important}',
    '.card,.panel{position:fixed;right:auto;bottom:auto;width:340px;max-width:calc(100vw - 20px);box-sizing:border-box;background:#fff;',
    'border:1px solid #e6e8f0;border-radius:14px;font-family:var(--hfont,inherit);font-size:var(--hsize,14px);',
    'line-height:1.6;box-shadow:0 10px 30px rgba(24,32,55,.14),0 2px 6px rgba(24,32,55,.06);padding:14px 16px 12px;overflow:auto;overflow-wrap:anywhere}',
    '.card{max-height:calc(100vh - 20px)}',
    '.panel{max-height:calc(100vh - 20px)}',
    '@keyframes cardIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}',
    '.card.show{animation:cardIn .18s ease-out}',
    '.card-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}',
    '.tag{font-size:calc(var(--hsize,14px) * .86);letter-spacing:.08em;color:#7b8496;background:#f2f4f9;border-radius:6px;padding:2px 7px}',
    '.icon{border:0;background:transparent;color:#98a2b3;font-size:15px;line-height:1;cursor:pointer;padding:2px 5px;border-radius:6px}',
    '.icon:hover{background:#f2f4f9;color:#4b5563}',
    'h2{font-size:calc(var(--hsize,14px) * 1.2);margin:2px 0 4px;font-weight:600;letter-spacing:.02em}',
    'p{margin:0;color:#5b6478}',
    '.row{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}',
    '.row.actions{gap:7px;margin-top:14px;flex-wrap:wrap}',
    '.row.actions button{flex:1 1 110px;min-width:0;padding:9px 4px;font-size:calc(var(--hsize,14px) * .95);white-space:normal;overflow-wrap:anywhere}',
    'button{font:inherit;cursor:pointer;border-radius:9px;padding:8px 13px;border:1px solid transparent;',
    'transition:background .12s ease}',
    '.primary{background:#4f7fe0;color:#fff;font-weight:600}',
    '.primary:hover{background:#446fca}',
    '.ghost{background:#f5f7fb;color:#3d475b;border-color:#e3e7f0}',
    '.ghost:hover{background:#eceff7}',
    '.field{display:flex;align-items:center;gap:8px;margin:8px 0;color:#4b5563;font-size:calc(var(--hsize,14px) * .93)}',
    '.field>span{width:66px;flex:none;color:#7b8496}',
    ':host([lang="en"]) .field>span{width:88px}',
    ':host([lang="en"]) .field{font-size:calc(var(--hsize,14px) * .88)}',
    '.field b{color:#b6bdcb;font-weight:400}',
    '.field em{font-style:normal;color:#98a2b3;font-size:calc(var(--hsize,14px) * .86)}',
    '.field input[type=number]{width:60px}',
    '.field input[type=range]{width:100px;accent-color:#4f7fe0}',
    '.field input,.field select{padding:3px 6px;border:1px solid #e3e7f0;border-radius:7px;font:inherit;font-size:inherit;background:#fbfcfe;color:#1f2430}',
    '.field select{padding-right:2px;cursor:pointer}',
    '.field input[type=checkbox]{width:15px;height:15px;accent-color:#4f7fe0}',
    '.scaleval{width:42px;text-align:right;color:#98a2b3;font-variant-numeric:tabular-nums}',
    '.hint{margin-top:10px;font-size:calc(var(--hsize,14px) * .86);color:#98a2b3}',
    '.pet{position:relative;display:flex;flex-direction:column;align-items:center;gap:4px;margin:0;padding:4px 6px 2px;',
    'border:0;border-radius:12px;background:transparent;cursor:grab;user-select:none;touch-action:none;',
    '-webkit-tap-highlight-color:transparent}',
    '.pet:active{cursor:grabbing}',
    '.pet:focus,.pet:focus-visible{outline:none}',
    // 小鲸鱼同款菜单按钮：悬停挂件才出现
    '.menu{position:absolute;right:2px;top:max(0px,calc(109px * var(--scale) * .25 - 30px));width:26px;height:26px;padding:0;border:0;border-radius:8px;',
    'background:#3d4b6d;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;cursor:pointer;',
    'opacity:0;transform:translateY(4px);pointer-events:none;transition:opacity .14s ease,transform .14s ease;',
    'box-shadow:0 3px 10px rgba(24,32,55,.25);z-index:2}',
    '.menu span{display:block;width:12px;height:2px;border-radius:1px;background:#fff}',
    '.menu:hover{background:#4a5a80}',
    '.menu:focus-visible{opacity:1;transform:none;pointer-events:auto}',
    ':host(:hover) .menu{opacity:1;transform:none;pointer-events:auto}',
    ':host([data-open]) .menu{opacity:0;pointer-events:none}',
    // 最小化按钮：样式与设置按钮一致，压在它左边
    '.menu.mini{right:32px}',
    // 迷你模式：挂件整体让位，只剩输入框底部的杯排
    ':host([data-mini]) .pet,:host([data-mini]) .menu{display:none}',
    // 杯排间隙也接收指针事件，便于拖动整排。
    '.minibar{position:fixed;right:14px;bottom:14px;display:flex;align-items:flex-end;gap:6px;pointer-events:auto;cursor:grab;',
    'user-select:none;-webkit-user-select:none;z-index:2147483000}',
    '.minibar.dragging{cursor:grabbing}',
    '.minicup{pointer-events:auto;width:22px;height:26px;padding:0;border:0;background:none;cursor:pointer;',
    'transform-origin:50% 100%;transition:opacity .3s ease}',
    '.minicup svg{display:block;width:100%;height:100%;overflow:visible}',
    '.minicups{display:flex;align-items:flex-end;gap:6px}',
    '.minicup .mwater{fill:#4aa3e0;transform-box:fill-box;transform-origin:center bottom;transition:transform .6s linear}',
    '.minicup .mglass{fill:#e8f5fd;stroke:#b9c3d6;stroke-width:1.1}',
    '.minicup.empty .mglass{fill:#dde3ee;stroke:#c3cbdb}',
    '.minicup.empty .mwater{opacity:0}',
    '.minicup.done{opacity:.22}',
    '.minicup.full svg{animation:cupBreath 1.8s ease-in-out infinite}',
    '@keyframes cupBreath{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}',
    // 杯排右侧的两个小按钮：设置（三条横线，和完整挂件的设置按钮同一套图标）/ 展开
    '.miniacts{display:flex;align-items:center;gap:4px;margin-left:2px;opacity:0;pointer-events:none;transition:opacity .12s ease}',
    '.minibar:hover .miniacts{opacity:1;pointer-events:auto}',
    '.miniico{width:26px;height:26px;padding:0;border:0;border-radius:8px;background:#3d4b6d;color:#fff;',
    'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;cursor:pointer}',
    '.miniico:hover{background:#33405c}',
    '.miniico span{display:block;width:12px;height:2px;border-radius:1px;background:#fff}',
    '.miniico.plus{font-size:16px;line-height:26px;display:block;text-align:center;font-weight:400}',
    // 角标 + 喝水小卡片
    '.chips{display:flex;align-items:baseline;justify-content:center;gap:7px}',
    '.drinkcount{font-variant-numeric:tabular-nums;min-width:1.1em;text-align:right;color:#4f7fe0;font-weight:600}',
    '.badge{font-size:var(--ui);line-height:1.3;letter-spacing:.04em;color:#5b6478;',
    'font-variant-numeric:tabular-nums}',
    '.stat{display:flex;justify-content:space-between;gap:10px;padding:8px 10px;margin-bottom:6px;border-radius:9px;',
    'background:#f6f8fc;color:#3d475b;font-size:calc(var(--hsize,14px) * .92)}',
    '.stat b{font-weight:600;font-variant-numeric:tabular-nums}',
    '.note{margin:6px 0 2px;font-size:calc(var(--hsize,14px) * .82);line-height:1.5;color:#98a2b3}',
    'svg.scene{width:calc(var(--base) * var(--scale));height:calc(var(--base) * 109 / 140 * var(--scale));display:block;image-rendering:pixelated;shape-rendering:crispEdges;overflow:hidden}',
    '.power path{shape-rendering:geometricPrecision}',
    '.hair{fill:#2b3142}.skin{fill:#f0b892}.shirt{fill:#4f7fe0}.pants{fill:#2f3648}.ink{fill:#1f2430}',
    '.chair{fill:#8b93a7}.wood{fill:#b07a45}.bezel{fill:#262b36}.screen{fill:#8fd8ff}.code{fill:#2f6f9e}',
    '.kb{fill:#cfd6e4}.cupbody{fill:#e8f5fd;stroke:#a9cfe5;stroke-width:.35}.cupwater{fill:#4aa3e0}.cupshine{fill:#fbfeff}.cuprim{fill:#c7e4f4}',
    '.power{display:none}',
    ':host([data-pc="off"]) .power{display:inline}',
    '.pose-stand,.pose-walk,.pose-legsup,.pose-sip{display:none}',
    '[tabindex]:focus{outline:none}',
    '.cupwater{transition:transform .8s linear,opacity .4s ease;transform-box:fill-box;transform-origin:center bottom}',
    '@keyframes sipPulse{0%{transform:none}35%{transform:translateY(-1px) scale(1.06)}100%{transform:none}}',
    '#cup.sip{animation:sipPulse .45s ease-out}',
    '.hit{cursor:pointer}',
    'svg:focus,svg *:focus{outline:none}',
    '.hit:hover{filter:brightness(1.08)}',
    // 显示器关机：屏幕变暗、代码熄灭
    ':host([data-pc="off"]) .screen{fill:#39415a}',
    ':host([data-pc="off"]) .code{display:none}',
    ':host([data-mode="stand"]) .pose-sit{display:none}',
    ':host([data-mode="stand"]) .pose-stand{display:inline}',
    ':host([data-mode="stand"]) .code{opacity:.12}',
    ':host([data-mode="leaving"]) .pose-sit,:host([data-mode="away"]) .pose-sit,:host([data-mode="returning"]) .pose-sit{display:none}',
    // 翘腿 = 收工（含未开机、今天不再提醒）；敲键盘 = 工作中；空椅子 = 离开
    ':host([data-mode="off"]) .pose-sit,:host([data-mode="boot"]) .pose-sit,:host([data-mode="paused"]) .pose-sit{display:none}',
    ':host([data-mode="off"]) .pose-legsup,:host([data-mode="boot"]) .pose-legsup,:host([data-mode="paused"]) .pose-legsup{display:inline}',
    ':host([data-mode="sip"]) .pose-sit{display:none}',
    ':host([data-mode="sip"]) .pose-sip{display:inline}',
    ':host([data-mode="sip"]) #cup{opacity:0}',
    ':host([data-mode="leaving"]) .pose-walk,:host([data-mode="returning"]) .pose-walk{display:inline}',
    ':host([data-mode="leaving"]) .figure{animation:walkOut 1.15s steps(10,end) forwards}',
    ':host([data-mode="returning"]) .figure{animation:walkIn 1.15s steps(10,end) forwards}',
    ':host([data-mode="away"]) .pet{opacity:.6}',
    ':host([data-mode="off"]) .pet{opacity:.55}',
    '.bob{animation:bob 2.6s steps(1,end) infinite}',
    '@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(1px)}}',
    '.hand-a{animation:blinkA .44s steps(1,end) infinite}',
    '.hand-b{animation:blinkB .44s steps(1,end) infinite}',
    '.leg-a{animation:blinkA .46s steps(1,end) infinite}',
    '.leg-b{animation:blinkB .46s steps(1,end) infinite}',
    '@keyframes blinkA{0%,49%{opacity:1}50%,100%{opacity:0}}',
    '@keyframes blinkB{0%,49%{opacity:0}50%,100%{opacity:1}}',
    '@keyframes walkOut{0%{transform:translateX(0);opacity:1}70%{opacity:1}100%{transform:translateX(-22px);opacity:0}}',
    '@keyframes walkIn{0%{transform:translateX(-22px);opacity:0}30%{opacity:1}100%{transform:none;opacity:1}}',
    '.code{animation:flick 3.2s steps(1,end) infinite}',
    '@keyframes flick{0%,100%{opacity:1}58%{opacity:.5}62%{opacity:1}}',
    '.pose-stand{animation:stretch 1.4s steps(1,end) infinite}',
    '@keyframes stretch{0%,100%{transform:translateY(0)}50%{transform:translateY(-1px)}}',
    '@media (prefers-reduced-motion:reduce){.bob,.hand-a,.hand-b,.leg-a,.leg-b,.code,.pose-stand,.figure,.card.show,#cup.sip,.minicup.full svg{animation:none!important}}',
    '@media (prefers-color-scheme:dark){:host{color:#e7eaf3}.card,.panel{background:#1c2130;border-color:#2b3247}',
    '.tag{background:#252c3d;color:#98a2b3}.badge{color:#a9b2c7}.icon:hover{background:#252c3d}p{color:#a9b2c7}',
    '.ghost{background:#252c3d;border-color:#2f374b;color:#dfe5f2}.ghost:hover{background:#2c3549}',
    '.field input,.field select{background:#232a3a;border-color:#333b52;color:#e7eaf3}.hint{color:#7b8496}}',
    '</style>',
    '<div class="stack">',
    '  <section class="panel" id="panel" hidden>',
    '    <div class="card-top"><span class="tag" data-i18n="tagSettings">设置</span><button class="icon" id="panelClose" title="关闭" data-i18n-title="close">✕</button></div>',
    '    <label class="field"><span data-i18n="lang">语言</span><select id="fLang"><option value="auto" data-i18n="langAuto">跟随系统</option><option value="zh">中文</option><option value="en">English</option></select></label>',
    '    <div class="stat" id="statWork"><span data-i18n="statWork">今日工作</span><b id="statWorkVal">0 分钟</b></div>',
    '    <label class="field"><span data-i18n="interval">提醒间隔</span><input id="fInterval" type="number" min="5" max="180" step="5"><em data-i18n="unitMinute">分钟</em></label>',
    '    <label class="field"><span data-i18n="sound">提示音</span><input id="fSound" type="checkbox"></label>',
    '    <label class="field"><span data-i18n="volume">提示音量</span><input id="fVolume" type="range" min="0" max="100" step="5"><em class="scaleval" id="fVolumeVal">70%</em></label>',
    '    <label class="field"><span data-i18n="waterOn">喝水提醒</span><input id="fWaterOn" type="checkbox"><b class="drinkcount" id="drinkCount">0</b><em>/</em><input id="fWaterGoal" type="number" min="1" max="20" step="1"><em data-i18n="unitCup">杯</em></label>',
    '    <label class="field"><span data-i18n="workRecord">工作记录</span><input id="fShowWork" type="checkbox"><em data-i18n="workRecordAuto">累计工作时段内在岗时长</em></label>',
    '    <label class="field"><span data-i18n="size">画面大小</span><input id="fScale" type="range" min="50" max="300" step="5"><em class="scaleval" id="fScaleVal">100%</em></label>',
    '    <label class="field"><span data-i18n="fontSize">角标字号</span><input id="fFont" type="range" min="20" max="48" step="2"><em class="scaleval" id="fFontVal">32px</em></label>',
    '    <div class="row"><button class="ghost" id="testNow" data-i18n="testNow">立即测试</button><button class="ghost" id="resumeBtn" hidden data-i18n="resume">恢复提醒</button></div>',
    '    <p class="note" id="waterNote"></p>',
    '    <p class="note" data-i18n="guide">参考《中国居民膳食指南（2022）》：成年男性每天饮水 1700ml、女性 1500ml。</p>',
    '    <p class="hint" id="hint"></p>',
    '  </section>',
    '  <section class="card" id="card" hidden>',
    '    <h2 data-i18n="cardTitle">站起来活动活动，喝点水</h2>',
    '    <div class="row actions"><button class="primary" id="ack" data-i18n="ack">我站起来了！</button><button class="ghost" id="snooze" data-i18n="snooze">再过 5 分钟</button>',
    '      <button class="ghost" id="pauseToday" data-i18n="pauseToday">不再提醒</button></div>',
    '  </section>',
    '  <button class="menu mini" id="miniBtn" type="button" title="收起到输入框" aria-label="收起到输入框" data-i18n-title="miniCollapse" data-i18n-aria="miniCollapse"><span></span></button>',
    '  <button class="menu" id="menuBtn" type="button" title="设置" aria-label="设置" data-i18n-title="settings" data-i18n-aria="settings"><span></span><span></span><span></span></button>',
    '  <button class="pet" id="pet" type="button" aria-label="久坐提醒" data-i18n-aria="petLabel">',
    '    <span class="stage">',
    '    <svg class="scene" viewBox="0 0 36 28" aria-hidden="true">',
    '      <rect class="wood" x="12" y="20" width="24" height="3"/>',
    '      <rect class="wood" x="13" y="23" width="1" height="4"/>',
    '      <rect class="wood" x="34" y="23" width="1" height="4"/>',
    '      <g class="hit" id="pc" role="button" tabindex="0" aria-label="开机关机" data-i18n-aria="pcLabel">',
    '        <rect class="bezel" x="24" y="7" width="11" height="9"/>',
    '        <rect class="screen" x="25" y="8" width="9" height="7"/>',
    '        <rect class="code" x="26" y="9" width="6" height="1"/>',
    '        <rect class="code" x="26" y="11" width="7" height="1"/>',
    '        <rect class="code" x="26" y="13" width="5" height="1"/>',
    '        <g class="power">',
    '          <path d="M29.5 9.2v2.4" stroke="#f05252" stroke-width="0.75" stroke-linecap="round"/>',
    '          <path d="M28 10.3A2.2 2.2 0 1 0 31 10.3" fill="none" stroke="#f05252" stroke-width="0.75" stroke-linecap="round"/>',
    '        </g>',
    '        <rect class="bezel" x="28" y="16" width="3" height="4"/>',
    '        <rect class="bezel" x="26" y="19" width="7" height="1"/>',
    '      </g>',
    '      <rect class="kb" x="12" y="19" width="4" height="1"/>',
    '      <g class="hit" id="chair" role="button" tabindex="0" aria-label="回来工作" data-i18n-aria="chairLabel">',
    '        <rect class="chair" x="1" y="9" width="4" height="2" rx="1"/>',
    '        <rect class="chair" x="1" y="11" width="3" height="9"/>',
    '        <rect class="chair" x="1" y="17" width="4" height="3"/>',
    '        <rect class="chair" x="1" y="20" width="8" height="2" rx="1"/>',
    '        <rect class="chair" x="8" y="17" width="2" height="4"/>',
    '        <rect class="chair" x="7" y="16" width="4" height="1" rx="1"/>',
    '        <rect class="chair" x="5" y="22" width="2" height="2"/>',
    '        <rect class="chair" x="2" y="24" width="8" height="1" rx="1"/>',
    '        <rect class="chair" x="2" y="25" width="2" height="1"/>',
    '        <rect class="chair" x="5" y="25" width="2" height="1"/>',
    '        <rect class="chair" x="8" y="25" width="2" height="1"/>',
    '      </g>',
    '      <g class="figure">',
    '        <g class="pose pose-sit">',
    '          <rect class="pants" x="6" y="20" width="6" height="2"/>',
    '          <rect class="pants" x="9" y="22" width="2" height="4"/>',
    '          <rect class="ink" x="8" y="26" width="4" height="1"/>',
    '          <rect class="shirt" x="6" y="13" width="6" height="7"/>',
    '          <rect class="shirt" x="11" y="14" width="2" height="3"/>',
    '          <rect class="shirt" x="13" y="17" width="3" height="1"/>',
    '          <rect class="skin hand-a" x="16" y="18" width="2" height="1"/>',
    '          <rect class="skin hand-b" x="18" y="18" width="1" height="1"/>',
    '          <g class="bob">',
    '            <rect class="skin" x="6" y="6" width="6" height="7"/>',
    '            <rect class="hair" x="6" y="6" width="6" height="2"/>',
    '            <rect class="ink" x="10" y="9" width="1" height="1"/>',
    '            <rect class="ink" x="9" y="11" width="2" height="1"/>',
    '          </g>',
    '        </g>',
    '        <g class="pose pose-sip">',
    '          <rect class="pants" x="6" y="20" width="6" height="2"/>',
    '          <rect class="pants" x="9" y="22" width="2" height="4"/>',
    '          <rect class="ink" x="8" y="26" width="4" height="1"/>',
    '          <rect class="shirt" x="6" y="13" width="6" height="7"/>',
    '          <rect class="shirt" x="12" y="14" width="2" height="3"/>',
    '          <rect class="shirt" x="12" y="11" width="2" height="3"/>',
    '          <rect class="skin" x="12" y="10" width="2" height="1"/>',
    '          <g class="bob">',
    '            <rect class="skin" x="6" y="6" width="6" height="7"/>',
    '            <rect class="hair" x="6" y="6" width="6" height="2"/>',
    '            <rect class="ink" x="10" y="9" width="1" height="1"/>',
    '            <rect class="ink" x="9" y="11" width="2" height="1"/>',
    '          </g>',
    '          <polygon class="cupbody" points="12.4,8.4 15.4,8.4 14.8,11.9 12.9,11.9"/>',
    '          <polygon class="cupwater" points="12.6,9.4 15.2,9.4 14.8,11.9 12.9,11.9"/>',
    '          <polygon class="cuprim" points="12.4,8.4 15.4,8.4 15.4,8.95 12.4,8.95"/>',
    '        </g>',
    '        <g class="pose pose-stand">',
    '          <rect class="pants" x="7" y="21" width="2" height="6"/>',
    '          <rect class="pants" x="11" y="21" width="2" height="6"/>',
    '          <rect class="ink" x="6" y="27" width="3" height="1"/>',
    '          <rect class="ink" x="11" y="27" width="3" height="1"/>',
    '          <rect class="shirt" x="6" y="13" width="6" height="8"/>',
    '          <rect class="skin" x="6" y="6" width="6" height="7"/>',
    '          <rect class="hair" x="6" y="6" width="6" height="2"/>',
    '          <rect class="ink" x="7" y="9" width="1" height="1"/>',
    '          <rect class="ink" x="10" y="9" width="1" height="1"/>',
    '          <rect class="ink" x="8" y="11" width="2" height="1"/>',
    '          <rect class="shirt" x="4" y="13" width="2" height="2"/>',
    '          <rect class="shirt" x="4" y="10" width="2" height="3"/>',
    '          <rect class="shirt" x="3" y="7" width="2" height="3"/>',
    '          <rect class="skin" x="3" y="4" width="2" height="3"/>',
    '          <rect class="shirt" x="12" y="13" width="2" height="2"/>',
    '          <rect class="shirt" x="12" y="10" width="2" height="3"/>',
    '          <rect class="shirt" x="13" y="7" width="2" height="3"/>',
    '          <rect class="skin" x="13" y="4" width="2" height="3"/>',
    '        </g>',
    '        <g class="pose pose-walk">',
    '          <rect class="pants" x="5" y="20" width="7" height="1"/>',
    '          <rect class="pants leg-a" x="5" y="21" width="2" height="4"/>',
    '          <rect class="ink leg-a" x="3" y="25" width="3" height="1"/>',
    '          <rect class="pants leg-b" x="11" y="21" width="2" height="4"/>',
    '          <rect class="ink leg-b" x="11" y="25" width="3" height="1"/>',
    '          <rect class="shirt" x="6" y="13" width="6" height="7"/>',
    '          <rect class="shirt" x="5" y="14" width="2" height="4"/>',
    '          <rect class="shirt" x="11" y="14" width="2" height="4"/>',
    '          <rect class="skin" x="6" y="6" width="6" height="7"/>',
    '          <rect class="hair" x="6" y="6" width="6" height="2"/>',
    '          <rect class="ink" x="8" y="9" width="1" height="1"/>',
    '          <rect class="ink" x="7" y="11" width="1" height="1"/>',
    '        </g>',
    '        <g class="pose pose-legsup">',
    '          <rect class="pants" x="8" y="18" width="5" height="3"/>',
    '          <rect class="pants" x="12" y="17" width="4" height="3"/>',
    '          <rect class="ink" x="14" y="16" width="2" height="2"/>',
    '          <rect class="ink" x="15" y="19" width="2" height="2"/>',
    '          <rect class="shirt" x="5" y="13" width="6" height="7"/>',
    '          <rect class="shirt" x="4" y="14" width="2" height="4"/>',
    '          <rect class="skin" x="4" y="18" width="2" height="1"/>',
    '          <rect class="shirt" x="11" y="14" width="2" height="4"/>',
    '          <rect class="skin" x="11" y="18" width="2" height="1"/>',
    '          <g class="bob">',
    '            <rect class="skin" x="4" y="6" width="6" height="7"/>',
    '            <rect class="hair" x="4" y="6" width="6" height="2"/>',
    '            <rect class="ink" x="8" y="9" width="1" height="1"/>',
    '            <rect class="ink" x="7" y="11" width="2" height="1"/>',
    '          </g>',
    '        </g>',
    '      </g>',
    '      <g class="hit" id="cup" role="button" tabindex="0" aria-label="喝一杯" data-i18n-aria="cupLabel">',
    '        <clipPath id="cupGlass"><polygon points="17.6,13.6 21.6,13.6 20.8,20 18.4,20"/></clipPath>',
    '        <polygon class="cupbody" points="17.6,13.6 21.6,13.6 20.8,20 18.4,20"/>',
    '        <g clip-path="url(#cupGlass)">',
    '          <rect class="cupwater" id="cupWater" x="17.6" y="13.6" width="4" height="6.4"/>',
    '        </g>',
    '        <polygon class="cupshine" points="18.3,14.1 18.9,14.1 18.7,19.4 18.2,19.4"/>',
    '        <polygon class="cuprim" points="17.6,13.6 21.6,13.6 21.6,14.2 17.6,14.2"/>',
    '      </g>',
    '    </svg>',
    '    </span>',
    '    <span class="chips">',
    '      <span class="badge" id="badge">—</span>',
    '    </span>',
    '  </button>',
    '</div>',
    '<div class="minibar" id="miniBar" hidden>',
    '  <div class="minicups" id="miniCups"></div>',
    '  <div class="miniacts">',
    '    <button class="miniico" id="miniGear" type="button" title="设置" aria-label="设置" data-i18n-title="settings" data-i18n-aria="settings"><span></span><span></span><span></span></button>',
    '    <button class="miniico plus" id="miniRestore" type="button" title="展开挂件" aria-label="展开挂件" data-i18n-title="miniExpand" data-i18n-aria="miniExpand">+</button>',
    '  </div>',
    '</div>',
    '<svg class="mdefs" width="0" height="0" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden">',
    '  <defs><clipPath id="miniClip"><polygon points="3,2 21,2 18.5,24 5.5,24"/></clipPath></defs>',
    '</svg>'
  ].join('')

  var host = document.createElement('div')
  host.id = 'dsh-stand-reminder'
  host.setAttribute('data-mode', 'boot')
  var shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = TEMPLATE

  var pet = shadow.getElementById('pet')
  var badge = shadow.getElementById('badge')
  var card = shadow.getElementById('card')
  var panel = shadow.getElementById('panel')
  var hint = shadow.getElementById('hint')
  var menuBtn = shadow.getElementById('menuBtn')
  var miniBtn = shadow.getElementById('miniBtn')
  var miniBar = shadow.getElementById('miniBar')
  var miniCups = shadow.getElementById('miniCups')
  var miniRestore = shadow.getElementById('miniRestore')
  var miniGear = shadow.getElementById('miniGear')
  var waterNote = shadow.getElementById('waterNote')
  var drinkCount = shadow.getElementById('drinkCount')
  var statWork = shadow.getElementById('statWork')
  var statWorkVal = shadow.getElementById('statWorkVal')
  var chair = shadow.getElementById('chair')
  var pc = shadow.getElementById('pc')
  var cup = shadow.getElementById('cup')
  var cupWater = shadow.getElementById('cupWater')
  var testNow = shadow.getElementById('testNow')
  var resumeBtn = shadow.getElementById('resumeBtn')

  var fields = {
    lang: shadow.getElementById('fLang'),
    interval: shadow.getElementById('fInterval'),
    sound: shadow.getElementById('fSound'),
    volume: shadow.getElementById('fVolume'),
    waterOn: shadow.getElementById('fWaterOn'),
    waterGoal: shadow.getElementById('fWaterGoal'),
    showWork: shadow.getElementById('fShowWork'),

    scale: shadow.getElementById('fScale'),
    font: shadow.getElementById('fFont')
  }
  var scaleVal = shadow.getElementById('fScaleVal')
  var volumeVal = shadow.getElementById('fVolumeVal')
  var fontVal = shadow.getElementById('fFontVal')

  var hideTimer = null
  var sipTimer = null     // 举杯动画的收尾定时器
  var mode = 'boot'
  var retried = false   // 已经重试过一次就不再 10 分钟催，回到正常间隔
  var lastTick = Date.now()
  var lastWorkSave = 0

  // 把模板里所有带 data-i18n* 的节点按当前语言重填一遍
  function applyLang() {
    var dict = TEXT[langTag()] || TEXT.zh
    host.setAttribute('lang', langTag() === 'zh' ? 'zh-CN' : 'en')
    Array.prototype.forEach.call(shadow.querySelectorAll('[data-i18n]'), function (el) {
      var v = dict[el.getAttribute('data-i18n')]
      if (typeof v === 'string') el.textContent = v
    })
    Array.prototype.forEach.call(shadow.querySelectorAll('[data-i18n-title]'), function (el) {
      var v = dict[el.getAttribute('data-i18n-title')]
      if (typeof v === 'string') el.title = v
    })
    Array.prototype.forEach.call(shadow.querySelectorAll('[data-i18n-aria]'), function (el) {
      var v = dict[el.getAttribute('data-i18n-aria')]
      if (typeof v === 'string') el.setAttribute('aria-label', v)
    })
    paintWaterNote()
    renderStats()
    renderBadge()
    Array.prototype.forEach.call(miniCups.children, function (cup, i) {
      cup.setAttribute('aria-label', t('cupN')(i + 1))
    })
    positionCard()
    positionPanel()
  }

  function mount() {
    var root = document.body || document.documentElement
    if (!root) { setTimeout(mount, 300); return }
    root.appendChild(host)
    // 设置面板跟随 Harness 本体的字体与字号，不跟挂件画面走
    try {
      var bs = getComputedStyle(root)
      if (bs.fontFamily) host.style.setProperty('--hfont', bs.fontFamily)
      if (bs.fontSize) host.style.setProperty('--hsize', bs.fontSize)
    } catch (err) {}
    syncView()
  }

  // ---------- 大小 / 位置 ----------

  var SNAP_X = 0.10   // 左右各 10% 吸附
  var SNAP_Y = 0.15   // 底部 15% 吸附（顶部不吸）

  function viewportSize() {
    return { w: window.innerWidth || 1280, h: window.innerHeight || 800 }
  }

  function hostSize() {
    return { w: host.offsetWidth || 0, h: host.offsetHeight || 0 }
  }

  function scalePercent() {
    return clampInt(state.settings.scale * 100, 50, 300, 100)
  }

  // 缩放只改场景的真实尺寸（卡片、面板、角标都是固定字号）。
  // 锚点：贴左（镜像）时固定左下角，否则固定右下角 —— 和鲸鱼一致。
  function applyScale() {
    var before = host.getBoundingClientRect()
    var keepLeft = state.pos.h === 'left' || (state.pos.h === null && state.pos.flip)
    host.style.setProperty('--scale', String(scalePercent() / 100))
    var after = host.getBoundingClientRect()
    // 量不到布局（隐藏/迷你模式）时不要用 0 反推位置，否则会把存档坐标清成 0
    if (state.pos.h === null && !hydrating && before.width > 0) state.pos.left = keepLeft ? before.left : before.right - after.width
    applyPos()
  }

  // 滑块和滚轮都走这里，保证两处同步
  function setScale(pct) {
    markSettings('scale')
    state.settings.scale = clampInt(pct, 50, 300, 100) / 100
    applyScale()
    fields.scale.value = String(scalePercent())
    scaleVal.textContent = scalePercent() + '%'
    save()
  }

  // ---------- 画面字号 / 喝水 / 工作时长 ----------

  // 字号只作用于挂件画面（时间角标），设置面板跟随 Harness 本体
  function badgeFont() {
    return clampInt(state.settings.uiFont, 20, 48, 32)
  }

  function applyFont() {
    host.style.setProperty('--ui', badgeFont() + 'px')
  }

  function setFont(px) {
    markSettings('uiFont')
    state.settings.uiFont = clampInt(px, 20, 48, 32)
    applyFont()
    fields.font.value = String(state.settings.uiFont)
    fontVal.textContent = state.settings.uiFont + 'px'
    save()
  }

  // 每天目标杯数（默认 8 杯，可自己填）
  function cupsPerDay() {
    return clampInt(state.settings.waterGoal, 1, 20, 8)
  }

  // 面板里那句「每 60 分钟一杯」
  function paintWaterNote() {
    waterNote.textContent = t('waterNote')
  }

  function waterLevel() {
    return state.settings.waterOn ? Math.min(1, state.waterMs / CUP_MS) : 0
  }

  function paintCup() {
    var p = waterLevel()
    cupWater.style.transform = 'scaleY(' + p.toFixed(4) + ')'
    cupWater.style.opacity = p <= 0.001 ? '0' : '1'
  }

  function recordDrink(count) {
    markDay('waterMs', 'drinks')
    state.drinks = count
    state.waterMs = 0
    state.fullSince = null
    state.chimeCup = -1
    state.fullRetried = false
    renderStats()
    renderBadge()
    paintCup()
    renderMini(Date.now())
    cup.classList.remove('sip')
    void cup.getBoundingClientRect()
    cup.classList.add('sip')
    save()
  }

  function drink() {
    if (!state.settings.waterOn) return
    recordDrink(state.drinks + 1)
    if (!miniOn() && !state.away && state.pcOn && (mode === 'sit' || mode === 'stand')) {
      setMode('sip')
      sipTimer = setTimeout(function () {
        sipTimer = null
        if (mode === 'sip') {
          var changed = settleElapsed(Date.now())
          setMode(card.hidden ? 'sit' : 'stand')
          if (changed && timerLeader) save(false)
        }
      }, 1100)
    }
  }

  // ---------- 迷你模式：输入框底部的杯排 ----------

  var GROW_MS = 5 * 60 * 1000   // 满杯后 5 分钟放大到 2 倍

  function miniOn() {
    return !!state.settings.mini && !!state.settings.waterOn
  }

  function ensureCups(n) {
    if (miniCups.childElementCount === n) return
    miniCups.textContent = ''
    for (var i = 0; i < n; i++) {
      var b = document.createElement('button')
      b.type = 'button'
      b.className = 'minicup empty'
      b.setAttribute('data-i', String(i))
      b.setAttribute('aria-label', t('cupN')(i + 1))
      b.innerHTML = '<svg viewBox="0 0 24 26" aria-hidden="true">' +
        '<polygon class="mglass" points="3,2 21,2 18.5,24 5.5,24"/>' +
        '<g clip-path="url(#miniClip)"><rect class="mwater" x="3" y="2" width="18" height="22"/></g>' +
        '</svg>'
      b.addEventListener('click', onCupClick)
      miniCups.appendChild(b)
    }
  }

  // 点第 i 杯：连着前面的未喝杯一起算掉（点没满的也算喝）
  function drinkTo(i) {
    if (!state.settings.waterOn || i < state.drinks) return
    recordDrink(Math.min(cupsPerDay(), i + 1))
    playChime()
  }

  function onCupClick(event) {
    if (Date.now() < miniSuppressClick) return
    event.stopPropagation()
    requestDrinkTo(Number(event.currentTarget.getAttribute('data-i')))
  }

  function renderMini(now) {
    if (miniBar.hidden) return
    ensureCups(cupsPerDay())
    var lvl = waterLevel()
    var grow = 1
    if (state.fullSince) grow = 1 + Math.min(1, (now - state.fullSince) / GROW_MS)
    var kids = miniCups.children
    for (var i = 0; i < kids.length; i++) {
      var b = kids[i]
      var w = b.querySelector('.mwater')
      var active = i === state.drinks
      var level = active ? lvl : 0
      b.className = 'minicup' + (i < state.drinks ? ' done' : !active ? ' empty' : lvl >= 1 ? ' full' : '')
      w.style.transform = 'scaleY(' + level.toFixed(4) + ')'
      w.style.opacity = level <= 0.001 ? '0' : '1'
      b.style.transform = 'scale(' + (active ? grow : 1).toFixed(3) + ')'
    }
  }

  function inputEl() {
    return document.querySelector('[data-composer-input]') ||
      document.querySelector('[data-composer-seat] textarea') ||
      document.querySelector('textarea') ||
      document.querySelector('[contenteditable="true"]')
  }

  // 默认贴着输入框底边、避开发送按钮（右侧留 56px）；被拖过就停在记录的坐标
  function positionMiniBar() {
    if (miniBar.hidden) return
    if (state.miniPos) {
      var w = miniBar.offsetWidth || 0
      var h = miniBar.offsetHeight || 0
      var left = Math.max(0, Math.min(state.miniPos.left, Math.max(0, window.innerWidth - w)))
      var top = Math.max(0, Math.min(state.miniPos.top, Math.max(0, window.innerHeight - h)))
      miniBar.style.left = Math.round(left) + 'px'
      miniBar.style.top = Math.round(top) + 'px'
      miniBar.style.right = 'auto'
      miniBar.style.bottom = 'auto'
      return
    }
    miniBar.style.left = 'auto'
    miniBar.style.top = 'auto'
    var el = inputEl()
    var r = el && el.getBoundingClientRect()
    if (!r || !r.width) {
      miniBar.style.right = '16px'
      miniBar.style.bottom = '96px'
      return
    }
    miniBar.style.right = Math.round(Math.max(10, window.innerWidth - r.right + 56)) + 'px'
    miniBar.style.bottom = Math.round(Math.max(2, window.innerHeight - r.bottom + 4)) + 'px'
  }

  function syncMini() {
    var on = miniOn()
    host.toggleAttribute('data-mini', on)
    miniBar.hidden = !on
    miniBtn.disabled = !state.settings.waterOn
    testNow.disabled = on
    if (on) {
      hideCard()
      renderMini(Date.now())
      positionMiniBar()
    } else applyPos()
  }

  function setMini(on) {
    settleElapsed(Date.now())
    state.settings.mini = !!on && !!state.settings.waterOn
    if (miniOn() && !state.pcOn) {
      if (state.offWork) markDay('workedMs', 'waterMs', 'drinks')
      if (timerLeader) startWork(true)
      else dispatch('start')
    }
    if (timerLeader) {
      state.nextDueAt = null
      retried = false
    }
    closePanel()
    hideCard()
    syncMini()
    if (!miniOn()) setMode(state.pcOn ? 'sit' : 'boot')
    if (timerLeader) save(false)
  }

  // 满杯：记下时刻准备变大，并响一声；被忽略 10 分钟再补一声
  function updateFullCup(now) {
    var changed = false
    if (!state.settings.waterOn || (miniOn() && state.drinks >= cupsPerDay())) return changed
    var atDeskNow = miniOn() || (state.pcOn && !state.away)
    var lvl = waterLevel()
    if (lvl >= 1) {
      if (!state.fullSince) {
        state.fullSince = now
        changed = true
      }
      if (state.chimeCup !== state.drinks) {
        state.chimeCup = state.drinks
        state.fullRetried = false
        changed = true
        if (atDeskNow) playChime()
      } else if (!state.fullRetried && atDeskNow && now - state.fullSince >= RETRY_MS) {
        state.fullRetried = true
        changed = true
        playChime()
      }
    } else if (state.fullSince) {
      state.fullSince = null
      state.fullRetried = false
      changed = true
    }
    return changed
  }

  function fmtDuration(ms) {
    var m = Math.floor(ms / 60000)
    var h = Math.floor(m / 60)
    return h ? t('durHM')(h, m % 60) : t('durMin')(m)
  }

  function dayKeyOf(ts) {
    var d = new Date(ts)
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
  }

  var timerLeader = false
  var timerAcquiring = false
  var pageInactive = false
  var timerLock = null
  var releaseTimer = null
  var processingCommand = false
  var commandAt = 0

  function hasWebLocks() {
    return !!(navigator.locks && typeof navigator.locks.request === 'function')
  }

  function updatePresence() {
    try {
      var presence = JSON.parse(localStorage.getItem(PRESENCE_KEY)) || {}
      if (!presence || typeof presence !== 'object' || Array.isArray(presence)) presence = {}
      var now = Date.now()
      Object.keys(presence).forEach(function (id) {
        if (!presence[id] || now - presence[id].at > 7000) delete presence[id]
      })
      presence[INSTANCE_ID] = { at: now, visible: !document.hidden }
      localStorage.setItem(PRESENCE_KEY, JSON.stringify(presence))
    } catch (err) {}
  }

  function removePresence() {
    try {
      var presence = JSON.parse(localStorage.getItem(PRESENCE_KEY)) || {}
      delete presence[INSTANCE_ID]
      localStorage.setItem(PRESENCE_KEY, JSON.stringify(presence))
    } catch (err) {}
  }

  function hasVisiblePeer() {
    try {
      var presence = JSON.parse(localStorage.getItem(PRESENCE_KEY)) || {}
      var now = Date.now()
      return Object.keys(presence).some(function (id) {
        return id !== INSTANCE_ID && presence[id] && presence[id].visible && now - presence[id].at <= 7000
      })
    } catch (err) { return false }
  }

  function atDesk() {
    return miniOn() || (state.pcOn && !state.away)
  }

  function settleElapsed(now) {
    if (state.dayKey !== dayKeyOf(now)) {
      resetForDay()
      return false
    }
    var delta = now - lastTick
    if (delta < 0) return false
    lastTick = now
    if (!timerLeader || !(delta > 0 && delta < 2 * 60 * 1000)) return false
    if (!atDesk()) return false
    state.workedMs += delta
    if (!state.offWork && state.settings.waterOn) state.waterMs += delta
    return true
  }

  function clearProgress() {
    state.workedMs = 0
    state.drinks = 0
    state.waterMs = 0
    state.fullSince = null
    state.chimeCup = -1
    state.fullRetried = false
  }

  function resetForDay() {
    state.dayKey = dayKeyOf(Date.now())
    clearProgress()
    state.settings.mini = false
    state.pcOn = false
    state.offWork = false
    state.away = false
    state.nextDueAt = null
    state.pausedUntil = null
    dirtyDay = {}
    localDayReset = true
    hydrateBase = hydrationBaseState()
    hydrateBaseAt = Date.now()
    retried = false
    lastTick = Date.now()
    hideCard()
    closePanel()
    syncMini()
    syncPc()
    setMode('boot')
    renderStats()
    renderBadge()
  }

  function adoptSnapshot(saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return
    if (Number.isFinite(saved.rev) && saved.rev < revision) return
    restore(saved)
    if (Number.isFinite(saved.rev)) revision = Math.max(revision, saved.rev)
    if (Number.isFinite(saved.timingAt)) lastTick = saved.timingAt
    if (saved.hostHydrated === true) {
      sharedHostSnapshot = true
      hydrated = true
      hydrateFailed = false
    } else if (!sharedHostSnapshot) {
      adoptPendingHydration(saved)
    }
    syncView()
  }

  function readSnapshot() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) } catch (err) { return null }
  }

  function becomeLeader() {
    timerLeader = true
    var saved = readSnapshot()
    if (saved) {
      if (Number.isFinite(saved.rev) && saved.rev > initialRevision && saved.hostHydrated === true) {
        sharedHostSnapshot = true
        hydrated = true
        hydrateFailed = false
      }
      restore(saved)
      if (saved.hostHydrated !== true && !sharedHostSnapshot) adoptPendingHydration(saved)
      if (Number.isFinite(saved.rev)) revision = Math.max(revision, saved.rev)
      if (Number.isFinite(saved.timingAt)) lastTick = saved.timingAt
    }
    drainCommands()
    tick()
    if (!hydrated && !hydratePending) hydrate(0, initial || hostState(), initialAt || lastTick)
    if (!readSnapshot()) save(false)
  }

  function acquireTimer() {
    if (pageInactive || timerLeader || timerAcquiring || (document.hidden && hasVisiblePeer())) return
    var locks = hasWebLocks() ? navigator.locks : null
    if (locks) {
      timerAcquiring = true
      locks.request(TIMER_LOCK, { ifAvailable: true }, function (lock) {
        if (pageInactive || !lock || timerLeader) return false
        timerLock = lock
        timerAcquiring = false
        becomeLeader()
        return new Promise(function (resolve) { releaseTimer = resolve }).then(function () { return true })
      }).then(function (acquired) {
        if (!acquired || pageInactive) return
        timerLeader = false
        timerLock = null
        releaseTimer = null
        tick()
        if (!document.hidden) setTimeout(acquireTimer, 0)
      }).catch(function () {}).then(function () {
        timerAcquiring = false
      })
      return
    }
    try {
      var owner = JSON.parse(localStorage.getItem(OWNER_KEY))
      if (owner && owner.id !== INSTANCE_ID && owner.expires > Date.now()) return
      localStorage.setItem(OWNER_KEY, JSON.stringify({ id: INSTANCE_ID, expires: Date.now() + 5000 }))
      becomeLeader()
    } catch (err) { becomeLeader() }
  }

  function maintainTimer() {
    if (pageInactive) return
    updatePresence()
    if (timerLeader) {
      if (document.hidden && hasVisiblePeer()) {
        stopTimer()
        return
      }
      if (!hasWebLocks()) {
        try {
          var owner = JSON.parse(localStorage.getItem(OWNER_KEY))
          if (owner && owner.id !== INSTANCE_ID && owner.expires > Date.now()) {
            timerLeader = false
            return
          }
          localStorage.setItem(OWNER_KEY, JSON.stringify({ id: INSTANCE_ID, expires: Date.now() + 5000 }))
        } catch (err) {}
      }
      return
    }
    acquireTimer()
  }

  function stopTimer() {
    if (!timerLeader) return
    tick()
    flushState()
    var release = releaseTimer
    timerLeader = false
    timerLock = null
    releaseTimer = null
    if (release) release()
    try { localStorage.removeItem(OWNER_KEY) } catch (err) {}
    lastTick = Date.now()
  }

  function enqueueCommand(name, args, at) {
    try {
      var queue = JSON.parse(localStorage.getItem(COMMAND_KEY)) || []
      if (!Array.isArray(queue)) queue = []
      queue.push({ id: INSTANCE_ID + '-' + Date.now() + '-' + Math.random(), name: name, args: args, at: at })
      localStorage.setItem(COMMAND_KEY, JSON.stringify(queue))
    } catch (err) {}
  }

  function dispatch(name, args) {
    var at = Date.now()
    if (args === undefined || args === null) args = {}
    if (timerLeader) perform(name, args, at)
    else enqueueCommand(name, args, at)
  }

  function drainCommands() {
    if (!timerLeader || processingCommand) return
    var queue
    try { queue = JSON.parse(localStorage.getItem(COMMAND_KEY)) || [] } catch (err) { return }
    if (!Array.isArray(queue) || !queue.length) return
    localStorage.setItem(COMMAND_KEY, '[]')
    processingCommand = true
    try {
      queue.forEach(function (command) { perform(command.name, command.args, command.at) })
    } finally {
      processingCommand = false
    }
  }

  function actionNow() {
    return commandAt || Date.now()
  }

  function perform(name, args, at) {
    commandAt = at
    settleElapsed(at)
    try {
      if (name === 'ack') ack()
      else if (name === 'snooze') snooze()
      else if (name === 'pause') pauseToday()
      else if (name === 'resume') resume()
      else if (name === 'away') goAway()
      else if (name === 'back') comeBack()
      else if (name === 'power') togglePc()
      else if (name === 'drink') drink()
      else if (name === 'drinkTo') drinkTo(args)
      else if (name === 'preview') preview()
      else if (name === 'start') startWork()
      else if (name === 'settings') applySetting(args.key, args.value)
      else if (name === 'form') applyForm(args)
      else if (name === 'position') applyPosition(args.pos)
      else if (name === 'miniPos') applyMiniPosition(args.pos)
    } finally {
      commandAt = 0
    }
  }

  // 按锚点算位置，再夹进视口；夹完回写偏移，窗口变化时不会越跑越偏
  function applyPos() {
    if (miniOn()) return // 迷你模式下挂件是隐藏的，别让 0 尺寸把存档位置算歪
    var vp = viewportSize()
    var size = hostSize()
    var p = state.pos
    var left = p.h === 'left' ? p.hOff : p.h === 'right' ? vp.w - size.w - p.hOff : p.left
    var top = p.v === 'top' ? p.vOff : vp.h - size.h - p.vOff
    left = Math.max(0, Math.min(left, Math.max(0, vp.w - size.w)))
    top = Math.max(0, Math.min(top, Math.max(0, vp.h - size.h)))
    if (p.h === 'left') p.hOff = left
    else if (p.h === 'right') p.hOff = Math.max(0, vp.w - size.w - left)
    else p.left = left
    if (p.v === 'top') p.vOff = top
    else p.vOff = Math.max(0, vp.h - size.h - top)
    host.style.left = left + 'px'
    host.style.top = top + 'px'
    host.style.right = 'auto'
    host.style.bottom = 'auto'
    refreshFlip()
  }

  // 贴左必镜像、贴右不镜像；自由摆放时看小人中心在左半还是右半
  function refreshFlip() {
    var flip
    if (state.pos.h === 'left') flip = true
    else if (state.pos.h === 'right') flip = false
    else {
      var r = pet.getBoundingClientRect()
      flip = (r.left + r.width / 2) < viewportSize().w / 2
    }
    state.pos.flip = flip
    if (flip) host.setAttribute('data-flip', '')
    else host.removeAttribute('data-flip')
  }

  // 松手后按小人中心判定吸附（顶部不吸），并把位置换算成锚点
  function snapCheck() {
    var vp = viewportSize()
    var size = hostSize()
    var r = pet.getBoundingClientRect()
    var cx = r.left + r.width / 2
    var cy = r.top + r.height / 2
    var p = state.pos
    if (cx < vp.w * SNAP_X) {
      p.h = 'left'
      p.hOff = 0
    } else if (cx > vp.w * (1 - SNAP_X)) {
      p.h = 'right'
      p.hOff = 0
    } else {
      p.h = null
      p.left = parseFloat(host.style.left) || 0
    }
    p.v = 'bottom'
    p.vOff = cy > vp.h * (1 - SNAP_Y)
      ? 0
      : Math.max(0, vp.h - (parseFloat(host.style.top) || 0) - size.h)
    applyPos()
  }

  // ---------- 状态切换 ----------

  function setMode(next) {
    if (mode === next) return
    if (sipTimer) { clearTimeout(sipTimer); sipTimer = null }
    mode = next
    host.setAttribute('data-mode', next)
    renderBadge() // 动作一变，角标的状态词立刻跟着变
  }

  function syncPc() {
    host.setAttribute('data-pc', state.pcOn ? 'on' : 'off')
  }

  function syncOpenState() {
    if (!panel.hidden || !card.hidden) host.setAttribute('data-open', '')
    else host.removeAttribute('data-open')
  }

  function positionFloating(node, anchor) {
    if (node.hidden) return
    var vp = viewportSize()
    var margin = 10
    var maxWidth = Math.max(0, vp.w - margin * 2)
    var width = Math.min(340, maxWidth)
    node.style.width = width + 'px'
    var nw = node.offsetWidth || width
    var nh = node.offsetHeight || 0
    var left = Math.min(Math.max(margin, anchor.right - nw), Math.max(margin, vp.w - nw - margin))
    var top = anchor.top - nh - margin
    if (top < margin) {
      var below = anchor.bottom + margin
      if (below + nh <= vp.h - margin) top = below
      else top = Math.max(margin, vp.h - nh - margin)
    }
    node.style.position = 'fixed'
    node.style.left = Math.round(left) + 'px'
    node.style.top = Math.round(Math.max(margin, Math.min(top, Math.max(margin, vp.h - nh - margin)))) + 'px'
    node.style.right = 'auto'
    node.style.bottom = 'auto'
  }

  function positionCard() {
    if (!card.hidden) positionFloating(card, pet.getBoundingClientRect())
  }

  function showCard() {
    closePanel()
    card.hidden = false
    syncOpenState()
    positionCard()
    card.classList.remove('show')
    // 强制重排，让每次弹出都重放动画
    void card.offsetWidth
    card.classList.add('show')
  }

  function hideCard() {
    card.hidden = true
    card.classList.remove('show')
    syncOpenState()
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null }
  }

  // 面板固定在打开那一刻的位置：调整大小时不跟着动，也就不会闪
  function positionPanel() {
    if (panel.hidden) return
    var anchor = (miniOn() ? miniGear : menuBtn).getBoundingClientRect()
    positionFloating(panel, anchor)
  }

  function openPanel() {
    hideCard()
    if (mode === 'stand') setMode('sit')
    fillForm()
    panel.hidden = false
    syncOpenState()
    positionPanel()
    renderBadge()
  }

  function closePanel() {
    panel.hidden = true
    panel.style.position = ''
    panel.style.left = ''
    panel.style.top = ''
    panel.style.right = ''
    panel.style.bottom = ''
    syncOpenState()
  }

  function fillForm() {
    fields.lang.value = state.settings.lang === 'zh' || state.settings.lang === 'en' ? state.settings.lang : 'auto'
    fields.interval.value = String(intervalMin())
    fields.sound.checked = !!state.settings.sound
    fields.volume.value = String(volumePct())
    volumeVal.textContent = volumePct() + '%'
    fields.waterOn.checked = !!state.settings.waterOn
    fields.waterGoal.value = String(cupsPerDay())
    paintWaterNote()
    fields.showWork.checked = !!state.settings.showWork
    fields.scale.value = String(scalePercent())
    scaleVal.textContent = scalePercent() + '%'
    fields.font.value = String(badgeFont())
    fontVal.textContent = badgeFont() + 'px'
    renderStats()
  }

  function renderStats() {
    statWork.hidden = !state.settings.showWork
    statWorkVal.textContent = fmtDuration(state.workedMs)
    drinkCount.textContent = String(state.drinks)
  }

  // 喝水计数只进 tooltip 和面板，画面上不新增元素
  function waterSuffix() {
    return state.settings.waterOn ? t('titleWater')(state.drinks, cupsPerDay()) : ''
  }

  function renderBadge() {
    // 只有三种状态：工作（跟下次提醒时间）、离开、收工
    var text
    // 状态必须和画面上的动作对得上：空椅子=离开、翘腿=收工、坐姿=工作
    if (state.away || mode === 'away' || mode === 'leaving' || mode === 'returning') text = t('badgeLeave')
    else if (!state.pcOn || state.offWork || mode === 'paused' || mode === 'boot' || mode === 'off') text = t('badgeOff')
    else text = t('badgeWork')
    badge.textContent = text

    var title
    if (state.away) title = t('titleAway')
    else if (!state.pcOn) title = state.offWork ? t('titleOffWork') : t('titleOff')
    else if (mode === 'paused' && state.pausedUntil) title = t('titlePaused')
    else if (state.nextDueAt) title = t('titleNext')(clockText(state.nextDueAt))
    else title = t('titleIdle')
    pet.title = title + waterSuffix()

    if (panel.hidden) return
    renderStats()
    if (state.away) hint.textContent = t('hintAway')
    else if (!state.pcOn) hint.textContent = state.offWork ? t('hintOffWork') : t('hintOff')
    else if (mode === 'paused' && state.pausedUntil) hint.textContent = t('hintPaused')
    else if (state.nextDueAt) hint.textContent = t('hintNext')(clockText(state.nextDueAt))
    else hint.textContent = ''
    resumeBtn.hidden = mode !== 'paused' || !state.pcOn
  }

  // ---------- 核心状态机 ----------

  function persistTick(changed, rolled, now) {
    if (!timerLeader || (!changed && !rolled)) return
    lastWorkSave = now
    save(false)
  }

  function tick() {
    drainCommands()
    var now = Date.now()
    var rolled = state.dayKey !== dayKeyOf(now)
    if (rolled) resetForDay()
    syncPc()

    var changed = settleElapsed(now)
    var fullChanged = timerLeader && updateFullCup(now)
    paintCup()

    if (miniOn()) {
      renderMini(now)
      positionMiniBar()
      renderBadge()
      persistTick(changed || fullChanged, rolled, now)
      return
    }

    if (mode === 'leaving' || mode === 'returning' || mode === 'sip') {
      renderBadge()
      persistTick(changed || fullChanged, rolled, now)
      return
    }

    if (!timerLeader) {
      renderBadge()
      return
    }

    if (!state.pcOn) {
      if (state.away) {
        state.away = false
        changed = true
      }
      hideCard()
      setMode(state.offWork ? 'off' : 'boot')
      renderBadge()
      persistTick(changed || fullChanged, rolled, now)
      return
    }

    if (state.away) {
      if (mode !== 'away') setMode('away')
      renderBadge()
      persistTick(changed || fullChanged, rolled, now)
      return
    }

    if (state.pausedUntil && now < state.pausedUntil) {
      if (mode !== 'paused') { hideCard(); setMode('paused') }
      renderBadge()
      persistTick(changed || fullChanged, rolled, now)
      return
    }
    if (state.pausedUntil && now >= state.pausedUntil) {
      state.pausedUntil = null
      state.nextDueAt = null
      changed = true
    }

    if (state.nextDueAt === null) {
      state.nextDueAt = now + intervalMin() * 60000
      changed = true
    } else if (now - state.nextDueAt > GRACE_MS) {
      state.nextDueAt = now + intervalMin() * 60000
      changed = true
    }

    if (now >= state.nextDueAt) {
      remind(now)
      changed = true
    } else if (mode !== 'stand' || card.hidden) {
      setMode('sit')
    }

    renderBadge()
    persistTick(changed || fullChanged, rolled, now)
  }

  function showReminder(duration) {
    setMode('stand')
    showCard()
    playChime()
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(function () {
      hideTimer = null
      hideCard()
      setMode('sit')
      tick()
    }, duration)
  }

  function remind(now) {
    state.nextDueAt = retried ? now + intervalMin() * 60000 : now + RETRY_MS
    retried = !retried
    showReminder(AUTO_HIDE_MS)
  }

  // ---------- 交互 ----------

  function ack() {
    retried = false
    hideCard()
    setMode('sit')
    state.nextDueAt = actionNow() + intervalMin() * 60000
    save()
    renderBadge()
  }

  function snooze() {
    retried = false
    hideCard()
    setMode('sit')
    state.nextDueAt = actionNow() + SNOOZE_MS
    save()
    renderBadge()
  }

  function pauseToday() {
    retried = false
    state.pausedUntil = startOfDay(actionNow()) + 86400000
    state.nextDueAt = null
    save()
    hideCard()
    closePanel()
    setMode('paused')
    renderBadge()
  }

  function resume() {
    retried = false
    state.pausedUntil = null
    state.nextDueAt = actionNow() + intervalMin() * 60000
    save()
    setMode('sit')
    renderBadge()
  }

  // 离开电脑：小人起身走出画面，回来后重新计时
  function goAway() {
    if (state.away) return
    retried = false
    state.away = true
    state.nextDueAt = null
    save()
    hideCard()
    closePanel()
    setMode('leaving')
    renderBadge()
    setTimeout(function () {
      if (state.away && mode === 'leaving') setMode('away')
    }, 1200)
  }

  function comeBack() {
    if (!state.away) return
    retried = false
    state.away = false
    state.nextDueAt = null
    save()
    closePanel()
    setMode('returning')
    renderBadge()
    setTimeout(function () {
      if (state.away || mode !== 'returning') return
      if (!timerLeader) { setMode('sit'); return }
      settleElapsed(Date.now())
      setMode('sit')
      state.nextDueAt = Date.now() + intervalMin() * 60000
      save(false)
    }, 1200)
  }

  function resetProgress() {
    markDay('workedMs', 'waterMs', 'drinks')
    state.workedMs = 0
    state.drinks = 0
    state.waterMs = 0
    state.fullSince = null
    state.chimeCup = -1
    state.fullRetried = false
  }

  // 点显示器：开机开始一天，或者关机收工
  function togglePc() {
    retried = false
    state.away = false
    if (state.pcOn) {
      state.pcOn = false
      state.offWork = true
      state.nextDueAt = null
      state.pausedUntil = null
      save()
      hideCard()
      closePanel()
      syncPc()
      setMode('off')
      renderStats()
      renderBadge()
      return
    }
    // 开机 = 新的一天：上次是收工状态，就把今天的累积清零
    if (state.offWork) resetProgress()
    state.pcOn = true
    state.offWork = false
    state.nextDueAt = actionNow() + intervalMin() * 60000
    save()
    closePanel()
    syncPc()
    setMode('sit')
    paintCup()
    renderStats()
    renderBadge()
  }

  function startWork(skipSave) {
    localDayReset = false
    if (!state.pcOn) {
      if (state.offWork) resetProgress()
      state.pcOn = true
      state.offWork = false
      state.away = false
      state.nextDueAt = actionNow() + intervalMin() * 60000
    }
    retried = false
    if (!skipSave) save()
    syncPc()
    setMode('sit')
    paintCup()
    renderStats()
    renderBadge()
  }

  function preview() {
    if (miniOn()) return
    state.away = false
    if (!state.pcOn) { state.pcOn = true; state.offWork = false }
    save()
    syncPc()
    showReminder(20 * 1000)
  }

  function timingKey() {
    return String(state.settings.interval)
  }

  function applyForm(values) {
    var before = timingKey()
    var beforeLang = state.settings.lang
    markSettings('lang', 'interval', 'sound', 'waterOn', 'waterGoal', 'showWork')
    state.settings.lang = values.lang === 'zh' || values.lang === 'en' ? values.lang : 'auto'
    state.settings.interval = clampInt(values.interval, 5, 180, 30)
    state.settings.sound = !!values.sound
    state.settings.waterOn = !!values.waterOn
    state.settings.waterGoal = clampInt(values.waterGoal, 1, 20, 8)
    state.settings.showWork = !!values.showWork
    if (timingKey() !== before) {
      retried = false
      state.pausedUntil = null
      state.nextDueAt = state.pcOn ? actionNow() + intervalMin() * 60000 : null
    }
    if (!state.settings.waterOn) state.settings.mini = false
    syncMini()
    if (state.settings.lang !== beforeLang) applyLang()
    save()
    fillForm()
    renderBadge()
  }

  function requestForm() {
    markSettings('lang', 'interval', 'sound', 'waterOn', 'waterGoal', 'showWork')
    dispatch('form', {
      lang: fields.lang.value,
      interval: fields.interval.value,
      sound: fields.sound.checked,
      waterOn: fields.waterOn.checked,
      waterGoal: fields.waterGoal.value,
      showWork: fields.showWork.checked
    })
  }

  function applySetting(key, value) {
    if (key === 'volume') {
      markSettings('volume')
      state.settings.volume = clampInt(value, 0, 100, 70)
      volumeVal.textContent = state.settings.volume + '%'
      fields.volume.value = String(state.settings.volume)
      save()
      return
    }
    if (key === 'scale') setScale(value)
    else if (key === 'font') setFont(value)
  }

  function applyPosition(pos) {
    dirtyPos = true
    state.pos = Object.assign({}, state.pos, pos)
    applyPos()
    save()
  }

  function applyMiniPosition(pos) {
    dirtyPos = true
    state.miniPos = pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)
      ? { left: pos.left, top: pos.top } : null
    positionMiniBar()
    save()
  }

  function requestAck() { dispatch('ack') }
  function requestSnooze() { dispatch('snooze') }
  function requestPause() { dispatch('pause') }
  function requestResume() { dispatch('resume') }
  function requestAway() { dispatch('away') }
  function requestBack() { dispatch('back') }
  function requestPower() {
    if (!state.pcOn && state.offWork) markDay('workedMs', 'waterMs', 'drinks')
    dispatch('power')
  }
  function requestDrink() {
    if (state.settings.waterOn) markDay('waterMs', 'drinks')
    dispatch('drink')
  }
  function requestDrinkTo(i) {
    if (state.settings.waterOn && i >= state.drinks) markDay('waterMs', 'drinks')
    dispatch('drinkTo', i)
  }
  function requestPreview() { dispatch('preview') }

  shadow.getElementById('ack').addEventListener('click', requestAck)
  shadow.getElementById('snooze').addEventListener('click', requestSnooze)
  shadow.getElementById('pauseToday').addEventListener('click', requestPause)

  shadow.getElementById('panelClose').addEventListener('click', closePanel)
  testNow.addEventListener('click', requestPreview)
  resumeBtn.addEventListener('click', requestResume)
  ;[menuBtn, miniGear].forEach(function (button) {
    button.addEventListener('click', function (event) {
      event.stopPropagation()
      if (panel.hidden) openPanel()
      else closePanel()
    })
  })

  miniBtn.addEventListener('click', function (event) {
    event.stopPropagation()
    setMini(true)
  })

  miniRestore.addEventListener('click', function (event) {
    event.stopPropagation()
    setMini(false)
  })

  // 杯排可以拖着走：先按点击处理，移动超过 4px 才算拖动；双击恢复成跟随输入框
  var miniDrag = null
  var miniSuppressClick = 0
  miniBar.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return
    if (event.target.closest('.miniacts')) return
    var rect = miniBar.getBoundingClientRect()
    miniDrag = {
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
      moved: false,
      x: event.clientX,
      y: event.clientY
    }
    miniDrag.id = event.pointerId
  })

  miniBar.addEventListener('pointermove', function (event) {
    if (!miniDrag) return
    if (!miniDrag.moved && Math.abs(event.clientX - miniDrag.x) + Math.abs(event.clientY - miniDrag.y) < 4) return
    if (!miniDrag.moved) {
      // 确认是拖动后才接管指针：按下就 capture 会让杯子收不到 click，点不动水
      try { miniBar.setPointerCapture(miniDrag.id) } catch (err) {}
    }
    miniDrag.moved = true
    miniBar.classList.add('dragging')
    var w = miniBar.offsetWidth || 0
    var h = miniBar.offsetHeight || 0
    var left = Math.max(0, Math.min(event.clientX - miniDrag.dx, Math.max(0, window.innerWidth - w)))
    var top = Math.max(0, Math.min(event.clientY - miniDrag.dy, Math.max(0, window.innerHeight - h)))
    miniBar.style.left = Math.round(left) + 'px'
    miniBar.style.top = Math.round(top) + 'px'
    miniBar.style.right = 'auto'
    miniBar.style.bottom = 'auto'
  })

  miniBar.addEventListener('pointerup', function (event) {
    if (!miniDrag) return
    var moved = miniDrag.moved
    miniDrag = null
    miniBar.classList.remove('dragging')
    try { miniBar.releasePointerCapture(event.pointerId) } catch (err) {}
    if (!moved) return
    miniSuppressClick = Date.now() + 300
    var rect = miniBar.getBoundingClientRect()
    state.miniPos = { left: Math.round(rect.left), top: Math.round(rect.top) }
    dirtyPos = true
    dispatch('miniPos', { pos: state.miniPos })
  })

  miniBar.addEventListener('pointercancel', function () {
    miniDrag = null
    miniBar.classList.remove('dragging')
  })

  miniBar.addEventListener('dblclick', function (event) {
    if (event.target.closest('.miniacts')) return
    dirtyPos = true
    dispatch('miniPos', { pos: null })
  })

  Object.keys(fields).forEach(function (key) {
    if (key === 'scale' || key === 'font' || key === 'volume') return
    fields[key].addEventListener('change', requestForm)
  })

  fields.scale.addEventListener('input', function () {
    markSettings('scale')
    dispatch('settings', { key: 'scale', value: fields.scale.value })
  })

  fields.font.addEventListener('input', function () {
    markSettings('uiFont')
    dispatch('settings', { key: 'font', value: fields.font.value })
  })

  // 音量：拖动时实时保存，松手响一声试听
  fields.volume.addEventListener('input', function () {
    markSettings('volume')
    dispatch('settings', { key: 'volume', value: fields.volume.value })
  })
  fields.volume.addEventListener('change', function () {
    playChime()
  })

  // 滚轮缩放（光标在小人上时），每格 5%
  pet.addEventListener('wheel', function (event) {
    event.preventDefault()
    markSettings('scale')
    dispatch('settings', { key: 'scale', value: scalePercent() + (event.deltaY < 0 ? 5 : -5) })
  }, { passive: false })

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return
    if (!panel.hidden) { closePanel(); return }
    if (!card.hidden) { hideCard(); setMode('sit') }
  })

  // 点面板以外的任何位置都收起面板（点菜单按钮自己会开关，不算「外面」）
  var swallowPetClickUntil = 0
  document.addEventListener('pointerdown', function (event) {
    if (panel.hidden) return
    var path = event.composedPath ? event.composedPath() : []
    if (path.indexOf(panel) >= 0 || path.indexOf(menuBtn) >= 0 || path.indexOf(miniGear) >= 0) return
    // 点在场景上：只收面板，不要顺带触发「离开」
    if (path.indexOf(pet) >= 0) swallowPetClickUntil = Date.now() + 600
    closePanel()
  }, true)

  document.addEventListener('pointerdown', unlockAudio, { once: true, capture: true })

  // 短按离开电脑，超过 4px 才开始拖动。
  var drag = null

  pet.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return
    // 显示器 / 椅子 / 水杯有自己的点击行为，不参与拖动
    if (event.target.closest && event.target.closest('.hit')) return
    var rect = host.getBoundingClientRect()
    drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, moved: false, x: event.clientX, y: event.clientY }
    try { pet.setPointerCapture(event.pointerId) } catch (err) {}
    event.preventDefault()
  })

  pet.addEventListener('pointermove', function (event) {
    if (!drag) return
    if (!drag.moved && Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) < 4) return
    drag.moved = true
    dirtyPos = true
    var vp = viewportSize()
    var size = hostSize()
    var left = Math.max(0, Math.min(event.clientX - drag.dx, Math.max(0, vp.w - size.w)))
    var top = Math.max(0, Math.min(event.clientY - drag.dy, Math.max(0, vp.h - size.h)))
    state.pos.h = null
    state.pos.left = left
    state.pos.v = 'top'
    state.pos.vOff = top
    host.style.left = left + 'px'
    host.style.top = top + 'px'
    host.style.right = 'auto'
    host.style.bottom = 'auto'
  })

  pet.addEventListener('pointerup', function (event) {
    if (!drag) return
    var moved = drag.moved
    drag = null
    try { pet.releasePointerCapture(event.pointerId) } catch (err) {}
    if (!moved) {
      if (Date.now() < swallowPetClickUntil) return
      // 点小人 = 离开电脑（还没开机时先点显示器）
      if (!state.pcOn || state.away) return
      if (!card.hidden) hideCard()
      requestAway()
      return
    }
    snapCheck()
    dispatch('position', state.pos)
  })

  pet.addEventListener('pointercancel', function () { drag = null })

  // 显示器 / 椅子 / 水杯：点它们不触发拖动
  ;[pc, chair, cup].forEach(function (node) {
    node.addEventListener('pointerdown', function (event) { event.stopPropagation() })
  })
  pc.addEventListener('click', function (event) { event.stopPropagation(); requestPower() })
  chair.addEventListener('click', function (event) { event.stopPropagation(); requestBack() })
  cup.addEventListener('click', function (event) { event.stopPropagation(); requestDrink() })
  ;[pc, chair, cup].forEach(function (node) {
    node.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      node.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
  })

  // 页面进入冻结/关闭缓存前结算本地状态并释放计时锁；未水合时 flushState 仍禁止写盘
  window.addEventListener('pagehide', function () {
    pageInactive = true
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null }
    removePresence()
    stopTimer()
  })

  window.addEventListener('pageshow', function () {
    pageInactive = false
    updatePresence()
    acquireTimer()
  })

  // 迷你杯排每秒跟一次：输入框变高、页面滚动都能贴住
  setInterval(function () {
    if (miniBar.hidden) return
    renderMini(Date.now())
    positionMiniBar()
  }, 1000)

  window.addEventListener('scroll', positionMiniBar, true)

  window.addEventListener('resize', function () {
    applyPos()
    positionCard()
    positionPanel()
  })

  if (typeof ResizeObserver === 'function') {
    try {
      var layoutObserver = new ResizeObserver(function () {
        applyPos()
        positionCard()
        positionPanel()
      })
      layoutObserver.observe(host)
      layoutObserver.observe(card)
      layoutObserver.observe(panel)
    } catch (err) {}
  }

  window.addEventListener('storage', function (event) {
    if (event.key === STORAGE_KEY) {
      adoptSnapshot(readSnapshot())
    } else if (event.key === COMMAND_KEY) {
      drainCommands()
    } else if (event.key === OWNER_KEY) {
      if (timerLeader) {
        if (hasWebLocks()) return
        try {
          var owner = JSON.parse(event.newValue)
          if (owner && owner.id !== INSTANCE_ID && owner.expires > Date.now()) timerLeader = false
        } catch (err) {}
      } else acquireTimer()
    } else if (event.key === PRESENCE_KEY && !timerLeader) {
      acquireTimer()
    }
  })

  document.addEventListener('visibilitychange', function () {
    updatePresence()
    if (document.hidden) {
      tick()
      if (timerLeader && hasVisiblePeer()) stopTimer()
    } else {
      if (!timerLeader) tick()
      acquireTimer()
    }
  })

  // 窗口从最小化恢复时 visibilitychange 不一定触发，聚焦也补一次
  window.addEventListener('focus', function () { tick() })

  // 开发用接口：预览页/对比页可以直接驱动状态（生产环境也留着，无副作用）
  window.__dshStandReminder = {
    preview: requestPreview,
    drink: requestDrink,
    drinkTo: requestDrinkTo,
    goAway: requestAway,
    comeBack: requestBack,
    setMode: setMode,
    togglePc: requestPower,
    setMini: setMini,
    ack: requestAck,
    snooze: requestSnooze,
    pauseToday: requestPause,
    resume: requestResume,
    debug: function () {
      return {
        hydrated: hydrated,
        hydrateFailed: hydrateFailed,
        timerLeader: timerLeader,
        timerAcquiring: timerAcquiring,
        revision: revision,
        pos: JSON.parse(JSON.stringify(state.pos)),
        miniPos: state.miniPos,
        hostLeft: host.style.left,
        hostTop: host.style.top
      }
    },
    get state() { return state },
    get mode() { return host.getAttribute('data-mode') }
  }

  var mounted = false
  var initial = null
  var initialAt = 0

  function finishMount() {
    if (mounted) return
    mounted = true
    if (!initial) {
      initialAt = lastTick
      initial = hostState()
    }
    if (!hydrateBase) {
      hydrateBase = hydrationBaseState()
      hydrateBaseAt = initialAt
    }
    updatePresence()
    hydrate(0, initial, initialAt)
    acquireTimer()
    if (timerLeader && !readSnapshot()) save(false)
    setInterval(tick, TICK_MS)
    setInterval(maintainTimer, 2000)
    window.dispatchEvent(new Event('dsh-stand-reminder-ready'))
  }

  load()
  mount()
  if (host.isConnected) finishMount()
  else {
    var readyObserver = typeof MutationObserver === 'function' ? new MutationObserver(function () {
      if (!host.isConnected) return
      readyObserver.disconnect()
      finishMount()
    }) : null
    if (readyObserver) readyObserver.observe(document.documentElement, { childList: true, subtree: true })
    else setTimeout(function () { if (host.isConnected) finishMount() }, 300)
  }
})()


const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Readable } = require('node:stream')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

function call(handler, method, body = '') {
  return new Promise((resolve, reject) => {
    const req = Readable.from(Array.isArray(body) ? body : [Buffer.from(body)])
    req.method = method
    let bodyEvents = 0
    const on = req.on.bind(req)
    req.on = (event, listener) => {
      if (event === 'data' || event === 'end') bodyEvents++
      return on(event, listener)
    }
    const res = { status: 0, headers: {}, body: '', bodyEvents: 0 }
    res.writeHead = (status, headers) => { res.status = status; Object.assign(res.headers, headers) }
    res.end = (chunk) => { res.body = chunk ? chunk.toString() : ''; res.bodyEvents = bodyEvents; res.request = req; resolve(res) }
    try { handler(req, res) } catch (err) { reject(err) }
  })
}

const check = (label, ok) => { assert.ok(ok, label); console.log('PASS  ' + label) }

test('宿主注入、状态读写、HTTP边界和资源释放', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsr-state-'))
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmpHome
  try {
    const stateFile = path.join(tmpHome, 'dsh-stand-reminder.json')
    const plugin = (await import(pathToFileURL(path.join(__dirname, '..', 'lib', 'index.js')).href)).default
    const routes = new Map()
    let inject
    let cleanup
    let disposed = 0
    let decision
    let verifyCalls = 0
    let verifiedRequest
    const connection = {
      requestRejection(req) {
        verifyCalls++
        verifiedRequest = req
        return decision
      },
    }
    plugin.apply({
      on: (name, fn) => { inject = fn; return () => { disposed++ } },
      effect: (fn) => { cleanup = fn() },
      inject: (deps, cb) => {
        assert.ok(deps.includes('connection'))
        cb({ connection, webServer: { register: (route) => {
          routes.set(route.path, route.handler)
          return () => { disposed++ }
        } } })
      },
    })
    const rows = []
    inject(rows)
    inject(rows)
    check('脚本注入不重复且不阻塞宿主启动', rows.length === 1 && rows[0].kind === 'script' && rows[0].text.includes('s.onerror'))
    const handler = routes.get('/dsh-stand-reminder/state')
    check('注册了 state 路由', typeof handler === 'function')

    const methods = ['GET', 'HEAD', 'PUT', 'POST', 'DELETE']
    const originalRead = fs.readFileSync
    let stateReads = 0
    fs.readFileSync = function (file, ...args) {
      if (path.resolve(String(file)) === path.resolve(stateFile)) stateReads++
      return originalRead.call(this, file, ...args)
    }
    try {
      for (const status of [401, 403]) {
        decision = status
        for (const method of methods) {
          const beforeCalls = verifyCalls
          const rejected = await call(handler, method, '{"settings":{}}')
          check(`${method} 认证拒绝 ${status} 时不读正文或磁盘`, rejected.status === status &&
            rejected.bodyEvents === 0 && stateReads === 0 && verifyCalls === beforeCalls + 1 &&
            verifiedRequest === rejected.request && !fs.existsSync(stateFile))
        }
      }
      decision = undefined
      const admitted = await call(handler, 'GET')
      check('认证通过后 GET 才访问磁盘', admitted.status === 204 && stateReads === 1)
    } finally {
      fs.readFileSync = originalRead
    }

    const empty = await call(handler, 'GET')
    check('空状态返回 204', empty.status === 204)

    const payload = JSON.stringify({ settings: { scale: 1.4, waterGoal: 10, label: '中文' }, pos: { h: 'left', hOff: 0, v: 'bottom', vOff: 120, flip: true } })
    const bytes = Buffer.from(payload)
    const put = await call(handler, 'PUT', [bytes.subarray(0, 67), bytes.subarray(67)])
    check('分块 PUT 返回 200 并落盘', put.status === 200 && put.body.includes('ok') && fs.existsSync(stateFile))
    const got = await call(handler, 'GET')
    check('GET 数据往返一致', got.status === 200)
    assert.deepEqual(JSON.parse(got.body), JSON.parse(payload))
    check('Content-Length 按UTF-8字节数计算', Number(got.headers['Content-Length']) === Buffer.byteLength(got.body))
    const head = await call(handler, 'HEAD')
    check('状态 HEAD 返回相同长度但不发送正文', head.status === 200 && head.body === '' && head.headers['Content-Length'] === got.headers['Content-Length'])
    const post = await call(handler, 'POST', payload)
    check('POST 也支持保存', post.status === 200)

    for (const body of ['{oops', 'null', '[]', '42', '"text"']) {
      check('拒绝无效状态 ' + body, (await call(handler, 'PUT', body)).status === 400)
    }
    const large = await call(handler, 'PUT', 'x'.repeat(256 * 1024 + 1))
    check('超限状态返回 413', large.status === 413)
    check('失败写入不破坏已有存档', JSON.parse((await call(handler, 'GET')).body).settings.waterGoal === 10)
    const del = await call(handler, 'DELETE')
    check('非法方法返回 405 且声明允许的方法', del.status === 405 && del.headers.Allow.includes('PUT'))

    const verifier = connection.requestRejection
    let stateReadsDuringFailure = 0
    fs.readFileSync = function (file, ...args) {
      if (path.resolve(String(file)) === path.resolve(stateFile)) stateReadsDuringFailure++
      return originalRead.call(this, file, ...args)
    }
    try {
      const failures = [
        ['缺少 connection', undefined],
        ['缺少 requestRejection', null],
        ['验证器抛异常', () => { throw new Error('verifier failed') }],
        ['验证器返回非法决定', () => 200],
      ]
      for (const [label, value] of failures) {
        connection.requestRejection = value
        for (const method of methods) {
          const failed = await call(handler, method, '{"settings":{}}')
          check(`${label} 时 ${method} fail closed`, failed.status === 503 &&
            failed.bodyEvents === 0 && stateReadsDuringFailure === 0)
        }
      }
    } finally {
      connection.requestRejection = verifier
      fs.readFileSync = originalRead
    }

    const missingRoutes = new Map()
    plugin.apply({
      on: () => () => {},
      effect: (fn) => { fn() },
      inject: (deps, cb) => cb({ webServer: { register: (route) => {
        missingRoutes.set(route.path, route.handler)
        return () => {}
      } } }),
    })
    const unavailable = await call(missingRoutes.get('/dsh-stand-reminder/state'), 'GET')
    check('整个 connection 服务缺失时 fail closed', unavailable.status === 503)

    fs.mkdirSync(stateFile + '.tmp')
    const failedWrite = await call(handler, 'PUT', payload)
    check('磁盘写入失败返回 500 而非输入错误 400', failedWrite.status === 500)
    assert.deepEqual(JSON.parse((await call(handler, 'GET')).body), JSON.parse(payload))

    const asset = routes.get('/dsh-stand-reminder/client.js')
    const page = await call(asset, 'GET')
    check('前端资源 GET 正常', page.status === 200 && page.body.includes('__dshStandReminder'))
    const assetHead = await call(asset, 'HEAD')
    check('前端资源 HEAD 无正文', assetHead.status === 200 && assetHead.body === '' && assetHead.headers['Content-Length'] === page.headers['Content-Length'])
    check('静态资源拒绝 PUT', (await call(asset, 'PUT', '')).status === 405)
    cleanup()
    check('卸载释放全部注册项', disposed === 3)
  } finally {
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
    fs.rmSync(tmpHome, { recursive: true, force: true })
  }
})

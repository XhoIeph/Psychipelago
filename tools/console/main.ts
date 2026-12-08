/**
 * Local data console (M1): serves a dependency-free UI and drives the 8-step pipeline.
 * Binds loopback only; the Amap key is never returned in full.
 */
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { PROJECT_ROOT, gitInfo, keyConfigured, getAmapKey, maskKey } from './config.ts'
import { buildSteps, startRun } from './pipeline.ts'
import type { RunnerHandle, StepId } from './pipeline.ts'
import { RunStore } from './runs.ts'
import type { RunEvent, RunRecord } from './runs.ts'
import { ENTITY_TYPES, entityLabel, getEntity, insertOptions, missingDoctorCards, overridePath, reportsForDoctor, revertOverride, saveEntityOverride, saveInsert, saveRemove, searchEntities } from './entities.ts'
import type { EntityType, InsertValues, OverrideValues } from './entities.ts'
import { readSiteTokens } from './tokens.ts'
import { parseWorkbook } from './workbook.ts'
import { applyWorkbookDecisions, reviewWorkbook, type ReviewEntry } from './workbook-review.ts'
import type { SourceDocument } from '../../scripts/import-kdocs.ts'
import { SOURCE_CAPTURE } from '../../scripts/import-kdocs.ts'
import { readJson, writeJson } from '../../scripts/lib/paths.ts'
import type { Report } from '../../lib/schema.ts'
import {
  assertCandidate,
  assertManualPickAllowed,
  candidateViews,
  findLocationUse,
  hospitalAutoLocated,
  readHospitalLocation,
  readManualEntry,
} from './geo.ts'

const HOST = '127.0.0.1'
const PORT = Number(process.env.TC_CONSOLE_PORT ?? '4870')
const UI_DIR = resolve(PROJECT_ROOT, 'tools/console/ui')
const store = new RunStore(PROJECT_ROOT, 20)
store.markInterrupted()
let pendingImport: { id: string; document: SourceDocument; entries: ReviewEntry[] } | null = null
const subscribers = new Map<string, Set<ServerResponse>>()
let current: RunnerHandle | null = null

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = `${JSON.stringify(body)}\n`
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(payload)
}

function broadcast(run: RunRecord, event: RunEvent): void {
  const listeners = subscribers.get(run.id)
  if (!listeners) return
  const payload = `data: ${JSON.stringify({ ...event, runId: run.id })}\n\n`
  for (const res of listeners) res.write(payload)
}

function subscribe(runId: string, res: ServerResponse): void {
  const listeners = subscribers.get(runId) ?? new Set<ServerResponse>()
  listeners.add(res)
  subscribers.set(runId, listeners)
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000)
  res.on('close', () => {
    clearInterval(heartbeat)
    listeners.delete(res)
    if (listeners.size === 0) subscribers.delete(runId)
  })
}

async function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('请求体过大')
    chunks.push(chunk as Buffer)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

async function readWorkbookBody(req: IncomingMessage): Promise<Buffer> {
  const limit = 25 * 1024 * 1024
  const length = Number(req.headers['content-length'] ?? 0)
  if (length > limit) throw new Error('工作簿超过本地预览上限')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('工作簿超过本地预览上限')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

function isLocalUiRequest(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  return req.headers.host === `${HOST}:${PORT}` && (!origin || origin === `http://${HOST}:${PORT}`)
}

function runDataCheck(full = true): { ok: boolean; message: string; tail: string } {
  // 保存闸门要拦住「保存成功、CI 红」这一串：data:validate 只看 schema 与引用完整性，
  // 不看仓库自带测试；而测试里有派生不变量（比如已发布线索数与地图坐标数必须同源），
  // 撤下一条线索就会被它抓到。所以校验之后必须跑全量测试，不能只跑 data-source。
  const check = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm run data:validate'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    timeout: 180_000,
  })
  const checkOutput = `${check.stdout ?? ''}\n${check.stderr ?? ''}`.trim()
  if (check.status !== 0) {
    return {
      ok: false,
      message: `这次编辑没有生效：保存后数据校验未通过，${firstFailure(checkOutput).slice(0, 220)}`,
      tail: checkOutput.slice(-4000),
    }
  }

  if (!full) return { ok: true, message: '已写入本机定位并烘焙，数据校验通过。', tail: '' }

  const tests = spawnSync('cmd.exe', ['/d', '/s', '/c', 'node --test tests/*.test.mjs'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    timeout: 300_000,
  })
  const testOutput = `${tests.stdout ?? ''}\n${tests.stderr ?? ''}`.trim()
  if (tests.status !== 0) {
    // 给用户看的第一句必须是人话：断言堆栈只留在折叠的「完整日志」里。
    return {
      ok: false,
      message: '这条改动会让数据自相矛盾，已撤回，你的数据没变。',
      tail: testOutput.slice(-4000),
    }
  }
  return { ok: true, message: '已保存并烘焙，数据校验与仓库测试均通过。', tail: '' }
}

function firstFailure(output: string): string {
  const lines = output.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean)
  return lines.find((line) => /AssertionError|not ok|Error:|失败|缺少|重复/u.test(line)) ?? lines.slice(-3).join(' ')
}

/**
 * 保存后随结果带出的提示，不阻断保存：线索点到的医生名在同院没有卡，
 * 详情页里点不开这个人，下一次 CI 会红，这里先说清楚。
 */
function saveWarnings(entity: EntityType, id: string): string[] {
  if (entity !== 'reports') return []
  const missing = missingDoctorCards(PROJECT_ROOT, id)
  return missing.map((name) => `「${name}」在这家医院还没有医生卡，这条线索暂时点不开；需要同院建一张这个医生名的卡。`)
}

function runBake(): { ok: boolean; message: string; tail: string } {
  // 覆盖层只是中间产物：curated 由 import-kdocs 烘焙。烘焙不跑，界面会显示「已保存」
  // 但数据没落地，这是最坏的结果，所以每次写入覆盖层后都先烘焙、再校验。
  const result = spawnSync('node', ['scripts/import-kdocs.ts'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    timeout: 240_000,
  })
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
  if (result.status === 0) return { ok: true, message: '', tail: '' }
  const lines = output.split(/\r?\n/u).map((line) => line.trim())
  // 第一行命中 /Error/ 的很可能是被抛出的源码行（`throw new Error(...)`），
  // 真正可读的是后面那段 `Error: …` 及它带出的明细，取到栈帧之前为止。
  const errorAt = lines.findIndex((line) => /^[A-Za-z]*Error: /u.test(line))
  let failure = ''
  if (errorAt >= 0) {
    const parts: string[] = []
    for (let index = errorAt; index < lines.length; index += 1) {
      const line = lines[index]
      if (index > errorAt && /^at\s/u.test(line)) break
      if (line) parts.push(line.replace(/^[A-Za-z]*Error:\s*/u, ''))
    }
    failure = parts.join(' ')
  } else {
    failure = lines.map((line) => line.trim()).filter(Boolean).find((line) => /失败|ENOENT/u.test(line)) ?? lines.slice(-2).join(' ')
  }
  return {
    ok: false,
    message: `烘焙失败：覆盖层已写入，但数据没有落地（scripts/import-kdocs.ts 退出码 ${result.status ?? 'null'}，${failure.slice(0, 400)}）`,
    tail: output.slice(-4000),
  }
}

function reBakeAfterRollback(message: string): string {
  // 回滚覆盖层后 curated 里可能还留着上一次烘焙的结果，必须再烘一次才对得上盘面。
  const bake = runBake()
  if (bake.ok) return message
  return `${message}；回滚后再次烘焙也失败：${bake.tail.split(/\r?\n/u)[0] ?? ''}`
}

function staticFile(name: string): { type: string; body: Buffer } | null {  const files: Record<string, string> = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/app.js': 'app.js',
    '/style.css': 'style.css',
    '/workbook.css': 'workbook.css',
  }
  const file = files[name]
  if (!file) return null
  const path = resolve(UI_DIR, file)
  if (!existsSync(path)) return null
  const type = file.endsWith('.html')
    ? 'text/html; charset=utf-8'
    : file.endsWith('.js')
      ? 'text/javascript; charset=utf-8'
      : 'text/css; charset=utf-8'
  return { type, body: readFileSync(path) }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`)
  const path = url.pathname

  if (req.method === 'GET' && path === '/api/status') {
    const last = store.list()[0] ?? null
    json(res, 200, {
      running: current !== null,
      runId: current?.run.id ?? null,
      git: gitInfo(PROJECT_ROOT),
      hasKey: keyConfigured(PROJECT_ROOT),
      maskedKey: maskKey(getAmapKey(PROJECT_ROOT)),
      lastRun: last,
      port: PORT,
    })
    return
  }

  if (req.method === 'POST' && path === '/api/import/review') {
    if (!isLocalUiRequest(req)) {
      json(res, 403, { error: '只接受本机控制台请求' })
      return
    }
    if (!req.headers['content-type']?.includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) {
      json(res, 415, { error: '请选择 xlsx 工作簿' })
      return
    }
    try {
      const parsed = await parseWorkbook(await readWorkbookBody(req))
      const reports = readJson<{ items: Report[] }>(resolve(PROJECT_ROOT, 'data/curated/reports.json')).items
      const entries = reviewWorkbook(parsed.document, reports, parsed.consideredRows)
      const id = randomUUID()
      pendingImport = { id, document: parsed.document, entries }
      const counts = entries.reduce<Record<string, number>>((result, entry) => {
        result[entry.kind] = (result[entry.kind] ?? 0) + 1
        if (entry.needsPrivacyReview) result.privacyReview = (result.privacyReview ?? 0) + 1
        return result
      }, {})
      json(res, 200, { id, counts, entries })
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '工作簿无法读取' })
    }
    return
  }

  if (req.method === 'POST' && path === '/api/import/apply') {
    if (!isLocalUiRequest(req)) {
      json(res, 403, { error: '只接受本机控制台请求' })
      return
    }
    let body: Record<string, unknown>
    try {
      body = await readBody(req, 10 * 1024 * 1024)
    } catch {
      json(res, 400, { error: '审核数据无效' })
      return
    }
    if (!pendingImport || body.id !== pendingImport.id || !Array.isArray(body.decisions)) {
      json(res, 409, { error: '本地审核已过期，请重新预览工作簿' })
      return
    }
    const decisions = body.decisions.filter((raw): raw is { id: string; include: boolean; reviewed: boolean; comments: string[] } =>
      !!raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).id === 'string' &&
      typeof (raw as Record<string, unknown>).include === 'boolean' && typeof (raw as Record<string, unknown>).reviewed === 'boolean' &&
      Array.isArray((raw as Record<string, unknown>).comments),
    )
    const deletions = Array.isArray(body.deletions) ? body.deletions.filter((raw): raw is { id: string; targetId: string } =>
      !!raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).id === 'string' && typeof (raw as Record<string, unknown>).targetId === 'string',
    ) : []
    let document: SourceDocument
    try {
      // The active source contract excludes the two reference sheets from import; deletion-sheet rows are reference-only too.
      document = applyWorkbookDecisions(pendingImport.document, pendingImport.entries, decisions, deletions, { ignoreDeletions: true })
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '审核数据无效' })
      return
    }
    writeJson(resolve(PROJECT_ROOT, SOURCE_CAPTURE), document)
    pendingImport = null
    json(res, 200, { applied: true, message: '本机审核结果已写入忽略目录；运行数据管线后再检查定位和校验。' })
    return
  }

  if (req.method === 'GET' && path === '/api/pipeline') {
    json(res, 200, {
      steps: buildSteps({ includeUiTests: false }).map((step) => ({ id: step.id, title: step.title, note: step.note })),
      port: PORT,
    })
    return
  }

  if (req.method === 'GET' && path === '/api/runs') {
    json(res, 200, { runs: store.list() })
    return
  }

  const runMatch = /^\/api\/runs\/([^/]+)$/.exec(path)
  if (req.method === 'GET' && runMatch) {
    const runId = decodeURIComponent(runMatch[1])
    const run = store.get(runId)
    if (!run) {
      json(res, 404, { error: '运行记录不存在' })
      return
    }
    json(res, 200, { run })
    return
  }

  const logMatch = /^\/api\/runs\/([^/]+)\/log$/.exec(path)
  if (req.method === 'GET' && logMatch) {
    const runId = decodeURIComponent(logMatch[1])
    const stepId = url.searchParams.get('step') ?? ''
    if (!store.get(runId)) {
      json(res, 404, { error: '运行记录不存在' })
      return
    }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    res.end(store.log(runId, stepId))
    return
  }

  const eventsMatch = /^\/api\/runs\/([^/]+)\/events$/.exec(path)
  if (req.method === 'GET' && eventsMatch) {
    const runId = decodeURIComponent(eventsMatch[1])
    if (!store.get(runId)) {
      json(res, 404, { error: '运行记录不存在' })
      return
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    })
    for (const event of store.events(runId)) res.write(`data: ${JSON.stringify({ ...event, runId })}\n\n`)
    subscribe(runId, res)
    return
  }

  if (req.method === 'POST' && path === '/api/runs') {
    if (current) {
      json(res, 409, { error: '已有任务在运行', runId: current.run.id })
      return
    }
    let body: Record<string, unknown>
    try {
      body = await readBody(req)
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '请求体解析失败' })
      return
    }
    const fromStep = typeof body.fromStep === 'string' ? (body.fromStep as StepId) : null
    try {
      const handle = startRun({
        root: PROJECT_ROOT,
        store,
        options: { includeUiTests: body.includeUiTests === true },
        fromStep,
        onEvent: broadcast,
      })
      current = handle
      void handle.done.finally(() => {
        current = null
        store.prune()
      })
      json(res, 202, { run: handle.run })
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '无法启动' })
    }
    return
  }

  const cancelMatch = /^\/api\/runs\/([^/]+)\/cancel$/.exec(path)
  if (req.method === 'POST' && cancelMatch) {
    const runId = decodeURIComponent(cancelMatch[1])
    if (!current || current.run.id !== runId) {
      json(res, 409, { error: '该运行不在执行中' })
      return
    }
    current.cancel()
    json(res, 202, { cancelling: true })
    return
  }

  if (req.method === 'GET' && path === '/tokens.css') {
    try {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-store' })
      res.end(readSiteTokens(PROJECT_ROOT))
    } catch (error) {
      json(res, 500, { error: error instanceof Error ? error.message : '读取站点样式失败' })
    }
    return
  }

  if (req.method === 'GET' && path === '/api/insert-options') {
    json(res, 200, insertOptions(PROJECT_ROOT))
    return
  }

  if (req.method === 'GET' && path === '/api/entities') {
    const type = url.searchParams.get('type') ?? 'reports'
    if (!ENTITY_TYPES.includes(type as EntityType)) {
      json(res, 400, { error: '未知条目类型' })
      return
    }
    const entity = type as EntityType
    json(res, 200, {
      entity,
      label: entityLabel(entity),
      items: searchEntities(PROJECT_ROOT, entity, url.searchParams.get('q') ?? ''),
    })
    return
  }

  const entityMatch = /^\/api\/entities\/([^/]+)\/([^/]+)$/.exec(path)
  if (req.method === 'GET' && entityMatch) {
    const type = decodeURIComponent(entityMatch[1])
    const id = decodeURIComponent(entityMatch[2])
    if (!ENTITY_TYPES.includes(type as EntityType)) {
      json(res, 400, { error: '未知条目类型' })
      return
    }
    try {
      const detail = getEntity(PROJECT_ROOT, type as EntityType, id)
      if (!detail) {
        json(res, 404, { error: '条目不存在' })
        return
      }
      json(res, 200, detail)
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '读取条目失败' })
    }
    return
  }

  const geoMatch = /^\/api\/hospitals\/([^/]+)\/location(?:-(query|pick))?$/.exec(path)
  if (geoMatch) {
    const hospitalId = decodeURIComponent(geoMatch[1])
    const action = geoMatch[2]

    // 同一坐标可能已属于别家机构：只提示「谁占了」，不替人拦截。
    const usedBy = (location?: string): string | null =>
      findLocationUse(PROJECT_ROOT, hospitalId, location)?.name ?? null

    if (req.method === 'GET' && !action) {
      const entry = readManualEntry(PROJECT_ROOT, hospitalId)
      const autoLocated = hospitalAutoLocated(PROJECT_ROOT, hospitalId)
      const current = readHospitalLocation(PROJECT_ROOT, hospitalId)
      json(res, 200, {
        autoLocated,
        // 三个来源：geocoded 保护；province-centroid 是省级近似位置，允许重选；manual 可重选。
        source: current.source,
        approximate: current.source === 'province-centroid',
        coordinates: current.coordinates,
        entry: entry ? { status: entry.status, query: entry.query, chosen: entry.chosen ?? null, picked: entry.picked ?? null } : null,
        candidates: autoLocated ? [] : candidateViews(entry, usedBy),
      })
      return
    }

    if (req.method === 'POST' && action) {
      let body: Record<string, unknown> = {}
      try {
        body = await readBody(req)
      } catch (error) {
        json(res, 400, { error: error instanceof Error ? error.message : '请求体解析失败' })
        return
      }

      if (action === 'query') {
        try {
          assertManualPickAllowed(PROJECT_ROOT, hospitalId)
        } catch (error) {
          json(res, 409, { error: error instanceof Error ? error.message : '该机构已有自动定位' })
          return
        }
        // 查询本身也走命令行：候选清单与落盘格式必须和 --query 完全一致，页面不另写一套。
        const result = spawnSync('node', ['scripts/geocode-hospitals.ts', '--query', hospitalId], {
          cwd: PROJECT_ROOT,
          encoding: 'utf8',
          timeout: 90_000,
        })
        const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
        if (result.status !== 0) {
          json(res, 400, { error: `查询失败：${firstFailure(output).slice(0, 220)}`, tail: output.slice(-4000) })
          return
        }
        const entry = readManualEntry(PROJECT_ROOT, hospitalId)
        json(res, 200, {
          candidates: candidateViews(entry, usedBy),
          query: entry?.query ?? null,
          log: output.slice(-4000),
        })
        return
      }

      const poiId = typeof body.poiId === 'string' ? body.poiId.trim() : ''
      try {
        assertManualPickAllowed(PROJECT_ROOT, hospitalId)
        assertCandidate(readManualEntry(PROJECT_ROOT, hospitalId), poiId)
      } catch (error) {
        json(res, 400, { error: error instanceof Error ? error.message : '候选无效' })
        return
      }
      const result = spawnSync('node', ['scripts/geocode-hospitals.ts', '--pick', hospitalId, poiId], {
        cwd: PROJECT_ROOT,
        encoding: 'utf8',
        timeout: 90_000,
      })
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
      if (result.status !== 0) {
        json(res, 400, { error: `写入定位失败：${firstFailure(output).slice(0, 220)}`, tail: output.slice(-4000) })
        return
      }
      const entry = readManualEntry(PROJECT_ROOT, hospitalId)
      // 选完必须烘焙：只写 amap-manual.json 的话，curated 里的坐标不会变，
      // 用户看到「已写入」但地图与卡片还是旧的——这正是上一轮要修的那类静默失败。
      const bake = runBake()
      if (!bake.ok) {
        json(res, 409, {
          error: bake.message,
          tail: bake.tail,
          chosen: entry?.chosen ?? null,
          picked: entry?.picked ?? null,
          usedBy: usedBy(entry?.chosen?.location),
          file: 'data/evidence/locations/amap-manual.json',
          log: output.slice(-4000),
        })
        return
      }
      const check = runDataCheck(false)
      if (!check.ok) {
        json(res, 409, {
          error: check.message,
          tail: check.tail,
          chosen: entry?.chosen ?? null,
          picked: entry?.picked ?? null,
          usedBy: usedBy(entry?.chosen?.location),
          file: 'data/evidence/locations/amap-manual.json',
          log: output.slice(-4000),
        })
        return
      }
      json(res, 200, {
        chosen: entry?.chosen ?? null,
        picked: entry?.picked ?? null,
        usedBy: usedBy(entry?.chosen?.location),
        file: 'data/evidence/locations/amap-manual.json',
        message: check.message,
        log: output.slice(-4000),
      })
      return
    }
  }

  if (req.method === 'POST' && path === '/api/overrides') {
    let body: Record<string, unknown>
    try {
      body = await readBody(req)
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '请求体解析失败' })
      return
    }
    const type = body.entity
    const id = body.id
    const patch = body.patch
    if (typeof type !== 'string' || !ENTITY_TYPES.includes(type as EntityType) || typeof id !== 'string') {
      json(res, 400, { error: '缺少条目类型或 id' })
      return
    }
    if (body.kind === 'remove') {
      const removeEntity = type as EntityType
      const reason = typeof body.reason === 'string' ? body.reason : ''
      try {
        const removed = saveRemove(PROJECT_ROOT, removeEntity, id, { reason })
        const bake = runBake()
        if (!bake.ok) {
          rmSync(resolve(PROJECT_ROOT, removed.path), { force: true })
          json(res, 409, { error: reBakeAfterRollback(bake.message), tail: bake.tail, diff: [], check: { ...bake } })
          return
        }
        const check = body.check === false ? null : runDataCheck()
        if (check && !check.ok) {
          rmSync(resolve(PROJECT_ROOT, removed.path), { force: true })
          const message = reBakeAfterRollback(check.message)
          json(res, 409, { error: message, diff: [], check: { ...check, message } })
          return
        }
        json(res, 200, { ...removed, diff: [], check })
      } catch (error) {
        json(res, 400, { error: error instanceof Error ? error.message : '删除失败' })
      }
      return
    }
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      json(res, 400, { error: '缺少字段 patch' })
      return
    }
    const clean: InsertValues = {}
    for (const [field, value] of Object.entries(patch as Record<string, unknown>)) {
      if (typeof value === 'string') {
        clean[field] = value
        continue
      }
      // 病症这类多值字段按数组传；其余字段仍旧只收字符串。
      if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
        clean[field] = value as string[]
        continue
      }
      json(res, 400, { error: `字段 ${field} 必须是字符串或字符串数组` })
      return
    }
    if (Object.keys(clean).length === 0) {
      json(res, 400, { error: '没有要保存的字段' })
      return
    }
    const entity = type as EntityType
    const reason = typeof body.reason === 'string' ? body.reason : ''
    if (body.kind === 'insert') {
      const provenanceRaw = body.provenance
      const provenanceRecord =
        provenanceRaw && typeof provenanceRaw === 'object' && !Array.isArray(provenanceRaw)
          ? (provenanceRaw as Record<string, unknown>)
          : {}
      const provenance = {
        sourceUrl: typeof provenanceRecord.sourceUrl === 'string' ? provenanceRecord.sourceUrl : undefined,
        quote: typeof provenanceRecord.quote === 'string' ? provenanceRecord.quote : undefined,
      }
      // 只有线索必须有出处：医院和医生在 schema 里没有 source_url，硬要一份反而是造假凭据。
      if (entity === 'reports' && !provenance.sourceUrl?.trim() && !provenance.quote?.trim()) {
        json(res, 400, { error: '新建线索必须填写出处：来源链接或原文引用至少一项' })
        return
      }
      try {
        const savedInsert = saveInsert(PROJECT_ROOT, entity, id, clean, provenance, { reason })
        const bake = runBake()
        if (!bake.ok) {
          rmSync(resolve(PROJECT_ROOT, savedInsert.path), { force: true })
          json(res, 409, {
            error: reBakeAfterRollback(bake.message),
            tail: bake.tail,
            diff: savedInsert.diff,
            cascade: [],
            check: { ...bake },
          })
          return
        }
        if (body.check === false) {
          json(res, 200, { ...savedInsert, cascade: [], check: null, warnings: saveWarnings(entity, id) })
          return
        }
        const check = runDataCheck()
        if (!check.ok) {
          rmSync(resolve(PROJECT_ROOT, savedInsert.path), { force: true })
          const message = reBakeAfterRollback(check.message)
          json(res, 409, { error: message, diff: savedInsert.diff, cascade: [], check: { ...check, message } })
          return
        }
        json(res, 200, { ...savedInsert, cascade: [], check, warnings: saveWarnings(entity, id) })
      } catch (error) {
        json(res, 400, { error: error instanceof Error ? error.message : '新建失败' })
      }
      return
    }
    // 编辑已有条目只接受标量；多值字段（病症）只在新增时出现。
    const scalar: OverrideValues = {}
    for (const [field, value] of Object.entries(clean)) {
      if (Array.isArray(value)) {
        json(res, 400, { error: `字段 ${field} 不支持多值` })
        return
      }
      scalar[field] = value
    }
    const targets: Array<{ entity: EntityType; id: string }> = [{ entity, id }]
    if (entity === 'doctors') {
      const detail = getEntity(PROJECT_ROOT, 'doctors', id)
      const currentName = detail?.fields.find((field) => field.name === 'name')?.value.trim() ?? ''
      if (currentName) {
        for (const reportId of reportsForDoctor(PROJECT_ROOT, currentName)) {
          targets.push({ entity: 'reports', id: reportId })
        }
      }
    }
    const snapshot = new Map<string, string | null>()
    for (const target of targets) {
      try {
        const path = overridePath(PROJECT_ROOT, target.entity, target.id)
        snapshot.set(path, existsSync(path) ? readFileSync(path, 'utf8') : null)
      } catch {
        // Illegal ids are rejected by the save call below; nothing to snapshot.
      }
    }
    const restoreSnapshot = (): void => {
      for (const [path, content] of snapshot) {
        if (content === null) {
          if (existsSync(path)) rmSync(path, { force: true })
        } else {
          writeFileSync(path, content, 'utf8')
        }
      }
    }
    try {
      const saved = saveEntityOverride(PROJECT_ROOT, entity, id, scalar, { reason })
      const bake = runBake()
      if (!bake.ok) {
        restoreSnapshot()
        json(res, 409, {
          error: reBakeAfterRollback(bake.message),
          tail: bake.tail,
          diff: saved.diff,
          cascade: saved.cascade,
          check: { ...bake },
        })
        return
      }
      if (body.check === false) {
        json(res, 200, { ...saved, check: null, warnings: saveWarnings(entity, id) })
        return
      }
      const check = runDataCheck()
      if (!check.ok) {
        restoreSnapshot()
        const message = reBakeAfterRollback(check.message)
        json(res, 409, { error: message, diff: saved.diff, cascade: saved.cascade, check: { ...check, message } })
        return
      }
      json(res, 200, { ...saved, check, warnings: saveWarnings(entity, id) })
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '保存失败' })
    }
    return
  }

  const revertMatch = /^\/api\/overrides\/([^/]+)\/([^/]+)$/.exec(path)
  if (req.method === 'DELETE' && revertMatch) {
    const type = decodeURIComponent(revertMatch[1])
    const id = decodeURIComponent(revertMatch[2])
    if (!ENTITY_TYPES.includes(type as EntityType)) {
      json(res, 400, { error: '未知条目类型' })
      return
    }
    try {
      const path = overridePath(PROJECT_ROOT, type as EntityType, id)
      if (!existsSync(path)) {
        json(res, 404, { error: '这条记录没有覆盖层，无需还原' })
        return
      }
      const backup = readFileSync(path, 'utf8')
      const result = revertOverride(PROJECT_ROOT, type as EntityType, id)
      const bake = runBake()
      if (!bake.ok) {
        writeFileSync(path, backup, 'utf8')
        json(res, 409, { error: reBakeAfterRollback(bake.message), tail: bake.tail, check: { ...bake } })
        return
      }
      json(res, 200, result)
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : '还原失败' })
    }
    return
  }

  if (req.method === 'GET') {
    const asset = staticFile(path)
    if (asset) {
      res.writeHead(200, { 'content-type': asset.type, 'cache-control': 'no-store' })
      res.end(asset.body)
      return
    }
  }

  json(res, 404, { error: '未找到' })
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。请先停掉占用进程，本工具不会自动换端口。`)
    process.exit(1)
  }
  console.error(error)
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  console.log(`数据控制台已启动：http://${HOST}:${PORT}`)
  console.log(`项目根目录：${PROJECT_ROOT}`)
  console.log(`Key：${keyConfigured(PROJECT_ROOT) ? maskKey(getAmapKey(PROJECT_ROOT)) : '未配置'}`)
})

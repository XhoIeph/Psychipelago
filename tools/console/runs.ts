/**
 * Run history for the local console: one directory per run, capped at 20 entries.
 * Logs and SSE events are written to disk so a finished run can be replayed after a restart.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'

export type StepStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'cancelled'
export type RunStatus = 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface StepRun {
  id: string
  title: string
  status: StepStatus
  exitCode: number | null
  startedAt: string | null
  finishedAt: string | null
  durationMs: number | null
  note?: string
}

export interface RunRecord {
  id: string
  startedAt: string
  finishedAt: string | null
  status: RunStatus
  fromStep: string
  includeUiTests: boolean
  steps: StepRun[]
  dir: string
}

export interface RunEvent {
  type: 'run' | 'step' | 'log'
  at: string
  stepId?: string
  status?: StepStatus | RunStatus
  line?: string
  note?: string
}

function runId(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-')
}

export class RunStore {
  readonly root: string
  readonly runsDir: string
  readonly maxRuns: number

  constructor(root: string, maxRuns = 20) {
    this.root = root
    this.runsDir = resolve(root, 'tools/console/runs')
    this.maxRuns = maxRuns
  }

  private ensure(): void {
    if (!existsSync(this.runsDir)) mkdirSync(this.runsDir, { recursive: true })
  }

  create(steps: { id: string; title: string }[], meta: { fromStep: string; includeUiTests: boolean }): RunRecord {
    this.ensure()
    const startedAt = new Date()
    const base = runId(startedAt)
    let dir = resolve(this.runsDir, base)
    let suffix = 1
    while (existsSync(dir)) {
      dir = resolve(this.runsDir, `${base}-${suffix}`)
      suffix += 1
    }
    mkdirSync(dir, { recursive: true })
    const run: RunRecord = {
      id: dir.slice(this.runsDir.length + 1),
      startedAt: startedAt.toISOString(),
      finishedAt: null,
      status: 'running',
      fromStep: meta.fromStep,
      includeUiTests: meta.includeUiTests,
      steps: steps.map((step) => ({
        id: step.id,
        title: step.title,
        status: 'pending',
        exitCode: null,
        startedAt: null,
        finishedAt: null,
        durationMs: null,
      })),
      dir,
    }
    this.save(run)
    return run
  }

  save(run: RunRecord): void {
    writeFileSync(resolve(run.dir, 'run.json'), `${JSON.stringify({ ...run, dir: undefined }, null, 2)}\n`, 'utf8')
  }

  appendLog(run: RunRecord, stepId: string, text: string): void {
    appendFileSync(resolve(run.dir, `${stepId}.log`), text, 'utf8')
  }

  appendEvent(run: RunRecord, event: RunEvent): void {
    appendFileSync(resolve(run.dir, 'events.ndjson'), `${JSON.stringify(event)}\n`, 'utf8')
  }

  events(runId: string): RunEvent[] {
    const file = resolve(this.runsDir, runId, 'events.ndjson')
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as RunEvent]
        } catch {
          return []
        }
      })
  }

  log(runId: string, stepId: string): string {
    const file = resolve(this.runsDir, runId, `${stepId}.log`)
    return existsSync(file) ? readFileSync(file, 'utf8') : ''
  }

  get(runId: string): RunRecord | null {
    const file = resolve(this.runsDir, runId, 'run.json')
    if (!existsSync(file)) return null
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as RunRecord
    return { ...parsed, dir: resolve(this.runsDir, runId) }
  }

  list(): RunRecord[] {
    this.ensure()
    const runs = readdirSync(this.runsDir)
      .filter((name) => existsSync(resolve(this.runsDir, name, 'run.json')))
      .map((name) => this.get(name))
      .filter((run): run is RunRecord => run !== null)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    return runs.slice(0, this.maxRuns)
  }

  /** A console restart cannot resume a run, so leftover "running" records become cancelled. */
  markInterrupted(): void {
    for (const run of this.list()) {
      if (run.status !== 'running') continue
      run.status = 'cancelled'
      run.finishedAt = new Date().toISOString()
      for (const step of run.steps) {
        if (step.status === 'running') {
          step.status = 'cancelled'
          step.note = '控制台重启，运行中断'
          step.finishedAt = run.finishedAt
        }
      }
      this.save(run)
    }
  }

  /** Keep the newest 20 runs; older directories are removed. */
  prune(): RunRecord[] {
    this.ensure()
    const dirs = readdirSync(this.runsDir)
      .map((name) => ({ name, path: resolve(this.runsDir, name) }))
      .filter((entry) => statSync(entry.path).isDirectory())
      .sort((a, b) => b.name.localeCompare(a.name))
    for (const stale of dirs.slice(this.maxRuns)) rmSync(stale.path, { recursive: true, force: true })
    return this.list()
  }
}

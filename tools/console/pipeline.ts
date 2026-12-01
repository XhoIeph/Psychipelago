/**
 * Serial pipeline executor for the local data console (M1).
 * Eight steps mirror the commands in package.json; a failed step stops the run.
 */
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { keyConfigured } from './config.ts'
import type { RunEvent, RunRecord, RunStore, StepStatus } from './runs.ts'

export type StepId = 'import' | 'geocode' | 'aggregates' | 'provinces' | 'validate' | 'test' | 'build' | 'typecheck'

export interface CommandSpec {
  command: string
  args: string[]
}

export interface StepDef {
  id: StepId
  title: string
  commands: CommandSpec[]
  note?: string
}

export interface RunOptions {
  includeUiTests?: boolean
}

export function npmCommand(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm'
}

export function buildSteps(options: RunOptions = {}): StepDef[] {
  const steps: StepDef[] = [
    { id: 'import', title: '导入源文档', commands: [{ command: 'node', args: ['scripts/import-kdocs.ts'] }] },
    {
      id: 'geocode',
      title: '地理编码',
      commands: [{ command: 'node', args: ['scripts/geocode-hospitals.ts', '--missing', '--write'] }],
      note: '未配置 AMAP_WEB_SERVICE_KEY 时跳过，不计失败',
    },
    { id: 'aggregates', title: '生成聚合数据', commands: [{ command: 'node', args: ['scripts/build-aggregates.ts'] }] },
    { id: 'provinces', title: '生成省级统计', commands: [{ command: 'node', args: ['scripts/build-provinces.ts'] }] },
    { id: 'validate', title: '数据校验', commands: [{ command: 'node', args: ['scripts/validate-data.ts'] }] },
    {
      id: 'test',
      title: '测试',
      commands: [
        { command: npmCommand(), args: ['run', 'test:data'] },
        { command: npmCommand(), args: ['run', 'test:geo'] },
        { command: npmCommand(), args: ['run', 'test:amap'] },
        ...(options.includeUiTests
          ? [
              { command: npmCommand(), args: ['run', 'test:map-wheel'] },
              { command: npmCommand(), args: ['run', 'test:map-layout'] },
            ]
          : []),
      ],
      note: options.includeUiTests ? '含地图测试' : '地图测试未勾选',
    },
    { id: 'build', title: '构建静态站点', commands: [{ command: npmCommand(), args: ['run', 'build'] }] },
    { id: 'typecheck', title: '类型检查', commands: [{ command: npmCommand(), args: ['run', 'typecheck'] }] },
  ]
  return steps
}

export interface SpawnResult {
  exitCode: number | null
  cancelled: boolean
}

export interface SpawnHandlers {
  onLine(line: string, stream: 'stdout' | 'stderr'): void
  register(child: ChildProcess): void
}

export type SpawnFn = (
  spec: CommandSpec,
  cwd: string,
  handlers: SpawnHandlers,
  isCancelled: () => boolean,
) => Promise<SpawnResult>

function killTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    return
  }
  child.kill('SIGTERM')
}

function quoteCmdArg(value: string): string {
  return /[\s"&|<>^]/.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value
}

/** .cmd/.bat shims (npm.cmd) cannot be spawned directly on Windows without a shell. */
function windowsCommand(spec: CommandSpec): CommandSpec {
  if (process.platform !== 'win32' || !/\.(cmd|bat)$/i.test(spec.command)) return spec
  const command = process.env.ComSpec ?? 'cmd.exe'
  const line = [spec.command, ...spec.args].map(quoteCmdArg).join(' ')
  return { command, args: ['/d', '/s', '/c', line] }
}

export const spawnCommand: SpawnFn = (spec, cwd, handlers, isCancelled) =>
  new Promise<SpawnResult>((resolvePromise) => {
    const target = windowsCommand(spec)
    const child = spawn(target.command, target.args, {
      cwd,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    handlers.register(child)
    const flush = (stream: 'stdout' | 'stderr', chunk: string, carry: string): string => {
      const text = carry + chunk
      const parts = text.split(/\r?\n/)
      const rest = parts.pop() ?? ''
      for (const line of parts) handlers.onLine(line, stream)
      return rest
    }
    let outCarry = ''
    let errCarry = ''
    child.stdout?.on('data', (chunk: Buffer) => {
      outCarry = flush('stdout', chunk.toString(), outCarry)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      errCarry = flush('stderr', chunk.toString(), errCarry)
    })
    child.on('error', (error) => {
      handlers.onLine(`无法启动命令：${error.message}`, 'stderr')
      resolvePromise({ exitCode: null, cancelled: isCancelled() })
    })
    child.on('close', (code) => {
      if (outCarry) handlers.onLine(outCarry, 'stdout')
      if (errCarry) handlers.onLine(errCarry, 'stderr')
      if (isCancelled()) killTree(child)
      resolvePromise({ exitCode: code, cancelled: isCancelled() })
    })
    if (isCancelled()) killTree(child)
  })

export interface StartRunOptions {
  root: string
  store: RunStore
  options?: RunOptions
  fromStep?: StepId | null
  runCommand?: SpawnFn
  hasKey?: boolean
  onEvent?: (run: RunRecord, event: RunEvent) => void
}

export interface RunnerHandle {
  run: RunRecord
  done: Promise<RunRecord>
  cancel(): void
}

export function startRun(input: StartRunOptions): RunnerHandle {
  const runCommand = input.runCommand ?? spawnCommand
  const steps = buildSteps(input.options ?? {})
  const fromIndex = input.fromStep ? steps.findIndex((step) => step.id === input.fromStep) : 0
  if (fromIndex < 0) throw new Error(`未知步骤：${input.fromStep}`)
  const hasKey = input.hasKey ?? keyConfigured(input.root)
  const run = input.store.create(
    steps.map((step) => ({ id: step.id, title: step.title })),
    { fromStep: steps[fromIndex]?.id ?? 'import', includeUiTests: Boolean(input.options?.includeUiTests) },
  )
  let cancelled = false
  let currentChild: ChildProcess | null = null
  const emit = (event: RunEvent): void => {
    input.store.appendEvent(run, event)
    input.onEvent?.(run, event)
  }
  emit({ type: 'run', status: 'running', at: new Date().toISOString() })

  const finish = (): RunRecord => {
    run.finishedAt = new Date().toISOString()
    const failed = run.steps.some((step) => step.status === 'failed')
    run.status = cancelled ? 'cancelled' : failed ? 'failed' : 'succeeded'
    input.store.save(run)
    emit({ type: 'run', status: run.status, at: run.finishedAt })
    return run
  }

  const done = (async (): Promise<RunRecord> => {
    if (fromIndex > 0) {
      for (const step of run.steps.slice(0, fromIndex)) {
        step.status = 'skipped'
        step.note = '从指定步骤开始，未执行'
      }
    }
    for (let index = 0; index < steps.length; index += 1) {
      const def = steps[index]
      const record = run.steps[index]
      if (record.status === 'skipped') continue
      if (cancelled) {
        record.status = 'skipped'
        record.note = '已取消'
        continue
      }
      if (def.id === 'geocode' && !hasKey) {
        record.status = 'skipped'
        record.note = '跳过：未配置 Key'
        input.store.save(run)
        emit({ type: 'step', stepId: def.id, status: 'skipped', note: record.note, at: new Date().toISOString() })
        continue
      }
      record.status = 'running'
      record.startedAt = new Date().toISOString()
      input.store.save(run)
      emit({ type: 'step', stepId: def.id, status: 'running', at: record.startedAt })
      let failed = false
      for (const spec of def.commands) {
        if (cancelled) break
        emit({ type: 'log', stepId: def.id, line: `$ ${[spec.command, ...spec.args].join(' ')}`, at: new Date().toISOString() })
        input.store.appendLog(run, def.id, `$ ${[spec.command, ...spec.args].join(' ')}\n`)
        const emitLine = (line: string, stream: 'stdout' | 'stderr'): void => {
          const text = stream === 'stderr' ? `[stderr] ${line}` : line
          input.store.appendLog(run, def.id, `${text}\n`)
          emit({ type: 'log', stepId: def.id, line: text, at: new Date().toISOString() })
        }
        let result: SpawnResult
        try {
          result = await runCommand(
            spec,
            input.root,
            {
              onLine: emitLine,
              register: (child) => {
                currentChild = child
              },
            },
            () => cancelled,
          )
        } catch (error) {
          emitLine(`无法启动命令：${error instanceof Error ? error.message : String(error)}`, 'stderr')
          result = { exitCode: null, cancelled }
        }
        currentChild = null
        if (result.cancelled) {
          cancelled = true
          break
        }
        if (result.exitCode !== 0) {
          failed = true
          record.exitCode = result.exitCode
          break
        }
        record.exitCode = 0
      }
      record.finishedAt = new Date().toISOString()
      record.durationMs = record.startedAt ? Date.parse(record.finishedAt) - Date.parse(record.startedAt) : null
      if (cancelled) {
        record.status = 'cancelled'
      } else if (failed) {
        record.status = 'failed'
        record.note = `退出码 ${record.exitCode ?? '未知'}`
      } else {
        record.status = 'succeeded'
      }
      input.store.save(run)
      emit({ type: 'step', stepId: def.id, status: record.status as StepStatus, note: record.note, at: record.finishedAt })
      if (failed) {
        for (const rest of run.steps.slice(index + 1)) {
          rest.status = 'skipped'
          rest.note = '前一步失败，未执行'
        }
        input.store.save(run)
        break
      }
      if (cancelled) {
        for (const rest of run.steps.slice(index + 1)) {
          rest.status = 'skipped'
          rest.note = '已取消'
        }
        input.store.save(run)
        break
      }
    }
    return finish()
  })()

  return {
    run,
    done,
    cancel() {
      if (cancelled) return
      cancelled = true
      if (currentChild) killTree(currentChild)
    },
  }
}

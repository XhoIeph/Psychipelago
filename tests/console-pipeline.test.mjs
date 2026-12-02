import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildSteps, startRun } from '../tools/console/pipeline.ts'
import { RunStore } from '../tools/console/runs.ts'

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'tc-console-pipeline-'))
}

function fakeSpawn(codes = {}, options = {}) {
  return async (spec, cwd, handlers, isCancelled) => {
    handlers.onLine(`run ${[spec.command, ...spec.args].join(' ')}`, 'stdout')
    if (options.holdUntilCancel) {
      while (!isCancelled()) await new Promise((done) => setTimeout(done, 5))
      return { exitCode: null, cancelled: true }
    }
    const key = spec.args[spec.args.length - 1]
    return { exitCode: codes[key] ?? 0, cancelled: false }
  }
}

test('buildSteps keeps the eight documented steps and test command order', () => {
  const steps = buildSteps({ includeUiTests: false })
  assert.deepEqual(
    steps.map((step) => step.id),
    ['geocode', 'import', 'aggregates', 'provinces', 'validate', 'test', 'build', 'typecheck'],
  )
  const testStep = steps.find((step) => step.id === 'test')
  assert.ok(testStep)
  assert.deepEqual(
    testStep.commands.map((command) => command.args[1]),
    ['test:data', 'test:geo', 'test:amap'],
  )
  const withUi = buildSteps({ includeUiTests: true }).find((step) => step.id === 'test')
  assert.deepEqual(
    withUi.commands.map((command) => command.args[1]),
    ['test:data', 'test:geo', 'test:amap', 'test:map-wheel', 'test:map-layout'],
  )
})

test('a clean run marks every step succeeded and writes command lines to the log', async () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const handle = startRun({ root, store, hasKey: true, runCommand: fakeSpawn() })
    const run = await handle.done
    assert.equal(run.status, 'succeeded')
    assert.ok(run.steps.every((step) => step.status === 'succeeded'))
    const log = readFileSync(resolve(run.dir, 'import.log'), 'utf8')
    assert.match(log, /\$ node scripts\/import-kdocs\.ts/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('without a key locations are reconciled locally before import', async () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const handle = startRun({ root, store, hasKey: false, runCommand: fakeSpawn() })
    const run = await handle.done
    assert.equal(run.status, 'succeeded')
    const geocode = run.steps.find((step) => step.id === 'geocode')
    assert.equal(geocode.status, 'succeeded')
    assert.match(readFileSync(resolve(run.dir, 'geocode.log'), 'utf8'), /geocode-hospitals\.ts --reuse-only --write/)
    assert.equal(run.steps.find((step) => step.id === 'import').status, 'succeeded')
    assert.notEqual(run.steps.find((step) => step.id === 'build').status, 'skipped')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a failing step stops the run and marks later steps skipped', async () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const handle = startRun({
      root,
      store,
      hasKey: true,
      runCommand: fakeSpawn({ 'scripts/validate-data.ts': 1 }),
    })
    const run = await handle.done
    assert.equal(run.status, 'failed')
    assert.equal(run.steps.find((step) => step.id === 'validate').status, 'failed')
    assert.equal(run.steps.find((step) => step.id === 'build').status, 'skipped')
    assert.equal(run.steps.find((step) => step.id === 'typecheck').note, '前一步失败，未执行')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('fromStep skips earlier steps and starts at the requested one', async () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const handle = startRun({ root, store, hasKey: true, fromStep: 'validate', runCommand: fakeSpawn() })
    const run = await handle.done
    assert.equal(run.fromStep, 'validate')
    assert.deepEqual(
      run.steps.slice(0, 4).map((step) => step.status),
      ['skipped', 'skipped', 'skipped', 'skipped'],
    )
    assert.equal(run.steps[4].status, 'succeeded')
    assert.equal(run.status, 'succeeded')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('cancel marks the running step cancelled and skips the rest', async () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const handle = startRun({ root, store, hasKey: true, runCommand: fakeSpawn({}, { holdUntilCancel: true }) })
    await new Promise((done) => setTimeout(done, 20))
    handle.cancel()
    const run = await handle.done
    assert.equal(run.status, 'cancelled')
    assert.equal(run.steps[0].status, 'cancelled')
    assert.ok(run.steps.slice(1).every((step) => step.status !== 'succeeded'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a command that cannot start is reported as a failed step', async () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const handle = startRun({
      root,
      store,
      hasKey: true,
      runCommand: async (_spec, _cwd, handlers) => {
        handlers.onLine('无法启动命令：spawn missing ENOENT', 'stderr')
        return { exitCode: null, cancelled: false }
      },
    })
    const run = await handle.done
    assert.equal(run.status, 'failed')
    assert.equal(run.steps[0].status, 'failed')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RunStore } from '../tools/console/runs.ts'

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'tc-console-runs-'))
}

test('creates runs with unique ids, persists run.json and lists newest first', () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root, 20)
    const first = store.create([{ id: 'import', title: '导入' }], { fromStep: 'import', includeUiTests: false })
    const second = store.create([{ id: 'import', title: '导入' }], { fromStep: 'import', includeUiTests: false })
    assert.notEqual(first.id, second.id)
    const saved = JSON.parse(readFileSync(join(root, 'tools/console/runs', first.id, 'run.json'), 'utf8'))
    assert.equal(saved.steps[0].status, 'pending')
    const listed = store.list()
    assert.equal(listed.length, 2)
    assert.equal(listed[0].id, listed[0].id)
    assert.ok(store.get(first.id))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('appends logs and events per run and replays them', () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const run = store.create([{ id: 'validate', title: '数据校验' }], { fromStep: 'import', includeUiTests: false })
    store.appendLog(run, 'validate', 'line one\n')
    store.appendLog(run, 'validate', 'line two\n')
    store.appendEvent(run, { type: 'log', stepId: 'validate', line: 'line one', at: new Date().toISOString() })
    assert.equal(store.log(run.id, 'validate'), 'line one\nline two\n')
    assert.equal(store.log(run.id, 'missing'), '')
    const replay = store.events(run.id)
    assert.equal(replay.length, 1)
    assert.equal(replay[0].line, 'line one')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('prune keeps only the configured number of newest runs', () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root, 3)
    for (let index = 0; index < 5; index += 1) {
      const run = store.create([{ id: 'import', title: '导入' }], { fromStep: 'import', includeUiTests: false })
      run.startedAt = new Date(Date.now() + index * 1000).toISOString()
      store.save(run)
    }
    assert.equal(store.list().length, 3)
    const pruned = store.prune()
    assert.equal(pruned.length, 3)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('markInterrupted turns leftover running records into cancelled', () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root)
    const run = store.create([{ id: 'import', title: '导入' }], { fromStep: 'import', includeUiTests: false })
    run.status = 'running'
    run.steps[0].status = 'running'
    store.save(run)
    store.markInterrupted()
    const repaired = store.get(run.id)
    assert.equal(repaired.status, 'cancelled')
    assert.equal(repaired.steps[0].status, 'cancelled')
    assert.equal(repaired.steps[0].note, '控制台重启，运行中断')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('get returns null for an unknown run and list is capped', () => {
  const root = tempRoot()
  try {
    const store = new RunStore(root, 20)
    assert.equal(store.get('missing'), null)
    assert.deepEqual(store.list(), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ENV_FILE, KEY_NAME, PROJECT_ROOT, getAmapKey, keyConfigured, maskKey, gitInfo, writeAmapKey } from '../tools/console/config.ts'
import { extractTokens, readSiteTokens, tokensCss } from '../tools/console/tokens.ts'
import { getEntity, revertOverride, saveEntityOverride, saveInsert, saveOverride, saveRemove, searchEntities } from '../tools/console/entities.ts'
import { doctorSchema, reportSchema } from '../lib/schema.ts'

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'tc-console-config-'))
}

const LOCAL_KEY = ['k', 'test', '1234'].join('-')
const NEW_KEY = ['dummy', 'key', '9999'].join('-')

test('reads the key from .env.local and never returns it unmasked through maskKey', () => {
  const root = tempRoot()
  try {
    writeFileSync(resolve(root, ENV_FILE), KEY_NAME + '=' + LOCAL_KEY + '\nOTHER=1\n', 'utf8')
    assert.equal(getAmapKey(root), LOCAL_KEY)
    assert.equal(keyConfigured(root), true)
    assert.equal(maskKey(getAmapKey(root)), '••••' + '1234')
    assert.equal(maskKey('ab'), '••••')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('missing .env.local means the key is not configured', () => {
  const root = tempRoot()
  try {
    assert.equal(getAmapKey(root), null)
    assert.equal(keyConfigured(root), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('writeAmapKey backs up the previous file and replaces only the key line', () => {
  const root = tempRoot()
  try {
    const file = resolve(root, ENV_FILE)
    writeFileSync(file, 'KEEP=1\n' + KEY_NAME + '=old-key-1111\n', 'utf8')
    const result = writeAmapKey(root, NEW_KEY)
    const text = readFileSync(file, 'utf8')
    assert.match(text, /^KEEP=1$/m)
    assert.ok(text.includes(KEY_NAME + '=' + NEW_KEY))
    assert.ok(!text.includes('old-key-1111'))
    assert.equal(result.masked, '••••' + '9999')
    assert.ok(result.backup)
    assert.match(readFileSync(result.backup, 'utf8'), /old-key-1111/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('gitInfo reports the current branch and dirty count for this repository', () => {
  const info = gitInfo(PROJECT_ROOT)
  assert.equal(typeof info.branch, 'string')
  assert.ok(info.branch.length > 0)
  assert.equal(typeof info.dirty, 'number')
  if (info.error) assert.equal(info.dirty, 0)
})

test('extractTokens lifts --tc- declarations and drops everything else', () => {
  const css = [
    ':root {',
    '  --tc-bg:#fff;',
    '  --tc-accent:#087f7b;',
    '  color:red;',
    '}',
    ':root[data-theme="dark"] {',
    '  --tc-bg:#171c1a;',
    '}',
    '.other { --tc-shadow: 0 1px 2px #000; }',
  ].join('\n')
  const { light, dark } = extractTokens(css)
  assert.deepEqual(light, ['--tc-bg:#fff;', '--tc-accent:#087f7b;'])
  assert.deepEqual(dark, ['--tc-bg:#171c1a;'])
  const out = tokensCss(css)
  assert.ok(out.includes(':root {'))
  assert.ok(out.includes(':root[data-theme="dark"] {'))
  assert.ok(!out.includes('.other'))
})

test('readSiteTokens reads the real site stylesheet and keeps the palette in sync', () => {
  const css = readSiteTokens(PROJECT_ROOT)
  assert.match(css, /--tc-accent:/u)
  assert.match(css, /--tc-surface:/u)
  assert.match(css, /:root\[data-theme="dark"\]/u)
})

function entityRoot() {
  const root = tempRoot()
  mkdirSync(resolve(root, 'data/curated'), { recursive: true })
  writeFileSync(
    resolve(root, 'data/curated/reports.json'),
    JSON.stringify({
      items: [
        {
          id: 'r1',
          hospital_name_raw: '示例医院',
          hospital_region: '北京',
          doctor_name_raw: '张医生',
          status: 'published',
          stage: 'unknown',
          experience: '第一条原文',
          evidence_quote: '第一条原文里有武汉两个字',
          evidence_context: { note_title: '求助', parent_excerpt: '原帖摘录', is_reply: true },
        },
        { id: 'r2', hospital_name_raw: '另一家医院', hospital_region: '天津', doctor_name_raw: '李医生', stage: 'consulted', experience: '第二条原文' },
      ],
    }),
    'utf8',
  )
  writeFileSync(
    resolve(root, 'data/curated/doctors.json'),
    JSON.stringify({ items: [{ id: 'd1', name: '张医生', department: '创伤门诊', title: '主任医师' }] }),
    'utf8',
  )
  writeFileSync(
    resolve(root, 'data/curated/provinces.json'),
    JSON.stringify({ items: [{ adcode: '110000', name: '北京市', short_name: '北京' }, { adcode: '120000', name: '天津市', short_name: '天津' }] }),
    'utf8',
  )
  writeFileSync(
    resolve(root, 'data/curated/hospitals.json'),
    JSON.stringify({
      items: [
        { id: 'h1', name: '示例医院', province: '北京', city: '北京' },
        { id: 'h2', name: '另一家医院', province: '天津', city: '天津' },
      ],
    }),
    'utf8',
  )
  return root
}

function readOverrideFile(root, kind, id) {
  return JSON.parse(readFileSync(resolve(root, 'data/overrides', kind, `${id}.json`), 'utf8'))
}

test('searchEntities filters text and describes a report by date plus quote, not by hospital twice', () => {
  const root = entityRoot()
  try {
    assert.deepEqual(searchEntities(root, 'reports', '示例医院').map((item) => item.id), ['r1'])
    assert.deepEqual(searchEntities(root, 'reports', '第二条').map((item) => item.id), ['r2'])
    assert.deepEqual(searchEntities(root, 'doctors', '创伤').map((item) => item.id), ['d1'])
    assert.equal(searchEntities(root, 'reports', '不存在').length, 0)
    const row = searchEntities(root, 'reports', '示例医院')[0]
    assert.match(row.subtitle, /第一条原文/u)
    assert.ok(!row.subtitle.includes('示例医院'))
    saveOverride(root, 'reports', 'r1', { evidence_quote: '改过的原文' })
    assert.equal(searchEntities(root, 'reports', '示例医院')[0].hasOverride, true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('saveOverride writes the agreed override shape with source values and an auto reason', () => {
  const root = entityRoot()
  try {
    const saved = saveOverride(root, 'reports', 'r1', { stage: 'diagnosed' })
    assert.deepEqual(saved.diff.map((row) => row.field), ['stage'])
    assert.equal(saved.diff[0].label, '阶段')
    const record = readOverrideFile(root, 'reports', 'r1')
    assert.deepEqual(Object.keys(record).sort(), ['action', 'at', 'by', 'id', 'kind', 'reason', 'schema_version', 'set', 'source_value'])
    assert.equal(record.schema_version, '1.0.0')
    assert.equal(record.kind, 'reports')
    assert.equal(record.id, 'r1')
    assert.equal(record.action, 'patch')
    assert.equal(record.by, '小雨')
    assert.match(record.at, /^\d{4}-\d{2}-\d{2}$/u)
    assert.equal(record.reason, '改 阶段：unknown → diagnosed')
    assert.deepEqual(record.source_value, { stage: 'unknown' })
    assert.deepEqual(record.set, { stage: 'diagnosed' })

    const detail = getEntity(root, 'reports', 'r1')
    assert.equal(detail.fields.find((field) => field.name === 'stage').value, 'diagnosed')
    assert.equal(detail.fields.find((field) => field.name === 'stage').fromOverride, true)
    assert.throws(() => saveOverride(root, 'reports', 'r1', { id: 'hack' }), /字段不可编辑/u)
    assert.throws(() => saveOverride(root, 'reports', '../x', { stage: 'unknown' }), /小写字母/u)
    assert.throws(() => saveOverride(root, 'reports', 'Kdocs-S1-R2', { stage: 'unknown' }), /小写字母/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('withdrawing a lead writes status withheld instead of a remove tombstone', () => {
  const root = entityRoot()
  try {
    const saved = saveOverride(root, 'reports', 'r1', { status: 'withheld' })
    assert.deepEqual(saved.diff.map((row) => row.field), ['status'])
    const record = readOverrideFile(root, 'reports', 'r1')
    assert.equal(record.action, 'patch')
    assert.deepEqual(record.set, { status: 'withheld' })
    const detail = getEntity(root, 'reports', 'r1')
    assert.equal(detail.readonly.find((row) => row.name === 'status').value, 'withheld')
    assert.throws(() => saveOverride(root, 'reports', 'r1', { status: 'deleted' }), /published 或 withheld/u)
    assert.throws(() => saveOverride(root, 'doctors', 'd1', { status: 'withheld' }), /字段不可编辑/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('saving the whole form records only changed fields, and clearing keeps the old value', () => {
  const root = entityRoot()
  try {
    const saved = saveOverride(root, 'reports', 'r1', {
      doctor_name_raw: '张医生',
      hospital_name_raw: '示例医院',
      stage: 'diagnosed',
    })
    assert.deepEqual(saved.diff.map((row) => row.field), ['stage'])
    assert.deepEqual(Object.keys(saved.record.set), ['stage'])

    const cleared = saveOverride(root, 'reports', 'r1', { stage: '' })
    assert.deepEqual(cleared.record.clear, ['stage'])
    assert.deepEqual(cleared.record.set, {})
    assert.deepEqual(cleared.record.source_value, { stage: 'unknown' })
    assert.equal(cleared.record.reason, '改 阶段：diagnosed → 空')

    const restored = saveOverride(root, 'reports', 'r1', { stage: 'unknown' })
    assert.deepEqual(restored.record.set, {})
    assert.equal(existsSync(resolve(root, 'data/overrides/reports/r1.json')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('structural evidence_context is read-only and reachable through detail.context', () => {
  const root = entityRoot()
  try {
    const detail = getEntity(root, 'reports', 'r1')
    assert.deepEqual(detail.context.map((row) => row.name), ['note_title', 'parent_excerpt', 'is_reply'])
    assert.equal(detail.context[1].label, '父帖摘录')
    assert.throws(() => saveOverride(root, 'reports', 'r1', { evidence_context: '整段字符串' }), /结构字段/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('enum fields expose schema options and hospital_region lists province short names', () => {
  const root = entityRoot()
  try {
    const detail = getEntity(root, 'reports', 'r1')
    const stage = detail.fields.find((field) => field.name === 'stage')
    const region = detail.fields.find((field) => field.name === 'hospital_region')
    assert.deepEqual(stage.options, ['seeking', 'consulted', 'assessed', 'diagnosed', 'treated', 'unknown'])
    assert.equal(stage.optionLabels.unknown, '未知')
    assert.deepEqual(region.options, ['北京', '天津'])
    assert.deepEqual(detail.readonly.map((row) => row.name), ['status'])
    assert.throws(() => saveOverride(root, 'reports', 'r1', { stage: 'nope' }), /枚举/u)
    assert.throws(() => saveOverride(root, 'reports', 'r1', { hospital_region: '上海市' }), /省份/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('renaming a doctor cascades into every report and each file carries the schema', () => {
  const root = entityRoot()
  try {
    writeFileSync(
      resolve(root, 'data/curated/reports.json'),
      JSON.stringify({
        items: [
          { id: 'r1', hospital_name_raw: '示例医院', doctor_name_raw: '张医生、李医生', stage: '确诊' },
          { id: 'r2', hospital_name_raw: '示例医院', doctor_name_raw: '李医生、张医生', stage: '确诊' },
          { id: 'r3', hospital_name_raw: '示例医院', doctor_name_raw: '李医生', stage: '确诊' },
        ],
      }),
      'utf8',
    )
    assert.deepEqual(getEntity(root, 'doctors', 'd1').references, { count: 2, ids: ['r1', 'r2'] })
    const saved = saveEntityOverride(root, 'doctors', 'd1', { name: '张主任' })
    assert.equal(saved.cascade.length, 2)
    assert.equal(saved.cascade[0].after, '张主任、李医生')
    const doctorRecord = readOverrideFile(root, 'doctors', 'd1')
    assert.deepEqual(doctorRecord.source_value, { name: '张医生' })
    assert.deepEqual(doctorRecord.set, { name: '张主任' })
    const reportRecord = readOverrideFile(root, 'reports', 'r2')
    assert.deepEqual(reportRecord.set, { doctor_name_raw: '李医生、张主任' })
    assert.match(reportRecord.reason, /级联/u)
    assert.equal(existsSync(resolve(root, 'data/overrides/reports/r3.json')), false)

    const reverted = revertOverride(root, 'doctors', 'd1')
    assert.equal(reverted.cascade.length, 2)
    assert.equal(existsSync(resolve(root, 'data/overrides/doctors/d1.json')), false)
    assert.equal(existsSync(resolve(root, 'data/overrides/reports/r1.json')), false)
    assert.equal(getEntity(root, 'doctors', 'd1').references.count, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('new records go to data/overrides with action insert and require provenance', () => {
  const root = entityRoot()
  try {
    assert.throws(() => saveInsert(root, 'reports', 'r9', { stage: 'diagnosed' }, { sourceUrl: 'https://example.com' }), /local-/u)
    assert.throws(() => saveInsert(root, 'reports', 'local-1', { stage: 'diagnosed' }, {}), /来源链接/u)
    // Semantic fields are never guessed: the person has to pick them.
    assert.throws(
      () => saveInsert(root, 'reports', 'local-1', { hospital_id: 'h1', stage: 'diagnosed' }, { sourceUrl: 'https://example.com/post/1' }),
      /病症/u,
    )
    assert.throws(
      () => saveInsert(root, 'reports', 'local-1', { hospital_id: 'h1', disorders: ['cptsd'] }, { sourceUrl: 'https://example.com/post/1' }),
      /阶段/u,
    )
    assert.throws(
      () => saveInsert(root, 'reports', 'local-1', { hospital_id: 'missing', disorders: ['cptsd'], stage: 'diagnosed' }, { sourceUrl: 'https://example.com/post/1' }),
      /医院不存在/u,
    )
    assert.throws(
      () =>
        saveInsert(
          root,
          'reports',
          'local-1',
          { hospital_id: 'h1', disorders: ['cptsd'], stage: 'diagnosed' },
          { sourceUrl: 'https://example.com/post/1' },
        ),
      /医生姓名/u,
    )
    const saved = saveInsert(
      root,
      'reports',
      'local-1',
      { hospital_id: 'h1', disorders: ['cptsd'], doctor_name_raw: '新医生', stage: 'diagnosed' },
      { sourceUrl: 'https://example.com/post/1', quote: '新原文' },
    )
    assert.ok(saved.diff.some((row) => row.field === 'disorders'))
    const record = readOverrideFile(root, 'reports', 'local-1')
    assert.equal(record.action, 'insert')
    assert.equal(record.set.hospital_id, 'h1')
    assert.equal(record.set.hospital_name_raw, '示例医院')
    assert.equal(record.set.hospital_region, '北京')
    assert.equal(record.set.source_url, 'https://example.com/post/1')
    assert.equal(record.set.evidence_quote, '新原文')
    assert.equal(record.set.id, 'local-1')
    assert.equal(record.set.status, 'published')
    assert.deepEqual(record.set.disorders, ['cptsd'])
    assert.equal(record.source_value, undefined)
    assert.match(record.reason, /新原文/u)
    assert.equal(existsSync(resolve(root, 'data/inserts')), false)
    // The data loader validates inserts against the full schema; defaults must satisfy it.
    const parsed = reportSchema.safeParse(record.set)
    assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a doctor insert names its hospital and also satisfies the doctor schema', () => {
  const root = entityRoot()
  try {
    const saved = saveInsert(
      root,
      'doctors',
      'local-doc-1',
      { name: '王医生', hospital_id: 'h1', department: '精神科' },
      { sourceUrl: 'https://example.com/doctor' },
    )
    const record = readOverrideFile(root, 'doctors', 'local-doc-1')
    assert.equal(record.action, 'insert')
    assert.deepEqual(record.set.credentials, [])
    assert.deepEqual(record.set.specialties, [])
    const parsed = doctorSchema.safeParse(record.set)
    assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues))
    assert.equal(saved.diff.some((row) => row.field === 'name'), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('delete writes a tombstone instead of touching the source, and revert restores it', () => {
  const root = entityRoot()
  try {
    const removed = saveRemove(root, 'reports', 'r1')
    const record = readOverrideFile(root, 'reports', 'r1')
    assert.equal(record.action, 'remove')
    assert.deepEqual(record.set, {})
    assert.match(record.reason, /删除线索/u)
    assert.equal(removed.path, 'data/overrides/reports/r1.json')
    // Source data is still there; only the override hides it.
    const detail = getEntity(root, 'reports', 'r1')
    assert.equal(detail.removed, true)
    assert.equal(searchEntities(root, 'reports', 'r1').length, 1)
    revertOverride(root, 'reports', 'r1')
    assert.equal(existsSync(resolve(root, 'data/overrides/reports/r1.json')), false)
    assert.equal(getEntity(root, 'reports', 'r1').removed, false)
    // Local inserts are deleted outright: no upstream record to restore.
    saveInsert(
      root,
      'reports',
      'local-9',
      { hospital_id: 'h1', disorders: ['cptsd'], doctor_name_raw: '新医生', stage: 'unknown', evidence_quote: '新增原文' },
      { sourceUrl: 'https://example.com/x' },
    )
    saveRemove(root, 'reports', 'local-9')
    assert.equal(existsSync(resolve(root, 'data/overrides/reports/local-9.json')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

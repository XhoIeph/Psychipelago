/**
 * Entity browser and field-level overrides for the local console.
 *
 * Override files follow the shape fixed by the data layer:
 *   data/overrides/<kind>/<id>.json
 *   { schema_version, kind, id, action, reason, by, at, source_value?, set, clear? }
 * The file name is the id verbatim; inserts use a `local-` id and omit source_value.
 * This module never writes data/curated — it only records what the pipeline
 * should apply on the next run.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { reportSchema } from '../../lib/schema.ts'

export type EntityType = 'reports' | 'doctors' | 'hospitals'

export const ENTITY_TYPES: EntityType[] = ['reports', 'doctors', 'hospitals']

const ENTITY_LABELS: Record<EntityType, string> = {
  reports: '线索',
  doctors: '医生',
  hospitals: '医院',
}

const CURATED: Record<EntityType, string> = {
  reports: 'data/curated/reports.json',
  doctors: 'data/curated/doctors.json',
  hospitals: 'data/curated/hospitals.json',
}

/**
 * Editable scalar fields per kind. Structural fields stay read-only.
 * `scripts/lib/overrides.ts` is the authority: a field edited here that it rejects
 * gets saved and then fails the data check, which reads like a bug in the form.
 * 医院的坐标、adcode、等级、类型、创伤服务能力都是高德那轮定位的结论，只经 `--query`/`--pick`
 * 落到 amap-manual.json，不在这里改。`aliases` 是数组，编辑框只收字符串，先留在命令行。
 */
const EDITABLE: Record<EntityType, string[]> = {
  reports: ['doctor_name_raw', 'hospital_name_raw', 'hospital_region', 'stage', 'evidence_quote'],
  doctors: ['name', 'department', 'title', 'note', 'evaluation'],
  hospitals: ['name', 'province', 'city'],
}

/**
 * Fields the UI writes through dedicated actions instead of the edit form.
 * `status: withheld` is how a lead leaves the public list without deleting the
 * source row (a `remove` tombstone would make the row vanish from curated and
 * break the source-fidelity test).
 */
const ACTION_EDITABLE: Record<EntityType, string[]> = {
  reports: ['status'],
  doctors: [],
  hospitals: [],
}

const STAGE_LABELS: Record<string, string> = {
  seeking: '求医中',
  consulted: '已就诊',
  assessed: '已评估',
  diagnosed: '已确诊',
  treated: '已治疗',
  unknown: '未知',
}

/** Insert-only fields the new-entry form collects; patches never accept them. */
const INSERT_ONLY: Record<EntityType, string[]> = {
  reports: ['platform', 'disorders', 'evidence_source', 'source_url', 'hospital_id'],
  doctors: ['hospital_id'],
  hospitals: [],
}

const PLATFORM_OPTIONS: string[] = [
  'xiaohongshu',
  'zhihu',
  'weibo',
  'douban',
  'tieba',
  'web',
  'other',
]

const PLATFORM_LABELS: Record<string, string> = {
  xiaohongshu: '小红书',
  zhihu: '知乎',
  weibo: '微博',
  douban: '豆瓣',
  tieba: '贴吧',
  web: '网页',
  other: '其他',
}

/** Enum options come from the schema so the console cannot drift from it. */
const STAGE_OPTIONS: string[] = [...reportSchema.shape.stage.options]
const STATUS_OPTIONS: string[] = [...reportSchema.shape.status.options]
const DISORDER_OPTIONS: string[] = [...reportSchema.shape.disorders.element.options]

const FIELD_LABELS: Record<string, string> = {
  doctor_name_raw: '医生姓名',
  hospital_name_raw: '机构名称',
  hospital_region: '城市',
  stage: '阶段',
  experience: '就诊经历',
  evidence_quote: '原文摘录',
  source_url: '来源链接',
  name: '姓名',
  department: '科室',
  title: '职称',
  note: '备注',
  evaluation: '评价',
  province: '省份',
  city: '城市',
  aliases: '别名',
}

const CONTEXT_LABELS: Record<string, string> = {
  note_title: '原帖标题',
  parent_author: '父帖作者',
  parent_excerpt: '父帖摘录',
  is_reply: '是否回复',
  index_in_capture: '截取序号',
}

const TITLE_FIELDS: Record<EntityType, string[]> = {
  reports: ['hospital_name_raw', 'doctor_name_raw', 'experience'],
  doctors: ['name', 'department', 'title'],
  hospitals: ['name'],
}

// Kipfel's loader only accepts [a-z0-9-]; reject anything else before saving so
// the failure is visible here instead of "looks saved, never loads".
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/u
const INSERT_ID_PATTERN = /^local-[a-z0-9-]+$/u
const SCHEMA_VERSION = '1.0.0'
const EDITOR = '小雨'

export type OverrideValues = Record<string, string>

export type OverrideAction = 'patch' | 'insert' | 'remove'

export type OverrideRecord = {
  schema_version: string
  kind: EntityType
  id: string
  action: OverrideAction
  reason: string
  by: string
  at: string
  source_value?: OverrideValues
  set: OverrideValues
  clear?: string[]
}

export type EntitySummary = {
  entity: EntityType
  id: string
  title: string
  subtitle: string
  hasOverride: boolean
}

export type FieldDiff = {
  field: string
  label: string
  before: string
  after: string
}

export type EntityField = {
  name: string
  label: string
  value: string
  fromOverride: boolean
  /** Enum fields render a select; options come from schema / provinces.json. */
  options?: string[]
  optionLabels?: Record<string, string>
}

export type ContextField = { name: string; label: string; value: string }

export type EntityDetail = {
  entity: EntityType
  id: string
  title: string
  fields: EntityField[]
  context: ContextField[]
  readonly: ContextField[]
  reason: string
  override: { path: string; at: string; by: string; reason: string } | null
  references: { count: number; ids: string[] } | null
  /** Local insert: this record only exists in data/overrides. */
  inserted: boolean
  /** Tombstone: source record hidden locally by action "remove". */
  removed: boolean
}

export type CascadeDiff = {
  reportId: string
  before: string
  after: string
  path: string
}

export type Provenance = {
  sourceUrl?: string
  quote?: string
}

function readJson<T>(root: string, relative: string): T {
  return JSON.parse(readFileSync(resolve(root, relative), 'utf8')) as T
}

function itemsOf(root: string, entity: EntityType): Record<string, unknown>[] {
  const file = readJson<{ items?: unknown }>(root, CURATED[entity])
  return Array.isArray(file.items) ? (file.items as Record<string, unknown>[]) : []
}

function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function today(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field
}

export function editableFields(entity: EntityType): string[] {
  return EDITABLE[entity]
}

export function overridePath(root: string, entity: EntityType, id: string): string {
  if (!ID_PATTERN.test(id)) throw new Error('条目 id 只能用小写字母、数字和连字符')
  return resolve(root, 'data/overrides', entity, `${id}.json`)
}

export function readOverride(root: string, entity: EntityType, id: string): OverrideRecord | null {
  const path = overridePath(root, entity, id)
  if (!existsSync(path)) return null
  const record = JSON.parse(readFileSync(path, 'utf8')) as OverrideRecord
  return record && record.kind === entity && record.id === id ? record : null
}

function writeOverride(root: string, entity: EntityType, record: OverrideRecord): string {
  const path = overridePath(root, entity, record.id)
  mkdirSync(resolve(root, 'data/overrides', entity), { recursive: true })
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  return `data/overrides/${entity}/${record.id}.json`
}

function titleOf(entity: EntityType, item: Record<string, unknown>): string {
  const parts = TITLE_FIELDS[entity].map((field) => text(item[field])).filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : String(item.id ?? '')
}

function snippet(value: unknown, size = 20): string {
  const raw = text(value).replace(/\s+/gu, ' ').trim()
  if (!raw) return ''
  return raw.length > size ? `${raw.slice(0, size)}…` : raw
}

function reportSubtitle(item: Record<string, unknown>): string {
  const stage = text(item.stage)
  const date = text(item.date) || text(item.visited_at) || (stage && stage !== 'unknown' ? stage : '')
  const body = snippet(item.evidence_quote) || snippet(item.experience) || text(item.id)
  return [date, body].filter(Boolean).join(' · ')
}

/** 医院列表的副标题是「省份 · 城市 · 表里原来那个名字」，不是医生才有的 hospital_id。 */
function hospitalSubtitle(item: Record<string, unknown>): string {
  const place = [text(item.province), text(item.city)].filter(Boolean).join(' · ')
  const aliases = Array.isArray(item.aliases) ? item.aliases.map(text).filter(Boolean) : []
  const alias = aliases.find((value) => value !== text(item.name)) ?? ''
  return [place, alias].filter(Boolean).join(' · ') || text(item.id)
}

function subtitleOf(entity: EntityType, item: Record<string, unknown>): string {
  if (entity === 'reports') return reportSubtitle(item)
  if (entity === 'hospitals') return hospitalSubtitle(item)
  return [text(item.hospital_id), text(item.title)].filter(Boolean).join(' · ')
}

function effectiveValue(record: OverrideRecord | null, item: Record<string, unknown>, field: string): string {
  if (record?.clear?.includes(field)) return ''
  if (record?.set && field in record.set) return record.set[field]
  return text(item[field])
}

function contextOf(item: Record<string, unknown>): ContextField[] {
  const raw = item.evidence_context
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const value = raw as Record<string, unknown>
  return Object.entries(CONTEXT_LABELS)
    .filter(([key]) => key in value && value[key] !== null && value[key] !== undefined && value[key] !== '')
    .map(([key, label]) => ({ name: key, label, value: text(value[key]) }))
}

/** provinces.json 里 name 是全称、short_name 是「北京」这种写法；线索的 hospital_region 用后者。 */
function shortProvince(root: string, name: string): string {
  const file = readJson<{ items?: Array<Record<string, unknown>> }>(root, 'data/curated/provinces.json')
  const hit = (file.items ?? []).find(
    (item) => text(item.name) === name || text(item.short_name) === name,
  )
  return hit ? text(hit.short_name) || text(hit.name) || name : name
}

function regionOptions(root: string): string[] {
  const file = readJson<{ items?: Array<Record<string, unknown>> }>(root, 'data/curated/provinces.json')
  const values = (file.items ?? [])
    .map((item) => text(item.short_name) || text(item.name))
    .filter(Boolean)
  return [...new Set(values)]
}

function readonlyFields(item: Record<string, unknown>): ContextField[] {
  const rows: ContextField[] = []
  const status = text(item.status)
  if (status) rows.push({ name: 'status', label: '发布状态', value: status })
  const disorders = Array.isArray(item.disorders) ? item.disorders.map(text).filter(Boolean) : []
  if (disorders.length > 0) rows.push({ name: 'disorders', label: '病症', value: disorders.join('、') })
  return rows
}

export function searchEntities(root: string, entity: EntityType, query: string, limit = 30): EntitySummary[] {
  const needle = query.trim().toLowerCase()
  const overrides = listOverrideIds(root, entity)
  const results: EntitySummary[] = []
  const pool = [...itemsOf(root, entity), ...insertItems(root, entity)]
  for (const item of pool) {
    const id = String(item.id ?? '')
    if (!id) continue
    const override = readOverride(root, entity, id)
    const merged = { ...item, ...(override?.set ?? {}) }
    if (needle) {
      const haystack = [id, ...Object.values(merged).map(text), ...Object.values(override?.set ?? {})]
        .join(' ')
        .toLowerCase()
      if (!haystack.includes(needle)) continue
    }
    results.push({
      entity,
      id,
      title: titleOf(entity, merged),
      subtitle: subtitleOf(entity, merged),
      hasOverride: overrides.has(id) || Boolean(override?.action === 'insert'),
    })
    if (results.length >= limit) break
  }
  return results
}

function listOverrideIds(root: string, entity: EntityType): Set<string> {
  const dir = resolve(root, 'data/overrides', entity)
  if (!existsSync(dir)) return new Set()
  return new Set(readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)))
}

function readAllOverrides(root: string, entity: EntityType): OverrideRecord[] {
  const ids = listOverrideIds(root, entity)
  const records: OverrideRecord[] = []
  for (const id of ids) {
    const record = readOverride(root, entity, id)
    if (record) records.push(record)
  }
  return records
}

/** Insert records are not in curated data yet; expose them as pseudo items. */
function insertItems(root: string, entity: EntityType): Record<string, unknown>[] {
  return readAllOverrides(root, entity)
    .filter((record) => record.action === 'insert')
    .map((record) => ({ ...(record.set ?? {}), id: record.id }))
}

export function hospitalOptions(root: string): Array<{ id: string; label: string }> {
  try {
    const file = readJson<{ items?: Array<Record<string, unknown>> }>(root, 'data/curated/hospitals.json')
    return (file.items ?? [])
      .map((item) => ({
        id: text(item.id),
        label: [text(item.name), text(item.city)].filter(Boolean).join(' · '),
      }))
      .filter((item) => item.id && item.label)
  } catch {
    return []
  }
}

/** Option lists for the new-entry form; enums come from the schema, cities from data. */
export function insertOptions(root: string): Record<string, unknown> {
  return {
    regions: regionOptions(root),
    provinces: provinceOptions(root),
    stages: STAGE_OPTIONS.map((value) => ({ value, label: STAGE_LABELS[value] ?? value })),
    platforms: PLATFORM_OPTIONS.map((value) => ({ value, label: PLATFORM_LABELS[value] ?? value })),
    disorders: DISORDER_OPTIONS,
    hospitals: hospitalOptions(root),
    doctors: doctorOptions(root),
  }
}

/** 现有医生名，供新增线索时挑；挑不到也能自由写。 */
function doctorOptions(root: string): string[] {
  try {
    const file = readJson<{ items?: Array<Record<string, unknown>> }>(root, 'data/curated/doctors.json')
    return Array.from(new Set((file.items ?? []).map((item) => text(item.name)).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, 'zh-Hans-CN'),
    )
  } catch {
    return []
  }
}

/** 新增医院时选的省份：value 用全称，写进 hospitals.json 的 province 就是它。 */
function provinceOptions(root: string): Array<{ value: string; label: string }> {
  const file = readJson<{ items?: Array<Record<string, unknown>> }>(root, 'data/curated/provinces.json')
  return (file.items ?? [])
    .map((item) => ({ value: text(item.name), label: text(item.short_name) || text(item.name) }))
    .filter((item) => item.value)
}

function doctorTokens(raw: string): string[] {
  return raw
    .split('、')
    .map((token) => token.trim())
    .filter(Boolean)
}

export function reportsForDoctor(root: string, doctorName: string): string[] {
  const name = doctorName.trim()
  if (!name) return []
  return itemsOf(root, 'reports')
    .filter((item) => {
      const id = String(item.id)
      const record = readOverride(root, 'reports', id)
      return doctorTokens(effectiveValue(record, item, 'doctor_name_raw')).includes(name)
    })
    .map((item) => String(item.id))
}

/** 与 lib/doctor-leads.ts 的同名函数等价；那边被 Next 解析、纯 node 解析不了无扩展名 import，控制台留一份最小实现。 */
const DOCTOR_NAME_SEPARATOR = /[、,，]/
function forConsoleDoctorNames(raw: string | undefined | null): string[] {
  if (!raw) return []
  const names: string[] = []
  for (const part of raw.split(DOCTOR_NAME_SEPARATOR)) {
    const name = part.trim()
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

/**
 * 保存后的提示，不拦截：这条线索点到的医生名在所属医院没有卡，详情页里点不开这个人，
 * CI 的「已发布线索点到的每个名称在那家医院都有卡可点开」会红。
 */
export function missingDoctorCards(root: string, reportId: string): string[] {
  const item = itemsOf(root, 'reports').find((entry) => String(entry.id) === reportId)
  const record = readOverride(root, 'reports', reportId)
  if (!item && record?.action !== 'insert') return []
  const base = item ?? {}
  const hospitalId = effectiveValue(record, base, 'hospital_id').trim()
  const names = forConsoleDoctorNames(effectiveValue(record, base, 'doctor_name_raw'))
  if (!hospitalId || names.length === 0) return []
  const cardNames = new Set(
    itemsOf(root, 'doctors')
      .filter((doctor) => String(doctor.hospital_id) === hospitalId)
      .flatMap((doctor) => forConsoleDoctorNames(String(doctor.name))),
  )
  return names.filter((name) => !cardNames.has(name))
}

function autoReason(diff: FieldDiff[]): string {
  const parts = diff.map((row) => `改 ${row.label}：${row.before || '空'} → ${row.after || '空'}`)
  return parts.length > 0 ? parts.join('；') : '编辑'
}

export function getEntity(root: string, entity: EntityType, id: string): EntityDetail | null {
  const curatedItem = itemsOf(root, entity).find((entry) => String(entry.id) === id)
  const override = readOverride(root, entity, id)
  const inserted = !curatedItem && override?.action === 'insert'
  const item = curatedItem ?? (inserted ? { ...(override?.set ?? {}), id } : null)
  if (!item) return null
  const regions = entity === 'reports' ? regionOptions(root) : []
  const fields = EDITABLE[entity].map((name) => {
    const field: EntityField = {
      name,
      label: fieldLabel(name),
      value: effectiveValue(override, item, name),
      fromOverride: Boolean(override?.set && name in override.set),
    }
    if (entity === 'reports' && name === 'stage') {
      field.options = STAGE_OPTIONS
      field.optionLabels = STAGE_LABELS
    }
    if (entity === 'reports' && name === 'hospital_region') field.options = regions
    return field
  })
  const doctorName = effectiveValue(override, item, 'name')
  const references =
    entity === 'doctors' && doctorName ? { ids: reportsForDoctor(root, doctorName), count: 0 } : null
  if (references) references.count = references.ids.length
  return {
    entity,
    id,
    title: titleOf(entity, { ...item, ...(override?.set ?? {}) }),
    fields,
    context: entity === 'reports' ? contextOf(item) : [],
    // 详情里的只读行也要走覆盖层，否则未烘焙前「发布状态」还显示旧值，
    // 界面就没法判断这条是已经撤下、还是还能撤下。
    readonly: entity === 'reports' ? readonlyFields({ ...item, ...(override?.set ?? {}) }) : [],
    reason: override?.reason ?? '',
    override: override
      ? { path: `data/overrides/${entity}/${id}.json`, at: override.at, by: override.by, reason: override.reason }
      : null,
    references,
    inserted,
    removed: override?.action === 'remove',
  }
}

function assertEditable(entity: EntityType, patch: OverrideValues): void {
  for (const field of Object.keys(patch)) {
    if (!EDITABLE[entity].includes(field) && !ACTION_EDITABLE[entity].includes(field)) {
      throw new Error(field === 'evidence_context' ? '原文上下文是结构字段，暂不支持在这里编辑' : `字段不可编辑：${field}`)
    }
  }
}

/** Enum and region values must be rejected before they reach zod. */
function assertFieldValue(root: string, entity: EntityType, field: string, value: string): void {
  if (value === '') return
  if (entity === 'reports' && field === 'stage' && !STAGE_OPTIONS.includes(value)) {
    throw new Error(`阶段取值不在枚举内：${value}`)
  }
  if (entity === 'reports' && field === 'hospital_region') {
    const regions = regionOptions(root)
    if (regions.length > 0 && !regions.includes(value)) throw new Error(`省份不在可选范围：${value}`)
  }
  if (entity === 'reports' && field === 'status' && value !== 'published' && value !== 'withheld') {
    throw new Error(`发布状态只能是 published 或 withheld：${value}`)
  }
}

export function diffPatch(root: string, entity: EntityType, id: string, patch: OverrideValues): FieldDiff[] {
  if (!ID_PATTERN.test(id)) throw new Error('条目 id 只能用小写字母、数字和连字符')
  const item = itemsOf(root, entity).find((entry) => String(entry.id) === id)
  if (!item) throw new Error('条目不存在')
  assertEditable(entity, patch)
  for (const [field, value] of Object.entries(patch)) assertFieldValue(root, entity, field, value.trim())
  const existing = readOverride(root, entity, id)
  const diffs: FieldDiff[] = []
  for (const [field, next] of Object.entries(patch)) {
    const before = effectiveValue(existing, item, field)
    const after = next.trim()
    if (before === after) continue
    diffs.push({ field, label: fieldLabel(field), before, after })
  }
  return diffs
}

/**
 * Save a patch. Values equal to the current effective value are dropped, and
 * cleared fields move to `clear` while keeping their old value in source_value.
 */
export function saveOverride(
  root: string,
  entity: EntityType,
  id: string,
  patch: OverrideValues,
  options: { reason?: string } = {},
): { path: string; diff: FieldDiff[]; record: OverrideRecord } {
  if (!ID_PATTERN.test(id)) throw new Error('条目 id 只能用小写字母、数字和连字符')
  const item = itemsOf(root, entity).find((entry) => String(entry.id) === id)
  if (!item) throw new Error('条目不存在')
  assertEditable(entity, patch)
  for (const [field, value] of Object.entries(patch)) assertFieldValue(root, entity, field, value.trim())
  const existing = readOverride(root, entity, id)
  const diff = diffPatch(root, entity, id, patch)
  if (diff.length === 0) throw new Error('没有字段发生变化')

  const sourceValue: OverrideValues = { ...(existing?.source_value ?? {}) }
  const nextSet: OverrideValues = { ...(existing?.set ?? {}) }
  const clear = new Set(existing?.clear ?? [])

  for (const row of diff) {
    const original = text(item[row.field])
    if (row.after === original) {
      // Back to the source value: drop the override for this field entirely.
      delete nextSet[row.field]
      clear.delete(row.field)
      delete sourceValue[row.field]
      continue
    }
    if (!(row.field in sourceValue)) sourceValue[row.field] = original
    if (row.after === '') {
      delete nextSet[row.field]
      if (original !== '') clear.add(row.field)
    } else {
      nextSet[row.field] = row.after
      clear.delete(row.field)
    }
  }

  if (Object.keys(nextSet).length === 0 && clear.size === 0) {
    rmSync(overridePath(root, entity, id), { force: true })
    return {
      path: `data/overrides/${entity}/${id}.json`,
      diff,
      record: {
        schema_version: SCHEMA_VERSION,
        kind: entity,
        id,
        action: 'patch',
        reason: options.reason?.trim() || autoReason(diff),
        by: EDITOR,
        at: today(),
        source_value: sourceValue,
        set: {},
      },
    }
  }

  const record: OverrideRecord = {
    schema_version: SCHEMA_VERSION,
    kind: entity,
    id,
    action: 'patch',
    reason: options.reason?.trim() || autoReason(diff),
    by: EDITOR,
    at: today(),
    source_value: sourceValue,
    set: nextSet,
    ...(clear.size > 0 ? { clear: [...clear] } : {}),
  }
  return { path: writeOverride(root, entity, record), diff, record }
}

export function entityLabel(entity: EntityType): string {
  return ENTITY_LABELS[entity]
}

/** 省份名 → adcode；新增医院没填 adcode，只能从行政区字典里反查，写错会让省统计落空。 */
function adcodeForProvince(root: string, province: string): string {
  const file = readJson<{ items?: Array<Record<string, unknown>> }>(root, 'data/curated/provinces.json')
  const wanted = province.trim()
  const hit = (file.items ?? []).find(
    (item) => text(item.name) === wanted || text(item.short_name) === wanted,
  )
  if (!hit) throw new Error(`省份不在行政区字典：${wanted}；用全称或简称重填，例如「广西」或「广西壮族自治区」`)
  return text(hit.adcode)
}

export type SaveKind = 'patch' | 'insert'

/**
 * New records are filed in the same directory with action "insert" so the data
 * layer reads one place. A local id is required and source_value is omitted.
 * The loader validates inserts against the full schema, which has many required
 * structural fields; the console fills those defaults here and only asks the
 * editor for the content that humans actually write.
 */
/** Like OverrideValues, but multi-value fields (disorders) arrive as arrays. */
export type InsertValues = Record<string, string | string[]>

export function saveInsert(
  root: string,
  entity: EntityType,
  id: string,
  values: InsertValues,
  provenance: Provenance,
  options: { reason?: string } = {},
): { path: string; diff: FieldDiff[]; record: OverrideRecord } {
  if (!INSERT_ID_PATTERN.test(id)) throw new Error('新建条目的 id 必须以 local- 开头')
  const sourceUrl = (provenance.sourceUrl ?? '').trim()
  const quote = (provenance.quote ?? '').trim()
  // 只有线索需要出处链接：schema 里 source_url 是它们的必填项。
  // 医院和医生没有这个字段，硬要求只会逼人拿医院官网去凑，那是给引用原文找伪证。
  if (entity === 'reports' && !sourceUrl && !quote) {
    throw new Error('新建线索必须填写来源链接或原文引用：schema 要求 source_url')
  }
  const allowed = new Set([...EDITABLE[entity], ...INSERT_ONLY[entity]])
  for (const field of Object.keys(values)) {
    if (!allowed.has(field)) throw new Error(`新建条目不接受字段：${field}`)
  }

  const trimmed: Record<string, string> = {}
  const arrays: Record<string, string[]> = {}
  for (const [field, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      const list = value.map((item) => item.trim()).filter(Boolean)
      if (list.length > 0) arrays[field] = list
      continue
    }
    const next = value.trim()
    if (next !== '') trimmed[field] = next
  }
  let region = trimmed.hospital_region ?? ''
  const set: Record<string, unknown> = { id }
  if (entity === 'reports') {
    // 病症与阶段是语义字段：填错会把线索挂到错误的病上，宁可不存也不猜。
    const disorders = arrays.disorders ?? []
    if (disorders.length === 0) throw new Error('新增线索必须至少选择一个病症（病症不按默认值补）')
    for (const item of disorders) {
      if (!DISORDER_OPTIONS.includes(item)) throw new Error(`病症不在枚举内：${item}`)
    }
    const stage = trimmed.stage ?? ''
    if (!stage) throw new Error('新增线索必须选择阶段（阶段不按默认值补）')
    assertFieldValue(root, entity, 'stage', stage)
    const hospitalId = trimmed.hospital_id ?? ''
    if (!hospitalId) throw new Error('新增线索必须选择医院：只写机构名称不会挂到地图上')
    const hospital = itemsOf(root, 'hospitals').find((item) => String(item.id) === hospitalId)
    if (!hospital) throw new Error(`医院不存在：${hospitalId}`)
    // 数据契约里每条已发布线索都有名称（姓名格空时取诊室那一格），无名线索会挂不上任何卡片。
    const doctorName = (trimmed.doctor_name_raw ?? '').trim()
    if (!doctorName) throw new Error('新增线索必须填写医生姓名：姓名格空着的线索挂不上卡片')
    // 医院自带的名称与省份是引用事实，不靠人再抄一遍。
    if (!region) region = shortProvince(root, text(hospital.province) || text(hospital.city))
    if (region) assertFieldValue(root, entity, 'hospital_region', region)
    Object.assign(set, {
      platform: trimmed.platform || 'other',
      source_channel: 'manual',
      source_url: trimmed.source_url || sourceUrl,
      published_at_precision: 'unknown',
      disorders,
      stage,
      experience: null,
      evidence_quote: trimmed.evidence_quote || quote,
      evidence_source: 'other',
      verification: { level: 'unverified' },
      extraction: { tool: 'console', captured_at: today() },
      flags: { contains_minor: false, contains_selfharm_detail: false, sensitive: false },
      status: 'published',
      hospital_id: hospitalId,
      hospital_name_raw: text(hospital.name),
    })
    if (trimmed.doctor_name_raw) set.doctor_name_raw = trimmed.doctor_name_raw
    if (region) set.hospital_region = region
  } else if (entity === 'doctors') {
    Object.assign(set, {
      name: trimmed.name || '未填写',
      hospital_id: trimmed.hospital_id || '',
      department: trimmed.department || '',
      title: trimmed.title || '',
      credentials: [],
      profile_urls: [],
      specialties: [],
      official_sources: [],
    })
    if (trimmed.note) set.note = trimmed.note
    if (trimmed.evaluation) set.evaluation = trimmed.evaluation
  } else {
    const province = trimmed.province || ''
    if (!province) throw new Error('新建医院必须填写省份')
    // 医院没有坐标就没有图钉，所以这里不写 coordinates，留给 --query/--pick 写进 amap-manual.json。
    Object.assign(set, {
      name: trimmed.name || '未填写',
      aliases: [],
      adcode: trimmed.adcode || adcodeForProvince(root, province),
      province,
      city: trimmed.city || province,
      level: '未知',
      category: '其他',
      departments: ['未录入'],
      trauma_service: {
        cptsd_assessment: 'unknown',
        cptsd_bpd_diagnosis: 'unknown',
        icd11_practice: 'unknown',
        evidence: [],
      },
      coordinates: null,
      official_sources: [],
      last_verified_at: today(),
    })
  }

  const diff: FieldDiff[] = []
  for (const [field, next] of Object.entries(trimmed)) {
    diff.push({ field, label: fieldLabel(field), before: '', after: next })
  }
  if (entity === 'reports' && arrays.disorders) {
    diff.unshift({ field: 'disorders', label: fieldLabel('disorders'), before: '', after: arrays.disorders.join('、') })
  }
  if (entity === 'reports' && sourceUrl && !diff.some((row) => row.field === 'source_url')) {
    diff.unshift({ field: 'source_url', label: fieldLabel('source_url'), before: '', after: sourceUrl })
  }
  if (quote && !trimmed.evidence_quote && entity === 'reports') {
    diff.push({ field: 'evidence_quote', label: fieldLabel('evidence_quote'), before: '', after: quote })
  }

  const reason =
    options.reason?.trim() ||
    `新增${ENTITY_LABELS[entity]}：${snippet(quote || trimmed.name || sourceUrl || id, 40)}`
  const record: OverrideRecord = {
    schema_version: SCHEMA_VERSION,
    kind: entity,
    id,
    action: 'insert',
    reason,
    by: EDITOR,
    at: today(),
    set: set as OverrideValues,
  }
  return { path: writeOverride(root, entity, record), diff, record }
}

/** Delete locally: a tombstone record hides the source item, which is never removed. */
export function saveRemove(
  root: string,
  entity: EntityType,
  id: string,
  options: { reason?: string } = {},
): { path: string; record: OverrideRecord } {
  if (!ID_PATTERN.test(id)) throw new Error('条目 id 只能用小写字母、数字和连字符')
  const curated = itemsOf(root, entity).find((entry) => String(entry.id) === id)
  const existing = readOverride(root, entity, id)
  if (!curated && existing?.action !== 'insert') throw new Error('条目不存在')
  if (existing?.action === 'insert') {
    // A local insert has no upstream record, so deleting the file is the whole undo.
    rmSync(overridePath(root, entity, id), { force: true })
    return {
      path: `data/overrides/${entity}/${id}.json`,
      record: {
        schema_version: SCHEMA_VERSION,
        kind: entity,
        id,
        action: 'remove',
        reason: options.reason?.trim() || `删除本地新增${ENTITY_LABELS[entity]}：${id}`,
        by: EDITOR,
        at: today(),
        set: {},
      },
    }
  }
  const item = curated as Record<string, unknown>
  const title = titleOf(entity, { ...item, ...(existing?.set ?? {}) })
  const record: OverrideRecord = {
    schema_version: SCHEMA_VERSION,
    kind: entity,
    id,
    action: 'remove',
    reason: options.reason?.trim() || `删除${ENTITY_LABELS[entity]}：${snippet(title, 40)}`,
    by: EDITOR,
    at: today(),
    set: {},
  }
  return { path: writeOverride(root, entity, record), record }
}

/**
 * Saving a doctor name also rewrites every report that spells that name, because
 * test:data requires each referenced doctor to have a card at the same hospital.
 */
export function saveEntityOverride(
  root: string,
  entity: EntityType,
  id: string,
  patch: OverrideValues,
  options: { reason?: string } = {},
): { path: string; diff: FieldDiff[]; record: OverrideRecord; cascade: CascadeDiff[] } {
  const item = itemsOf(root, entity).find((entry) => String(entry.id) === id)
  if (!item) throw new Error('条目不存在')
  const existing = readOverride(root, entity, id)
  const oldName = effectiveValue(existing, item, 'name').trim()
  const saved = saveOverride(root, entity, id, patch, options)
  const cascade: CascadeDiff[] = []
  const newName = typeof patch.name === 'string' ? patch.name.trim() : ''
  if (entity === 'doctors' && oldName && newName && oldName !== newName) {
    for (const reportId of reportsForDoctor(root, oldName)) {
      const report = itemsOf(root, 'reports').find((entry) => String(entry.id) === reportId)
      if (!report) continue
      const current = effectiveValue(readOverride(root, 'reports', reportId), report, 'doctor_name_raw')
      const next = doctorTokens(current)
        .map((token) => (token === oldName ? newName : token))
        .join('、')
      if (next === current) continue
      const result = saveOverride(root, 'reports', reportId, { doctor_name_raw: next }, {
        reason: `级联：医生改名 ${oldName} → ${newName}，本线索的医生名同步`,
      })
      cascade.push({ reportId, before: current, after: next, path: result.path })
    }
  }
  return { ...saved, cascade }
}

/** Remove every report override that was written by a doctor rename. */
export function revertOverride(root: string, entity: EntityType, id: string): { reverted: true; path: string; cascade: CascadeDiff[] } {
  const record = readOverride(root, entity, id)
  const cascade: CascadeDiff[] = []
  if (record && entity === 'doctors') {
    const oldName = record.source_value?.name?.trim() ?? ''
    const newName = record.set.name?.trim() ?? ''
    if (oldName && newName && oldName !== newName) {
      for (const reportId of reportsForDoctor(root, newName)) {
        const report = itemsOf(root, 'reports').find((entry) => String(entry.id) === reportId)
        if (!report) continue
        const currentRecord = readOverride(root, 'reports', reportId)
        const current = effectiveValue(currentRecord, report, 'doctor_name_raw')
        if (!doctorTokens(current).includes(newName)) continue
        const next = doctorTokens(current)
          .map((token) => (token === newName ? oldName : token))
          .join('、')
        const result = saveOverride(root, 'reports', reportId, { doctor_name_raw: next }, {
          reason: `级联还原：医生名 ${newName} → ${oldName}`,
        })
        cascade.push({ reportId, before: current, after: next, path: result.path })
      }
    }
  }
  rmSync(overridePath(root, entity, id), { force: true })
  return { reverted: true, path: `data/overrides/${entity}/${id}.json`, cascade }
}

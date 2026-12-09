import type { Report } from '../../lib/schema.ts'
import { sanitizePublicFeedback, sourceRows, type SourceDocument, type SourceRow } from '../../scripts/import-kdocs.ts'

export type ReviewKind = 'new' | 'changed' | 'unchanged' | 'removed' | 'considered-delete' | 'unmatched-delete'

export type ReviewEntry = {
  id: string
  kind: ReviewKind
  source?: SourceRow
  previous?: {
    id: string
    hospital: string
    region: string
    doctor: string
    text: string[]
  }
  deletionRow?: number
  deletionValues?: string[]
  candidateIds?: string[]
  needsPrivacyReview?: boolean
}

function normalize(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, '').toLocaleLowerCase()
}

function identity(hospital: string, region: string, doctor: string): string {
  return [normalize(hospital), normalize(region), normalize(doctor.replace(/医生$/u, ''))].join('\u0000')
}

function previousRows(reports: Report[]): Array<NonNullable<ReviewEntry['previous']>> {
  const grouped = new Map<string, NonNullable<ReviewEntry['previous']>>()
  for (const report of reports) {
    const match = report.id.match(/^(kdocs-s\d+-r\d+|lead-[a-f0-9]{16}(?:-d\d+)?)(?:-p\d+)?$/u)
    if (!match) continue
    const rowId = match[1]
    const row = grouped.get(rowId) ?? {
      id: rowId,
      hospital: report.hospital_name_raw ?? '',
      region: report.hospital_region ?? '',
      doctor: report.doctor_name_raw ?? '',
      text: [],
    }
    const text = report.evidence_full_text ?? report.evidence_quote
    if (text && !row.text.includes(text)) row.text.push(text)
    grouped.set(rowId, row)
  }
  return [...grouped.values()]
}

function mayIdentifyAContributor(text: string): boolean {
  return /(?:我叫|本人叫|昵称|用户名|微信|qq号?|手机号|电话(?:号码)?\s*[：:=]|(?:加我|联系我)|身份证|住在|工作单位|具体地址|\b1[3-9]\d{9}\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/iu.test(text)
}

function deletionScore(values: Set<string>, entry: ReviewEntry): { score: number; exactScore: number } {
  const source = entry.source
  const previous = entry.previous
  if (!source && !previous) return { score: 0, exactScore: 0 }
  const score = (value: string | undefined, weight: number) => {
    const key = normalize(value ?? '')
    if (!key) return { score: 0, exact: 0 }
    if (values.has(key)) return { score: weight, exact: weight }
    const partial = [...values].some((item) => item.length >= 8 && (item.includes(key) || key.includes(item)))
    return { score: partial ? Math.max(1, weight - 2) : 0, exact: 0 }
  }
  const fields = source
    ? [source.hospital, source.doctor, source.region, source.department]
    : [previous!.hospital, previous!.doctor, previous!.region]
  const weights = source ? [5, 5, 1, 2] : [5, 5, 1]
  const comments = source?.comments ?? previous?.text ?? []
  const scored = [...fields.map((value, index) => score(value, weights[index])), ...comments.map((text) => score(text, 4))]
  return {
    score: scored.reduce((sum, item) => sum + item.score, 0),
    exactScore: scored.reduce((sum, item) => sum + item.exact, 0),
  }
}

export function reviewWorkbook(
  document: SourceDocument,
  reports: Report[],
  consideredRows: Array<{ row: number; values: string[] }>,
): ReviewEntry[] {
  const current = previousRows(reports)
  const currentByIdentity = new Map<string, typeof current>()
  for (const row of current) {
    const key = identity(row.hospital, row.region, row.doctor)
    currentByIdentity.set(key, [...(currentByIdentity.get(key) ?? []), row])
  }

  const incoming = sourceRows(document).filter((row) => row.comments.length > 0)
  const usedPrevious = new Set<string>()
  const entries: ReviewEntry[] = []
  for (const row of incoming) {
    const key = identity(row.hospital, row.region, row.doctor)
    const candidates = (currentByIdentity.get(key) ?? []).filter((previous) => !usedPrevious.has(previous.id))
    const text = row.comments.map(normalize)
    const exact = candidates.filter((previous) => previous.text.some((value) => text.includes(normalize(value)) || text.some((candidate) => normalize(value).includes(candidate))))
    const selected = exact.length === 1 ? exact[0] : candidates.length === 1 ? candidates[0] : undefined
    if (selected) usedPrevious.add(selected.id)
    const entry: ReviewEntry = {
      id: row.reportId,
      kind: !selected ? 'new' : exact.length === 1 ? 'unchanged' : 'changed',
      source: row,
      ...(selected ? { previous: selected } : candidates.length ? { candidateIds: candidates.map((candidate) => candidate.id) } : {}),
      needsPrivacyReview: row.comments.some(mayIdentifyAContributor),
    }
    entries.push(entry)
  }

  for (const row of current) {
    if (!usedPrevious.has(row.id)) entries.push({ id: row.id, kind: 'removed', previous: row })
  }

  for (const deletion of consideredRows) {
    const values = new Set(deletion.values.map(normalize).filter(Boolean))
    const ranked = entries.filter((entry) => entry.source)
      .map((entry) => ({ entry, ...deletionScore(values, entry) }))
      .filter((candidate) => candidate.score > 0)
      .sort((left, right) => right.score - left.score)
    const topScore = ranked[0]?.score ?? 0
    const top = ranked.filter((candidate) => candidate.score === topScore)
    const candidates = top.map((candidate) => candidate.entry)
    const confirmed = topScore > 0 && top.length === 1 && top[0].exactScore >= 4
    entries.push({
      id: 'delete-' + String(deletion.row),
      kind: confirmed ? 'considered-delete' : 'unmatched-delete',
      deletionRow: deletion.row,
      deletionValues: deletion.values,
      candidateIds: candidates.map((candidate) => candidate.id),
    })
  }

  return entries
}

export function applyWorkbookDecisions(
  document: SourceDocument,
  entries: ReviewEntry[],
  rawDecisions: Array<{ id: string; include: boolean; reviewed: boolean; comments: string[] }>,
  rawDeletions: Array<{ id: string; targetId: string }>,
  options: { ignoreDeletions?: boolean } = {},
): SourceDocument {
  const decisions = new Map(rawDecisions.map((decision) => [decision.id, decision]))
  const sourceEntries = entries.filter((entry) => entry.source)
  if (sourceEntries.some((entry) => {
    const decision = decisions.get(entry.id)
    if (!decision || decision.reviewed !== true || typeof decision.include !== 'boolean' ||
      !Array.isArray(decision.comments) || decision.comments.some((text) => typeof text !== 'string')) return true
    if (!decision.include) return false
    const publicComments = decision.comments.map((text) => sanitizePublicFeedback(text)).filter(Boolean)
    return publicComments.length === 0 || publicComments.some(mayIdentifyAContributor)
  })) throw new Error('逐条审核每行公开评价；纳入的评价须移除身份线索后再应用')

  const deletionTargets = new Map(rawDeletions.map((entry) => [entry.id, entry.targetId]))
  const excluded = new Set<string>()
  for (const entry of options.ignoreDeletions ? [] : entries.filter((item) => item.id.startsWith('delete-'))) {
    const candidates = entry.candidateIds ?? []
    const selected = deletionTargets.get(entry.id) ?? ''
    if (selected === 'none' && entry.kind === 'unmatched-delete') continue
    const targetId = selected || (entry.kind === 'considered-delete' && candidates.length === 1 ? candidates[0] : '')
    if (candidates.length && (!targetId || !candidates.includes(targetId))) {
      throw new Error('请为每条“考虑删除”记录选择唯一目标')
    }
    if (!candidates.length && targetId !== 'none') throw new Error('未匹配到记录时，请明确确认无需额外操作')
    const target = entries.find((candidate) => candidate.id === targetId)
    if (target?.source) {
      excluded.add(target.id)
      continue
    }
    if (!target?.previous) continue
    const exact = sourceEntries.filter((candidate) => candidate.source!.comments.some((text) =>
      target.previous!.text.some((previousText) => normalize(text) === normalize(previousText))))
    const matches = exact.length ? exact : sourceEntries.filter((candidate) => {
      const source = candidate.source!
      return identity(source.hospital, source.region, source.doctor) === identity(target.previous!.hospital, target.previous!.region, target.previous!.doctor)
    })
    if (matches.length > 1) throw new Error('删除目标对应多条新记录，请在预览中进一步区分')
    if (matches.length === 1) excluded.add(matches[0].id)
  }

  const next = structuredClone(document)
  for (const entry of sourceEntries) {
    const decision = decisions.get(entry.id)!
    const source = entry.source!
    const sheet = next.sheets.find((item) => item.name === source.sheet)
    const cells = sheet?.values[source.row - 1]
    if (!cells) continue
    const comments = decision.include && !excluded.has(entry.id)
      ? decision.comments.map((text) => sanitizePublicFeedback(text)).filter(Boolean)
      : []
    cells[5] = comments.map((text, index) => '匿名反馈' + String(index + 1) + '：' + text).join('\n\n')
  }
  next.feedback_reviewed = true
  next.captured_at = new Date().toISOString().slice(0, 10)
  return next
}

/**
 * 主线来源转写：KDocs 电子表格（工作表逐行，一名医生一行）。
 * 地区与医院只继承合并单元格；经人工核对为名单续行的空白机构另由本机审核映射补足。
 */
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { Doctor, Hospital, Report } from '../lib/schema.ts'
import { doctorsFileSchema, hospitalsFileSchema, reportsFileSchema } from '../lib/schema.ts'
import { CURATED_FILES, readJson, writeJson } from './lib/paths.ts'
import { LOCATION_EVIDENCE, linkLocationReports, locatedHospitalId, locationName } from './lib/amap.ts'
import type { LocationRun } from './lib/amap.ts'
import { hospitalsFromRun, pendingHospitalId, pendingHospitals, withManualCoordinates } from './lib/hospitals.ts'
import { applyStoredOverrides } from './lib/overrides.ts'
import { readManualLocations } from './lib/locations.ts'

/**
 * 主线批次标识。原表地址与表名都不进仓库：这串只用来判断「定位证据属于哪一轮转写」，
 * 不含分享 id，也不含表名，读者拿它拼不出原表。
 */
export const SOURCE_BATCH = 'sheet-2026-11-27'
export const SOURCE_CAPTURE = 'data/evidence/kdocs/2026-11-27/document.json'

export type SourceMerge = { r1: number; c1: number; r2: number; c2: number }
export type SourceSheet = { index: number; name: string; rows: number; cols: number; values: string[][]; merges?: SourceMerge[]; source_row_offset?: number }
export type SourceDocument = {
  title: string
  url: string
  captured_at: string
  /** 表格自身的最后修改时间；重抓时与 captured_at 一起写入，便于判断快照是否落后于线上 */
  document_updated_at?: string
  office_type: string
  reading_method: string
  sheets: SourceSheet[]
  region_mode?: 'explicit'
  feedback_reviewed?: true
  public_messages_reviewed?: true
  doctor_rosters?: { sheet: string; row: number; names: string[] }[]
  hospital_continuations?: { sheet: string; row: number; anchor_row: number; evidence: string[] }[]
}
export function readReviewedSourceDocument(): SourceDocument {
  const document = readJson<SourceDocument>(SOURCE_CAPTURE)
  if (document.feedback_reviewed !== true || document.public_messages_reviewed !== true) {
    throw new Error('请先在本机维护台完成公开消息和患者反馈审核，再运行数据管线')
  }
  return document
}
const SHEET_DISORDERS: Record<string, Report['disorders']> = {
  cptsd: ['cptsd'],
  'osdd-did': ['osdd', 'did'],
  人格障碍有repo: ['pd'],
}

/** 姓名格里的状态附注（触发风险、目前已离职等），与姓名分开保存。 */
const NAME_ANNOTATION = /[（(]([^）)]*)[）)]/gu

/** 科室、团队、专病门诊等非个人条目，不能当成医生。 */
const NON_PERSON = /团队|课题组|专家会诊|专病门诊|会诊$|门诊$/u

/** 句子级说明（科室介绍）会被当成线索正文，而不是医生姓名。 */
const SENTENCE = /[。；，、]/u

/** 「诊断：」「费用：」之类的正文前缀不是署名，剥署名时必须跳过。 */
const LABEL_PREFIX = /^(?:诊断|结论|结果|费用|价格|挂号|注意|补充|更新|回复|地址|电话|时间|门诊|备注|提示)$/u

function clip(text: string, limit: number): string {
  if (text.length <= limit) return text
  return `${text.slice(0, limit - 1).trimEnd()}…`
}

/**
 * 带冒号也不代表人名：「回复 momo : …」「补一个费用前提：…」「repo：…」都是正文里的标注，
 * 原表里这类前缀常和昵称挤在同一格，当成署名切开会切出一条只剩昵称的假评价。
 */
const NOT_A_NAME = /^(?:回复|补充|补一个|补个|更新|说明|repo|搬运|转发|来源|前言|前提|费用|价格|挂号|诊断|结论|时间|地址|电话|注意|提示|备注)/iu

/**
 * 「补一个费用前提：……」「回复 momo : ……」这类自带标注的行：不是署名，但常用来另起一段。
 * 当成署名会切出假评价，完全并进上一段又会把一段独立的经历埋进全文里——`cptsd` 第 33 行的费用段
 * 就是这么消失的。所以它既不当人名，也不丢，只作为新一段的起点，文字照原样留在段首。
 */
const ANNOTATION_LINE = /^(?:回复|补充|补一个|补个|更新|说明|repo|搬运|转发|来源|前言|前提|费用|价格|挂号|诊断|结论|时间|地址|电话|注意|提示|备注)[^：:\n]{0,20}[：:]/u

/** 一行开头的「昵称:」：署名。剥掉名字，只留正文。 */
function splitSpeaker(line: string): { speaker: string; rest: string } | null {
  const match = line.match(/^([^\s：:][^：:]{0,23})\s*[：:]\s*(.*)$/u)
  if (!match) return null
  const speaker = match[1].trim()
  if (!speaker || LABEL_PREFIX.test(speaker)) return null
  if (NOT_A_NAME.test(speaker) || /\s/u.test(speaker)) return null
  // 带句读的不是昵称，是正文里的一句话
  if (/[。！？；，、!?]/u.test(speaker)) return null
  return { speaker, rest: match[2].trim() }
}

/** 反馈日期可能单独占一段，不能当成一条只有日期的评价。 */
const DATE_ONLY = /^(?:反馈日期\s*[：:]\s*)?20\d{2}(?:[.\-/年]\d{1,2}(?:月)?(?:日)?)?[.。]?$/u

function dateOnly(text: string): string | null {
  const trimmed = text.trim()
  if (!DATE_ONLY.test(trimmed)) return null
  return trimmed.replace(/^反馈日期\s*[：:]\s*/u, '')
}

/**
 * 整格第一行常常只有发帖人昵称（原表里不带冒号）。这种行不入库，但要先认出它，
 * 否则它会变成一条只有两个字的假评价——「尘尘」那样。
 * 短评（「避雷」）也可能长得一样，所以调用处还要求这格后面有「X：」形态的行。
 */
function isBareSpeaker(line: string): boolean {
  if (line.length > 12) return false
  if (/[：:\s。！？；，、!?]/u.test(line)) return false
  return !LABEL_PREFIX.test(line)
}

/**
 * 长句末尾又跟了一句「。昵称: 正文」：同一个人写完后别人接着在同一段里回复。
 * 表格里常见这种挤在一起的写法，靠它才能把两个人的话分开。
 */
function splitTrailingSpeaker(line: string): { head: string; speaker: string; rest: string } | null {
  const match = line.match(/^([\s\S]*?[。！？!?…」】）)])\s*([^\s：:，。！？]{1,16})\s*[：:]\s*([\s\S]*)$/u)
  if (!match) return null
  const speaker = match[2].trim()
  if (!speaker || LABEL_PREFIX.test(speaker)) return null
  return { head: match[1].trim(), speaker, rest: match[3].trim() }
}

/** 去掉包裹引号、引用树前缀与多余空行；不保留任何作者标识。 */
function cleanCommentText(text: string): string {
  return text
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map(source => source.trim()
      .replace(/^"+(.*?)"+$/u, '$1')
      // 论坛引用树：└ [09-18] [建设全国就诊地图] 昵称: 回复 对象 : 正文
      .replace(/^└\s*(?:\[[^\]]*\]\s*)*(?:[^\s：:]{1,20})\s*[：:]\s*回复\s*(?:[^：:\n]{1,20})\s*[:：]\s*/u, '')
      .trim())
    .filter(Boolean)
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

function redactContactDetails(text: string): string {
  return text
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/giu, '〔联系方式已隐去〕')
    .replace(/https?:\/\/\S+/giu, '〔链接已移除〕')
    .replace(/(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d{9}(?!\d)/gu, '〔联系方式已隐去〕')
    .replace(/(?:微信(?:号)?|WeChat|QQ号?|手机号|电话|联系方式)\s*[：:=]?\s*[A-Za-z0-9_-]{4,}/giu, '〔联系方式已隐去〕')
    .replace(/@[\p{L}\p{N}_-]{2,}/gu, '〔账号已隐去〕')
}

/** 备注是公开简介或就诊说明，不是患者发言；仍要经过同一套联系方式清理。 */
export function sanitizeDoctorNote(text: string): string {
  const cleaned = redactContactDetails(text.replace(/\r\n?/gu, '\n')).trim()
  return /^[?？。、，,;；\s]+$/u.test(cleaned) ? '' : cleaned
}

export function sanitizePublicFeedback(text: string): string {
  return redactContactDetails(cleanCommentText(text))
}

/**
 * 按署名把一格评价切成一条条发言。
 *
 * 表格里一格常挤着好几个人：cptsd 第 4 行（梁红）里有劳拉、可颂可颂🥐、小红薯674205EE、神盾局星际巡察员，
 * 第 6 行（王晓莹）里有五个人。并成一条会让读者以为是一个人的完整经历，也看不出是几条评价。
 *
 * 每次出现署名都开始一条独立反馈；该反馈后续未署名的换行仍属于这一条。
 * 署名本身只用于切分，不入库；公开数据不保留作者标识。
 */
export function evaluationComments(raw: string): string[] {
  const rawLines = raw.replace(/\r\n?/gu, '\n').split('\n').map(line => line.trim())
  const nonEmpty = rawLines.filter(Boolean)
  if (!nonEmpty.length) return []
  // 首行只有昵称、后面又跟着「X：」形态的行：那是署名，剥掉，别让它变成一条假评价。
  const leadingName = isBareSpeaker(nonEmpty[0]) && nonEmpty.slice(1).some(line => /^[^\r\n]{1,24}[：:]/u.test(line))
  const lines = rawLines.slice()
  if (leadingName) {
    const first = lines.findIndex(Boolean)
    if (first >= 0) lines.splice(first, 1)
  }
  while (lines.length && !lines[0]) lines.shift()
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  if (!lines.length) return []

  const contentLines = lines.filter(Boolean)
  const marked = contentLines.some(line => splitSpeaker(line) || ANNOTATION_LINE.test(line))
  // 空行是维护者分开不同反馈的明确边界；没有署名也没有空行时，多行仍是同一条长评。
  const separated = lines.some((line, index) => !line && index > 0 && index < lines.length - 1 && lines[index - 1] && lines[index + 1])
  if (!marked && !separated) {
    const text = sanitizePublicFeedback(contentLines.join('\n'))
    return text && !dateOnly(text) ? [text] : []
  }

  type Block = { speaker: string | null; lines: string[] }
  const blocks: Block[] = []
  let current: Block | null = null
  const blockFor = (speaker: string | null): Block => {
    const block: Block = { speaker, lines: [] }
    blocks.push(block)
    return block
  }
  for (const line of lines) {
    if (!line) {
      if (current?.lines.length) current = null
      continue
    }
    const head = splitSpeaker(line)
    if (head) {
      current = blockFor(head.speaker)
      if (head.rest) current.lines.push(head.rest)
      continue
    }
    // 标注行另起一段；整格开头的标注（current 还空）不算分段，它本来就是那一段的正文。
    if (ANNOTATION_LINE.test(line) && current && current.lines.length) {
      current = blockFor(null)
      current.lines.push(line)
      continue
    }
    const tail: { head: string; speaker: string; rest: string } | null = current ? splitTrailingSpeaker(line) : null
    if (tail) {
      // 「……避雷。可颂可颂🥐: 补充：……」：前一句归上一位，后一句换人
      if (current) current.lines.push(tail.head)
      current = blockFor(tail.speaker)
      if (tail.rest) current.lines.push(tail.rest)
      continue
    }
    if (!current) current = blockFor(null)
    current.lines.push(line)
  }
  const comments: string[] = []
  for (const block of blocks) {
    const text = sanitizePublicFeedback(block.lines.join('\n'))
    if (!text) continue
    const date = dateOnly(text)
    if (date) {
      const previous = comments.pop()
      if (previous) comments.push(`${previous}\n反馈日期：${date}`)
      continue
    }
    comments.push(text)
  }
  return comments
}

function splitName(cell: string): { name: string; annotations: string[] } {
  const annotations = [...cell.matchAll(NAME_ANNOTATION)].map(match => match[1].trim()).filter(Boolean)
  const name = cell.replace(NAME_ANNOTATION, '').replace(/\s+/gu, ' ').trim()
    .replace(/\s*等$/u, '').replace(/医生$/u, '').trim()
  return { name, annotations }
}

function rosterNames(name: string): string[] {
  const parts = name.split(/[、，,/]+/u).map(part => part.trim()).filter(Boolean)
  if (parts.length < 2) return []
  if (parts.some(part => part.length > 24 || SENTENCE.test(part) || NON_PERSON.test(part))) return []
  return parts
}

/**
 * 姓名格里写的不是人名时（专病门诊、课题组、团队、会诊、整段科室介绍），
 * 它仍然是这一行的主体名称，照原文上卡；写得像一句话时取首个分句，最多 40 字。
 * 整段原文另行留在该行的线索里，不因为取名而丢字。
 */
function subjectName(text: string): string {
  const trimmed = text.replace(/\s+/gu, ' ').trim()
  const head = trimmed.split(/[。；，、]/u)[0]?.trim() ?? ''
  return clip(head || trimmed, 40)
}

export type SourceRow = {
  reportId: string
  sheet: string
  /** Excel 行号（1 起，含表头） */
  row: number
  region: string
  hospital: string
  /** 诊室：只对具体医生写；姓名格不是人名时留空，界面按「无」呈现 */
  department: string
  /** 这一行的主体名称：姓名格里的个人姓名，或姓名格写的那串原文（专病门诊、课题组、团队、会诊） */
  doctor: string
  /** 这条线索应记的全部名称：默认就是姓名格里的内容，人工修正行会补上被评价点到的人 */
  doctors: string[]
  /** 姓名格原文。不是人名时它既是主体名称也是这一行的原文，整段留在线索里 */
  label: string
  /** 姓名格里的状态附注（「（特需）」「（退休）」），单独存放，切段时挂到同一行的发言上 */
  annotation: string
  /** 备注：官方简介、挂号方式这类对整行的说明，不是某一位用户的发言 */
  note: string
  /** 表头明确标为公开消息的原文；与评价分列，按原行单独发布。 */
  publicMessage: string
  /** 评价按署名切出的独立发言；署名不进入公开数据，续行留在对应发言里。 */
  comments: string[]
  disorders: Report['disorders']
}

/**
 * 合并单元格在 xlsx 里只有左上角带值，其余格子是空的。
 * 这里还原出「每个被合并覆盖的格应该显示成什么」，用来区分「inherit 自上面一格」与「本来就没写」。
 */
function mergedValues(sheet: SourceSheet): Map<string, string> {
  const inherited = new Map<string, string>()
  for (const range of sheet.merges ?? []) {
    const anchor = (sheet.values[range.r1 - 1]?.[range.c1 - 1] ?? '').trim()
    if (!anchor) continue
    for (let row = range.r1; row <= range.r2; row++) {
      for (let col = range.c1; col <= range.c2; col++) {
        if (row === range.r1 && col === range.c1) continue
        inherited.set(`${row},${col}`, anchor)
      }
    }
  }
  return inherited
}

/**
 * Split source rows into leads and clinician records. Unmerged locations inherit only through a reviewed roster-continuation map.
 */
export function sourceRows(document: SourceDocument): SourceRow[] {
  const rows: SourceRow[] = []
  const continuations = new Map(document.hospital_continuations?.map(item => [item.sheet + ':' + item.row, item]))
  const rosters = new Map(document.doctor_rosters?.map(({ sheet, row, names }) => [`${sheet}:${row}`, names]))
  const reportIds = new Map<string, number>()
  for (const sheet of document.sheets) {
    const merged = mergedValues(sheet)
    const headers = (sheet.values[0] ?? []).map(cell => (cell ?? '').trim())
    const publicMessageColumn = headers.indexOf('公开消息')
    const noteColumn = headers.indexOf('备注')
    for (let index = 1; index < sheet.values.length; index++) {
      const cells = sheet.values[index].map(cell => (cell ?? '').trim())
      if (!cells.some(Boolean)) continue
      if (cells[0].includes('以下待搜索')) break
      if (cells[0] === '地区' && cells[1] === '医院名称' && (cells[2] === '' || cells[2] === '诊室') && cells[3]?.startsWith('姓名')) continue
      const sheetRow = index + 1
      const excelRow = sheetRow + (sheet.source_row_offset ?? 0)
      const inherited = (col: number) => merged.get(`${sheetRow},${col}`) ?? ''
      const continuation = continuations.get(sheet.name + ':' + excelRow)
      let continuationRegion = ''
      let continuationHospital = ''
      if (continuation) {
        const anchorSheetRow = continuation.anchor_row - (sheet.source_row_offset ?? 0)
        const anchorCells = sheet.values[anchorSheetRow - 1]?.map(cell => (cell ?? '').trim()) ?? []
        continuationRegion = anchorCells[0] || merged.get(String(anchorSheetRow) + ',1') || ''
        continuationHospital = anchorCells[1] || merged.get(String(anchorSheetRow) + ',2') || ''
        if (!continuationHospital || cells[1] || !continuation.evidence.length) {
          throw new Error('名录续行审核映射无效：' + sheet.name + ' 第 ' + excelRow + ' 行')
        }
      }
      const region = (cells[0] || inherited(1) || continuationRegion).replace(/\p{Cf}/gu, '').trim()
      const hospital = (cells[1] || inherited(2) || continuationHospital).replace(/\p{Cf}/gu, '').trim()
      const departmentCell = cells[2] || inherited(3)
      const nameCell = (cells[3] ?? '').replace(/\p{Cf}/gu, '').trim().replace(/^[、，,]+|[、，,]+$/gu, '').trim()
      const { name, annotations } = splitName(nameCell)
      const roster = rosters.get(`${sheet.name}:${excelRow}`) ?? rosterNames(name)
      const isPerson = Boolean(roster?.length) || (!!name && name.length <= 24 && !SENTENCE.test(name) &&
        !NON_PERSON.test(name) && name !== departmentCell)
      // 姓名格写的不是人名时（专病门诊、课题组、团队、会诊、整段科室介绍），
      // 它在这一行里就是「谁」的位置：照原文当名称上卡，不因为是科室或团队就丢掉这条反馈。
      // 姓名格空着而 C 列有诊室时（武汉二七院区那一行），这一行的「谁」就是那句诊室，
      // 否则这条反馈挂不上任何卡片。
      const subjectCell = name || departmentCell
      const entity = isPerson ? name : subjectCell ? subjectName(subjectCell) : ''
      // 诊室只跟着具体医生填。姓名格没有具体医生时，C 列那句话要么就是这个名称本身，
      // 要么是这一行的科室归属，写成「门诊」会让读者以为找到了能挂号的门诊。
      const department = isPerson ? departmentCell : ''
      const annotation = annotations.length ? `（${annotations.join('，')}）` : ''
      const comments = evaluationComments(cells[5] ?? '')
      const noteCell = noteColumn >= 0
        ? (cells[noteColumn] ?? '').trim()
        : publicMessageColumn < 0 ? (cells[4] ?? '').trim() : ''
      const baseId = createHash('sha256').update(JSON.stringify([region, hospital, department, nameCell, comments])).digest('hex').slice(0, 16)
      const occurrence = (reportIds.get(baseId) ?? 0) + 1
      reportIds.set(baseId, occurrence)
      const reportId = 'lead-' + baseId + (occurrence > 1 ? '-d' + occurrence : '')
      rows.push({
        reportId,
        sheet: sheet.name,
        row: index + 1,
        region,
        hospital,
        department,
        doctor: roster?.length ? roster.join('、') : entity,
        doctors: roster?.length ? roster : (entity ? [entity] : []),
        // 姓名格原文：整段科室介绍被截成名称后，原文仍留在这一行的线索里。
        label: isPerson ? '' : name,
        annotation,
        note: sanitizeDoctorNote(noteCell),
        publicMessage: publicMessageColumn >= 0 ? redactContactDetails((cells[publicMessageColumn] ?? '').trim()) : '',
        comments,
        disorders: SHEET_DISORDERS[sheet.name] ?? ['other'],
      })
    }
  }
  return rows
}

/**
 * 一行里的线索：备注一条，评价里每一位用户各一条。
 *
 * 备注是官方简介、挂号方式这类对整行的说明，没有具体发言人，单独成条；
 * 评价里一格常挤着好几个人（cptsd 第 4 行有四位，第 6 行有五位），
 * 并成一条会让读者以为这是一个人的完整经历，也数不出到底有几个人反馈过。
 *
 * 附注与引用符号不是发言：「（特需）」「（退休）」是姓名格里的状态，
 * 「└」「09-16」是引用树和日期戳，「朱鸿儒 课题组」是姓名格的团队名。
 * 它们挂在第一条线索前，既不丢原文，也不各自占一条内容单薄的线索。
 */
/**
 * 备注格里转述第三方平台的专长介绍，例如「第三方页面显示擅长人格障碍、多重人格」。
 *
 * 这句话说的是这家医院或平台怎么写这位医生，不是病友的就诊经历。
 * 把它当一条线索，等于拿宣传语当病友的话——和「不把 source_topics 当诊断」是同一类错。
 * 所以它不生成线索，只解析成医生档案的 `specialties`；原文留在 `note` 里当出处。
 */
const THIRD_PARTY_NOTE = /^第三方页面显示(?:擅长)?[：:]?\s*(.+)$/u

/**
 * 从平台专长介绍里取出专长名。
 * 原句常带尾巴（「等疾病的诊治」「等，出版有《…》等书籍」），先剥尾巴再按顿号、逗号切；
 * 一项超过 24 字的不像专长名，丢弃，宁可少录也不把整句塞进档案。
 */
export function specialtiesFromNote(note: string): string[] {
  const match = note.trim().match(THIRD_PARTY_NOTE)
  if (!match) return []
  const body = match[1]
    .replace(/等疾病的?诊治[。.]?$/u, '')
    .replace(/[，,]\s*出版.*$/u, '')
    .replace(/等[。.]?$/u, '')
  return body
    .split(/[、，,]/u)
    .map(part => part.trim().replace(/^[“"「『]/u, '').replace(/[”"」』]$/u, ''))
    .filter(part => part.length > 0 && part.length <= 24)
}

export function reportsFromDocument(document: SourceDocument): Report[] {
  const items: Report[] = []
  for (const row of sourceRows(document)) {
    const contents: { text: string; type: 'public_message' | 'patient_feedback'; id: string }[] = [
      ...(document.public_messages_reviewed && row.publicMessage
        ? [{ text: row.publicMessage, type: 'public_message' as const, id: `${row.reportId}-m1` }]
        : []),
      ...row.comments.map((text, index) => ({
        text,
        type: 'patient_feedback' as const,
        id: index === 0 ? row.reportId : `${row.reportId}-p${index + 1}`,
      })),
    ]
    contents.forEach(({ text: segment, type, id }) => {
      const quote = clip(segment, 200)
      items.push({
        id,
        lead_type: type,
        platform: 'web',
        source_channel: type === 'public_message' ? 'public_web' : 'browser_session',
        published_at_precision: 'unknown',
        ...(row.region ? { hospital_region: row.region } : {}),
        hospital_name_raw: row.hospital,
        ...(row.department ? { department: row.department } : {}),
        ...(row.doctors.length ? { doctor_name_raw: row.doctors.join('、') } : {}),
        disorders: row.disorders,
        ...(row.sheet.startsWith('人格障碍') ? { source_topics: ['人格障碍'] } : {}),
        stage: 'unknown',
        experience: null,
        evidence_quote: quote,
        // 只有这一行比 200 字长时才单独存全文；与引文相同就不写，免得「展开原文」点了没变化。
        ...(segment.length > quote.length ? { evidence_full_text: clip(segment, 2000) } : {}),
        evidence_source: 'article',
        verification: { level: 'unverified' },
        extraction: { tool: 'maintainer-workbook-import', captured_at: document.captured_at.slice(0, 10) },
        flags: { contains_minor: false, contains_selfharm_detail: false, sensitive: false },
        // 姓名格写的是专病门诊、课题组、团队、专家会诊或整段科室介绍时，这一行照样是线索：
        // 姓名格那串原文就是它的名称，按原文上卡；诊室留空（界面显示「无」），
        // 免得把 C 列那句话又说成一处可以挂号的「门诊」。
        status: 'published',
      })
    })
  }
  return items
}

/** 病症标签的展示顺序：合并后取并集时按源文档的排列（cptsd → osdd/did → 人格障碍）。 */
const DISORDER_ORDER: Report['disorders'] = ['cptsd', 'bpd', 'osdd', 'did', 'ptsd', 'pd', 'other']

const normalizedReportText = (report: Report) => (report.evidence_full_text ?? report.evidence_quote ?? '').replace(/\s+/gu, '')

/**
 * 同一段反馈可能被维护者复制到两张工作表，两张表的病症标签不同，正文完全一致。
 * 只合并「同一机构、同一医生、同一类型、正文完全相同」的记录，并取病症标签的并集；
 * 同一医生的不同反馈即使来自同一行，也继续各占一条。
 */
export function mergeExactDuplicateReports(
  reports: Report[],
  hospitalKey: (report: Report) => string = report => report.hospital_name_raw ?? '',
): Report[] {
  const merged: Report[] = []
  const indexByKey = new Map<string, number>()
  for (const report of reports) {
    const key = [
      report.lead_type ?? '',
      hospitalKey(report),
      report.doctor_name_raw ?? '',
      normalizedReportText(report),
    ].join('\u0000')
    const index = indexByKey.get(key)
    if (index === undefined) {
      indexByKey.set(key, merged.length)
      merged.push(report)
      continue
    }
    const existing = merged[index]
    // 同一张表里两条文字相同的短评可能是两位患者分别写的，不合并；
    // 跨表复制则一定带着不同的病症标签（cptsd / osdd-did / 人格障碍）。
    if (existing.disorders.length === report.disorders.length &&
      existing.disorders.every((id, i) => id === report.disorders[i])) {
      merged.push(report)
      continue
    }
    merged[index] = {
      ...existing,
      disorders: DISORDER_ORDER.filter(id => existing.disorders.includes(id) || report.disorders.includes(id)),
      ...(existing.source_topics || report.source_topics
        ? { source_topics: [...new Set([...(existing.source_topics ?? []), ...(report.source_topics ?? [])])] }
        : {}),
    }
  }
  return merged
}

/** 判为重复所需的最短连续共享片段：短于此长度的重合只是「态度好」这类常见短语撞车。 */
const ECHO_MIN_SHARED = 20

/** 判为重复所需的共享片段占评价长度的比例。 */
const ECHO_MIN_RATIO = 0.7

/** 两段文本的最长连续公共子串长度；入参已去空白，按字符比对。 */
function longestSharedRun(left: string, right: string): number {
  if (!left || !right) return 0
  let best = 0
  let previous = new Array<number>(right.length + 1).fill(0)
  for (let i = 1; i <= left.length; i++) {
    const current = new Array<number>(right.length + 1).fill(0)
    for (let j = 1; j <= right.length; j++) {
      if (left[i - 1] !== right[j - 1]) continue
      const run = previous[j - 1] + 1
      current[j] = run
      if (run > best) best = run
    }
    previous = current
  }
  return best
}

/**
 * 评价是不是这位医生某条线索原文的复制。
 * 前端只拿到截断到 200 字的引文，在浏览器里比对会漏判（评价可能落在原文中段），所以判定放在这里。
 *
 * 判据是「最长连续共享片段 ≥20 字，且 ≥ 评价长度的 70%」：
 * - 只要求整段相等会漏掉「评价比原文多一句结尾」的情况；
 * - 只要求占比会误伤 12–18 字的短评价——整段都在原文里、占比 100%，其实只是「态度好」这类短语撞车，
 *   隐藏它等于吞掉一条真实评价。
 *
 * 任一方向整段包含仍算重复：原文被评价整段吞进去、或评价是原文的一截，
 * 两种情况下读者点开看到的都是同一段话，比例判据会低估它们。
 */
function evaluationEchoesReport(evaluation: string, texts: string[]): boolean {
  const probe = evaluation.replace(/\s+/gu, '')
  if (probe.length < ECHO_MIN_SHARED) return false
  const threshold = Math.max(ECHO_MIN_SHARED, probe.length * ECHO_MIN_RATIO)
  return texts.some((text) => {
    const source = text.replace(/\s+/gu, '')
    if (!source) return false
    if (source.includes(probe) || probe.includes(source)) return true
    return longestSharedRun(probe, source) >= threshold
  })
}

/**
 * 医生档案只承载与个人绑定的字段：诊室取首次出现的非空值，评价逐条保留。
 * 同一医生可能有多条独立反馈；只合并正文完全相同的重复，不同正文一律保留。
 * 表里没写的字段一律留空，界面按「无」呈现；不写「未录入」这类录入过程用语。
 * 人工补上的姓名叫（DOCTOR_NAME_FIXES）只进线索，不在这里新建档案：
 * 被提到的人不该继承别人那一行的评价。
 */
export function doctorsFromDocument(document: SourceDocument, reports: Report[], run?: LocationRun): Doctor[] {
  const hospitalOf = new Map(reports.map(report => [report.id, report.hospital_id]))
  const hospitalsOf = new Map(reports.map(report => [report.id, report.hospital_ids ?? []]))
  const survivingReportIds = new Set(reports.map(report => report.id))
  const generatedReportIds = new Set(reportsFromDocument(document).map(report => report.id))
  // 跨表合并会把后面那行的线索并进前一行，后一行的 id 就不再出现在 reports 里。
  // 那一行的医生仍然存在（他确实在这家机构出诊），所以按机构名与地区兜底找同一家机构。
  const hospitalByName = new Map<string, string>()
  // 一行里唯一能当线索的东西不进口语时（例如备注只写了平台专长介绍），这一行不产生线索，
  // 但那位医生仍然在这家机构出诊。定位依据里有原文机构名到落点的对应，用它兜住这些人，
  // 否则他们会连同机构一起从档案里消失——医生数会跟着线索数掉，而这两位本来就该在。
  for (const result of run?.results ?? []) {
    if (result.status !== 'geocoded' || !result.chosen) continue
    hospitalByName.set(`${result.name}\u0000${result.region}`, `kdocs-amap-${result.chosen.id.toLowerCase()}`)
  }
  const hospitalFallback = new Map<string, string[]>()
  for (const [key, id] of hospitalByName) {
    const name = key.split('\u0000')[0]
    hospitalFallback.set(name, [...(hospitalFallback.get(name) ?? []), id])
  }
  const hospitalIdFor = (name: string, region: string): string | undefined => {
    if (run) return locatedHospitalId({ name, region }, run)
    const exact = hospitalByName.get(name + '\u0000' + region)
    if (exact) return exact
    const ids = [...new Set(hospitalFallback.get(name) ?? [])]
    return !region && ids.length === 1 ? ids[0] : undefined
  }
  // 一位医生的线索原文：姓名栏可能是「甲、乙」，两位都要拿到这条线索的正文。
  const textsByDoctor = new Map<string, string[]>()
  for (const report of reports) {
    if (!report.hospital_id) continue
    const key = `${locationName(report.hospital_name_raw!, report.department, report.evidence_full_text ?? report.evidence_quote)}\u0000${report.hospital_region ?? ''}`
    if (!hospitalByName.has(key)) hospitalByName.set(key, report.hospital_id)
    const text = [report.evidence_quote, report.evidence_full_text ?? ''].join('\n')
    for (const name of (report.doctor_name_raw ?? '').split('、').map(part => part.trim()).filter(Boolean)) {
      const doctorKey = `${report.hospital_id}\u0000${name}`
      const texts = textsByDoctor.get(doctorKey)
      if (texts) texts.push(text)
      else textsByDoctor.set(doctorKey, [text])
    }
  }
  const groups = new Map<string, {
    hospitalId: string
    name: string
    department: string
    disorders: Report['disorders']
    note: string
    evaluations: { text: string; source: string }[]
  }>()
  for (const row of sourceRows(document).flatMap(row => row.doctors.map(doctor => ({ ...row, doctor })))) {
    if (!row.doctor) continue
    const multiSite = run?.multi_site_doctors?.find(item => item.source_name === row.hospital && item.source_region === row.region)
    const reportHospitalId = hospitalOf.get(row.reportId)
    const reportHospitalIds = hospitalsOf.get(row.reportId) ?? []
    const fallbackId = reportHospitalId ?? hospitalIdFor(locationName(row.hospital, row.department, row.comments.join('\n')), row.region)
    const locations = multiSite?.locations.length
      ? multiSite.locations.map(location => location.hospital_id)
      : [fallbackId ?? pendingHospitalId(locationName(row.hospital, row.department, row.comments.join('\n')), row.region)]
    for (const hospitalId of new Set(locations)) {
      const key = `${hospitalId}\u0000${row.doctor}`
      const group = groups.get(key) ?? {
        hospitalId,
        name: row.doctor,
        department: '',
        disorders: [],
        note: '',
        evaluations: [],
      }
      if (!group.department && row.department) group.department = row.department
      if (!group.note && row.note) group.note = row.note
      group.disorders = DISORDER_ORDER.filter(id => group.disorders.includes(id) || row.disorders.includes(id))
      // A multi-site row identifies the clinician at each facility, but does not identify where the visit occurred.
      if (!multiSite || reportHospitalId === hospitalId || reportHospitalIds.includes(hospitalId)) {
        for (const [index, comment] of row.comments.entries()) {
          const commentReportId = index === 0 ? row.reportId : `${row.reportId}-p${index + 1}`
          // 已合并或已撤下的线索不再贡献评价；同一医生其他行里的同文评价仍然保留。
          if (generatedReportIds.has(commentReportId) && !survivingReportIds.has(commentReportId)) continue
          group.evaluations.push({ text: comment, source: 'maintainer-workbook' })
        }
      }
      groups.set(key, group)
    }
  }
  return [...groups.values()].map(group => {
    const echoes = group.evaluations.some(item => evaluationEchoesReport(
      item.text,
      textsByDoctor.get(`${group.hospitalId}\u0000${group.name}`) ?? [],
    ))
    return {
      id: `kdocs-doctor-${createHash('sha1').update(`${group.hospitalId}\u0000${group.name}`).digest('hex').slice(0, 12)}`,
      name: group.name,
      hospital_id: group.hospitalId,
      department: group.department,
      disorders: group.disorders,
      // 职称表里没有，留空让界面走「无」，不写占位词
      title: '',
      credentials: [],
      profile_urls: [],
      specialties: specialtiesFromNote(group.note),
      ...(group.note ? { note: group.note } : {}),
      official_sources: [],
      ...(group.evaluations.length ? { evaluation_items: group.evaluations } : {}),
      // 只有真的重复时才写 true；没有评价、或评价有自己的内容，都不写这个键
      ...(echoes ? { evaluation_echoes_report: true } : {}),
    }
  })
}

/**
 * 挂不上机构的线索标成 unlinked：原文照留，但不算已发布。
 * 全国头行、省份合计、医院页都只数 published，三处才会落到同一个数字；
 * 同时写明为什么挂不上，后续补定位时不至于从头再查一遍。
 */
export function markUnlinked(reports: Report[], run: LocationRun): Report[] {
  return reports.map(report => {
    if (report.hospital_id) return report
    const result = run.results.find(item => item.name === locationName(report.hospital_name_raw!, report.department, report.evidence_full_text ?? report.evidence_quote) && item.region === (report.hospital_region ?? ''))
    return {
      ...report,
      status: 'unlinked' as const,
      unlinked_reason: result?.status === 'ambiguous'
        ? `机构归属待核对：${result.reason}`
        : result ? `机构未定位：${result.reason}` : '机构未定位：定位依据里没有这家机构',
    }
  })
}

/** 源表里出现过的机构（名称 + 地区），含那些没能产出线索的行。 */
export function sourceHospitalNames(document: SourceDocument, run?: LocationRun): { name: string; region: string }[] {
  const seen = new Map<string, { name: string; region: string }>()
  const multiSiteRows = new Set((run?.multi_site_doctors ?? []).map(item => `${item.source_name}\u0000${item.source_region}`))
  for (const row of sourceRows(document)) {
    if (!row.hospital) continue
    if (!row.doctors.length && !row.comments.length && !(document.public_messages_reviewed && row.publicMessage)) continue
    if (multiSiteRows.has(`${row.hospital}\u0000${row.region}`)) continue
    const name = locationName(row.hospital, row.department, row.comments.join('\n'))
    const key = `${name}\u0000${row.region}`
    if (!seen.has(key)) seen.set(key, { name, region: row.region })
  }
  for (const site of run?.multi_site_doctors ?? []) {
    for (const location of site.locations) {
      const key = `${location.name}\u0000${location.region}`
      if (!seen.has(key)) seen.set(key, { name: location.name, region: location.region })
    }
  }
  return [...seen.values()]
}

function pendingLocationTargets(targets: Array<{ name: string; region: string }>, run: LocationRun) {
  return targets.filter(target => !locatedHospitalId(target, run))
}

export function reportsWithLocations(
  document: SourceDocument,
  runOverride?: LocationRun,
  reportsOverride?: Report[],
): Report[] {
  const reports = reportsOverride ?? reportsFromDocument(document)
  const run = runOverride ?? (existsSync(LOCATION_EVIDENCE) ? readJson<LocationRun>(LOCATION_EVIDENCE) : undefined)
  if (!run) return mergeExactDuplicateReports(reports)
  if (run.source_batch !== SOURCE_BATCH) throw new Error('定位依据必须对应当前主线批次')
  const associated = reports.map(report => {
    if (!report.doctor_name_raw) return report
    const multiSite = run.multi_site_doctors?.find(item =>
      item.source_name === report.hospital_name_raw && item.source_region === (report.hospital_region ?? ''),
    )
    const hospitalIds = [...new Set(multiSite?.locations.map(location => location.hospital_id) ?? [])]
    return hospitalIds.length > 1 ? { ...report, hospital_ids: hospitalIds } : report
  })
  const targets = sourceHospitalNames(document, run)
  const linked = markUnlinked(linkLocationReports(associated, run, targets), run)
  const pendingIds = new Set(pendingHospitals(pendingLocationTargets(targets, run)).map(hospital => hospital.id))
  const located = linked.map(report => {
    if (report.hospital_id) return report
    const name = locationName(report.hospital_name_raw!, report.department, report.evidence_full_text ?? report.evidence_quote)
    const id = pendingHospitalId(name, report.hospital_region ?? '')
    return pendingIds.has(id) ? { ...report, hospital_id: id } : report
  })
  const locatedById = new Map(located.map(report => [report.id, report]))
  const resolved = associated.map(report => {
    const result = locatedById.get(report.id) ?? report
    if (!report.hospital_ids?.length) return result
    const linkedReport = { ...result, hospital_ids: report.hospital_ids, status: 'published' as const }
    delete linkedReport.hospital_id
    delete linkedReport.unlinked_reason
    return linkedReport
  })
  return mergeExactDuplicateReports(resolved, report => (
    report.hospital_id
      ? report.hospital_id
      : report.hospital_ids?.length
        ? [...report.hospital_ids].sort().join(',')
        : `unlinked:${report.hospital_name_raw ?? ''}\u0000${report.hospital_region ?? ''}`
  ))
}

export function doctorsWithLocations(document: SourceDocument, reports: Report[]): Doctor[] {
  const run = existsSync(LOCATION_EVIDENCE) ? readJson<LocationRun>(LOCATION_EVIDENCE) : undefined
  return doctorsFromDocument(document, reports, run?.source_batch === SOURCE_BATCH ? run : undefined)
}

/**
 * hospitals.json 只有一条推导路径：高德定位依据 `hospitalsFromRun` 打底，再叠覆盖层。
 * 控制台新增的医院不在源表里、改名的医院也不在源表里，两条都靠覆盖层落地；
 * 拿现有 hospitals.json 当基准会让 `source_value` 变成自我比对——改过的值再比一次永远相等。
 * 从定位依据起底，`validate` 与这里用的是同一个派生值，覆盖失效才真会红。
 */
export function hospitalsWithOverrides(
  apply: (items: Hospital[]) => Hospital[] = items => applyStoredOverrides('hospitals', items),
  root?: string,
): Hospital[] | undefined {
  const run = locationRun()
  if (!run) return undefined
  // 顺序不能反：覆盖层的 insert 会带 `coordinates: null`，先把覆盖层套上、再补人工坐标，
  // 否则刚补上的落点会被新增记录里的 null 盖回去。
  // `apply` 可替换是为了让 `validate` 走同一条合成路径、但把它自己的错误收集留着
  // （那边出错要连同其它数据问题一起报，不能就地抛断）。
  const located = hospitalsFromRun(run)
  const pending = pendingHospitals(pendingLocationTargets(sourceHospitalNames(readReviewedSourceDocument(), run), run))
  return withManualCoordinates(apply([...located, ...pending]), readManualLocations(root))
}

function locationRun(): LocationRun | undefined {
  if (!existsSync(LOCATION_EVIDENCE)) return undefined
  const run = readJson<LocationRun>(LOCATION_EVIDENCE)
  if (run.source_batch !== SOURCE_BATCH) throw new Error('定位依据必须对应当前主线批次')
  return run
}

/**
 * 撤下一家机构之前先看有没有东西还挂在它上面。
 * 直接写下去会得到一份指向不存在机构的数据：医院页没了，线索和医生卡还指着它，
 * 校验能报出来却报不出该怎么修，等于让人自己推断。这里把条数和处理办法一次说清。
 */
export function removalConflicts(base: Hospital[], kept: Hospital[], reports: Report[], doctors: Doctor[]): string[] {
  const keptIds = new Set(kept.map(hospital => hospital.id))
  const messages: string[] = []
  for (const hospital of base) {
    if (keptIds.has(hospital.id)) continue
    const leads = reports.filter(report => report.hospital_id === hospital.id || report.hospital_ids?.includes(hospital.id)).length
    const cards = doctors.filter(doctor => doctor.hospital_id === hospital.id).length
    if (!leads && !cards) continue
    messages.push(
      `撤下 ${hospital.name}（${hospital.id}）前先处理指向它的 ${leads} 条线索与 ${cards} 位医生卡：` +
        '给线索改挂别的机构，或连同这些记录一起撤下，再撤机构',
    )
  }
  return messages
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const document = readReviewedSourceDocument()
  if (document.sheets.length === 0 || document.sheets.some(sheet => sheet.values.length < 2)) {
    throw new Error('工作表结构不符')
  }
  const items = applyStoredOverrides('reports', reportsWithLocations(document))
  const updatedAt = document.captured_at.slice(0, 10)
  const reportFile = reportsFileSchema.parse({ schema_version: '1.0.0', updated_at: updatedAt, items })
  const doctors = applyStoredOverrides('doctors', doctorsWithLocations(document, items))
  const doctorFile = doctorsFileSchema.parse({ schema_version: '1.0.0', updated_at: updatedAt, items: doctors })
  // 医院同样在这一步入库：新增、改名、撤下一律由覆盖层决定，基准是定位依据。
  // 没有覆盖层影响时 hospitalsWithOverrides 的结果与现有文件逐字相同，不写盘、不动 updated_at，
  // 免得把定位流程写下的日期改成一个与定位无关的日子。
  const hospitals = hospitalsWithOverrides()
  const run = locationRun()
  const conflicts = hospitals && run ? removalConflicts(hospitalsFromRun(run), hospitals, items, doctors) : []
  if (conflicts.length) {
    throw new Error(`撤下机构前还有记录指向它，未写入：\n${conflicts.map(item => `  - ${item}`).join('\n')}`)
  }
  if (hospitals) {
    const hospitalIds = new Set(hospitals.map(hospital => hospital.id))
    const dangling = [
      ...doctorFile.items.filter(doctor => !hospitalIds.has(doctor.hospital_id)).map(doctor => `医生卡 ${doctor.id}`),
      ...reportFile.items.filter(report => report.hospital_id && !hospitalIds.has(report.hospital_id)).map(report => `线索 ${report.id}`),
    ]
    if (dangling.length) throw new Error(`机构目录未覆盖关联记录，未写入：\n${dangling.map(item => `  - ${item}`).join('\n')}`)
  }
  if (hospitals && existsSync(CURATED_FILES.hospitals)) {
    const hospitalFile = readJson<{ schema_version: string; updated_at: string; items: Hospital[] }>(CURATED_FILES.hospitals)
    if (JSON.stringify(hospitals) !== JSON.stringify(hospitalFile.items)) {
      writeJson(CURATED_FILES.hospitals, hospitalsFileSchema.parse({ ...hospitalFile, items: hospitals }))
    }
  }
  writeJson(CURATED_FILES.reports, reportFile)
  writeJson(CURATED_FILES.doctors, doctorFile)
  console.log(`✓ 新源表格入库：${document.sheets.length} 张工作表，${reportFile.items.length} 条线索，${doctorFile.items.length} 位医生，保留 ${items.filter(report => report.hospital_id || report.hospital_ids?.length).length} 条定位关联`)
}

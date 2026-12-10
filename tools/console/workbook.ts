import ExcelJS from 'exceljs'
import type { SourceDocument, SourceMerge, SourceSheet } from '../../scripts/import-kdocs.ts'

const MAIN_SHEETS = ['cptsd', 'osdd-did', '人格障碍有repo'] as const
const REQUIRED_REFERENCE_SHEETS = ['考虑删除'] as const
const COLUMN_COUNT = 6
const HEADER = ['地区', '医院名称', '诊室', '姓名', '备注', '评价']
const ROSTER_MARKER = '以下待搜索'

function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value
  if (value == null) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value instanceof Date) return value.toISOString()
  if ('richText' in value) return value.richText.map((part) => part.text).join('')
  if ('text' in value) return value.text
  if ('result' in value) return String(value.result ?? '')
  throw new Error('工作簿包含无法安全解析的单元格类型')
}

/**
 * 主表末尾另起一段「以下待搜索」名录时，这一段不算入库线索。
 * 分隔行本身可能是空行，也可能写着「以下待搜索」；两种都在这一段开始前停下。
 */
function dataEndRow(worksheet: ExcelJS.Worksheet, firstRow: number): number {
  for (let row = firstRow; row <= worksheet.rowCount; row++) {
    const values = Array.from({ length: COLUMN_COUNT }, (_, column) => cellText(worksheet.getCell(row, column + 1)))
    if (values.every((value) => !value.trim())) return row - 1
    if (values[0].includes(ROSTER_MARKER)) return row - 1
  }
  return worksheet.rowCount
}

function sourceSheet(worksheet: ExcelJS.Worksheet, index: number, firstRow: number, syntheticHeader: boolean, endRow: number): SourceSheet {
  const rows = [
    ...(syntheticHeader ? [HEADER] : []),
    ...Array.from({ length: endRow - firstRow + 1 }, (_, rowIndex) =>
      Array.from({ length: COLUMN_COUNT }, (_, columnIndex) => cellText(worksheet.getCell(firstRow + rowIndex, columnIndex + 1))),
    ),
  ]
  if (syntheticHeader) rows[0] = [...HEADER]
  const sourceRowOffset = syntheticHeader ? firstRow - 2 : firstRow - 1
  const merges = new Map<string, SourceMerge>()

  for (let row = firstRow; row <= endRow; row++) {
    for (let column = 1; column <= COLUMN_COUNT; column++) {
      const cell = worksheet.getCell(row, column)
      if (!cell.isMerged || cell.master.address === cell.address) continue
      const master = cell.master
      const originalMasterRow = Number(master.row)
      if (originalMasterRow < firstRow) continue
      const masterRow = originalMasterRow - sourceRowOffset
      const masterColumn = Number(master.col)
      const key = masterRow + ',' + masterColumn
      const merge = merges.get(key) ?? { r1: masterRow, c1: masterColumn, r2: masterRow, c2: masterColumn }
      merge.r2 = Math.max(merge.r2, row - sourceRowOffset)
      merge.c2 = Math.max(merge.c2, column)
      merges.set(key, merge)
    }
  }

  return {
    index,
    name: worksheet.name,
    rows: rows.length,
    cols: COLUMN_COUNT,
    values: rows,
    merges: [...merges.values()],
    source_row_offset: sourceRowOffset,
  }
}

export async function parseWorkbook(buffer: Buffer): Promise<{
  document: SourceDocument
  counts: Record<string, number>
  consideredRows: Array<{ row: number; values: string[] }>
}> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0])

  for (const name of [...MAIN_SHEETS, ...REQUIRED_REFERENCE_SHEETS]) {
    if (!workbook.getWorksheet(name)) throw new Error('工作簿缺少已确认的主表或参考页')
  }

  const sheets = MAIN_SHEETS.map((name, index) => {
    const worksheet = workbook.getWorksheet(name)!
    let headerRow = 0
    if (name === '人格障碍有repo') {
      for (let row = 1; row <= Math.min(worksheet.rowCount, 10); row++) {
        const values = Array.from({ length: 4 }, (_, column) => cellText(worksheet.getCell(row, column + 1)))
        if (values[0] === '地区' && values[1] === '医院名称' && values[3].startsWith('姓名')) {
          headerRow = row
          break
        }
      }
      if (!headerRow) throw new Error('人格障碍主表的列标题结构不符')
    } else {
      for (let row = 1; row <= Math.min(worksheet.rowCount, 10); row++) {
        const values = Array.from({ length: 4 }, (_, column) => cellText(worksheet.getCell(row, column + 1)))
        if (values.every((value, column) => value === HEADER[column])) { headerRow = row; break }
      }
    }
    if (index < 2 && !headerRow) throw new Error('前两张主表的列标题结构不符')
    const firstRow = headerRow || 2
    return sourceSheet(worksheet, index, firstRow, !headerRow, dataEndRow(worksheet, firstRow))
  })
  const deletionSheet = workbook.getWorksheet('考虑删除')!
  const consideredRows = Array.from({ length: deletionSheet.rowCount - 1 }, (_, index) => index + 2)
    .map((row) => ({
      row,
      values: Array.from({ length: deletionSheet.columnCount }, (_, column) => cellText(deletionSheet.getCell(row, column + 1))),
    }))
    .filter((entry) => entry.values.some((cell) => cell.trim()))
  const counts = Object.fromEntries([
    ...sheets.map((sheet) => [sheet.name, sheet.values.slice(1).filter((row) => row.some((cell) => cell.trim())).length]),
    ['consideredForRemoval', consideredRows.length],
  ])

  return {
    document: {
      title: '本地维护工作簿',
      url: '',
      captured_at: new Date().toISOString().slice(0, 10),
      office_type: 's',
      reading_method: 'xlsx-export-cells',
      region_mode: 'explicit',
      sheets,
    },
    counts,
    consideredRows,
  }
}

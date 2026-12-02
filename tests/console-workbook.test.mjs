import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { parseWorkbook } from '../tools/console/workbook.ts'
import { sourceHospitalNames } from '../scripts/import-kdocs.ts'

async function fixture() {
  const workbook = new ExcelJS.Workbook()
  const cptsd = workbook.addWorksheet('cptsd')
  cptsd.addRow(['说明', '本地说明', '', '', '', ''])
  cptsd.addRow(['地区', '医院名称', '诊室', '姓名', '', ''])
  cptsd.addRow(['北京', '示例医院', '门诊一', '甲', '不应导出', '反馈甲'])
  cptsd.addRow(['', '', '', '乙', '仅本地', '反馈乙'])
  cptsd.mergeCells('A3:A4')
  cptsd.mergeCells('B3:B4')
  cptsd.mergeCells('C3:C4')
  const osdd = workbook.addWorksheet('osdd-did')
  osdd.addRow(['说明', '本地说明', '', '', '', ''])
  osdd.addRow(['地区', '医院名称', '诊室', '姓名', '', ''])
  const personality = workbook.addWorksheet('人格障碍')
  personality.addRow(['说明', '本地说明', '', '', '', ''])
  personality.addRow(['北京', '无表头医院', '', '姓名', '', '评价'])
  workbook.addWorksheet('人格障碍筛选中').addRow(['参考'])
  workbook.addWorksheet('考虑删除').addRow(['记录'])
  workbook.getWorksheet('考虑删除').addRow(['北京', '示例医院', '门诊一', '甲', '', '', ''])
  return workbook.xlsx.writeBuffer()
}

test('reads only the three confirmed main sheets and retains merged cell ranges', async () => {
  const result = await parseWorkbook(Buffer.from(await fixture()))
  assert.deepEqual(result.document.sheets.map((sheet) => sheet.name), ['cptsd', 'osdd-did', '人格障碍'])
  assert.equal(result.document.region_mode, 'explicit')
  assert.deepEqual(result.document.sheets[0].merges, [
    { r1: 2, c1: 1, r2: 3, c2: 1 },
    { r1: 2, c1: 2, r2: 3, c2: 2 },
    { r1: 2, c1: 3, r2: 3, c2: 3 },
  ])
  assert.equal(result.document.sheets[0].values[1][4], '不应导出')
  assert.equal(result.document.sheets[2].values[0][0], '地区')
  assert.equal(result.document.sheets[2].values[1][1], '无表头医院')
  assert.equal(result.document.sheets[0].source_row_offset, 1)
  assert.equal(result.document.sheets[2].source_row_offset, 0)
  assert.equal(result.counts.consideredForRemoval, 1)
})

test('rejects a workbook missing a required main sheet', async () => {
  const workbook = new ExcelJS.Workbook()
  workbook.addWorksheet('cptsd')
  await assert.rejects(parseWorkbook(Buffer.from(await workbook.xlsx.writeBuffer())), /缺少已确认的主表或参考页/)
})

test('skips repeated column headers while reading source institutions', async () => {
  const workbook = new ExcelJS.Workbook()
  const cptsd = workbook.addWorksheet('cptsd')
  cptsd.addRow(['地区', '医院名称', '诊室', '姓名', '备注', '评价'])
  cptsd.addRow(['北京', '北京机构', '', '甲', '', ''])
  cptsd.addRow(['地区', '医院名称', '', '姓名/门诊名', '备注', '评价'])
  cptsd.addRow(['上海', '上海机构', '', '乙', '', ''])
  for (const name of ['osdd-did', '人格障碍']) {
    workbook.addWorksheet(name).addRow(['地区', '医院名称', '诊室', '姓名', '备注', '评价'])
  }
  workbook.addWorksheet('人格障碍筛选中')
  workbook.addWorksheet('考虑删除')

  const result = await parseWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()))
  assert.deepEqual(sourceHospitalNames(result.document), [
    { name: '北京机构', region: '北京' },
    { name: '上海机构', region: '上海' },
  ])
})

test('does not carry a previous province into a new unlabelled institution, but keeps merged province cells', async () => {
  const workbook = new ExcelJS.Workbook()
  const cptsd = workbook.addWorksheet('cptsd')
  cptsd.addRow(['地区', '医院名称', '诊室', '姓名', '备注', '评价'])
  cptsd.addRow(['北京', '第一机构', '', '甲', '', ''])
  cptsd.addRow(['', '第二机构', '', '乙', '', ''])
  cptsd.addRow(['上海', '第三机构', '', '丙', '', ''])
  cptsd.addRow(['', '第四机构', '', '丁', '', ''])
  cptsd.mergeCells('A4:A5')
  for (const name of ['osdd-did', '人格障碍']) {
    workbook.addWorksheet(name).addRow(['地区', '医院名称', '诊室', '姓名', '备注', '评价'])
  }
  workbook.addWorksheet('人格障碍筛选中')
  workbook.addWorksheet('考虑删除')

  const result = await parseWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()))
  assert.deepEqual(sourceHospitalNames(result.document), [
    { name: '第一机构', region: '北京' },
    { name: '第二机构', region: '' },
    { name: '第三机构', region: '上海' },
    { name: '第四机构', region: '上海' },
  ])
})

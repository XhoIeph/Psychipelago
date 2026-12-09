import test from 'node:test'
import assert from 'node:assert/strict'
import { applyWorkbookDecisions, reviewWorkbook } from '../tools/console/workbook-review.ts'

test('classifies exact, changed, new and removed records without logging source text', () => {
  const document = { sheets: [{ index: 0, name: 'cptsd', rows: 4, cols: 6, merges: [], values: [
    ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
    ['北京', '甲医院', '门诊', '张医生', 'local-only', '原评价'],
    ['北京', '乙医院', '门诊', '李医生', 'local-only', '新评价'],
    ['北京', '丙医院', '门诊', '王医生', 'local-only', '新记录'],
  ] }] }
  const reports = [
    { id: 'kdocs-s1-r2', hospital_name_raw: '甲医院', hospital_region: '北京', doctor_name_raw: '张医生', evidence_quote: '原评价' },
    { id: 'lead-0123456789abcdef', hospital_name_raw: '乙医院', hospital_region: '北京', doctor_name_raw: '李医生', evidence_quote: '旧评价' },
    { id: 'kdocs-s1-r4', hospital_name_raw: '丁医院', hospital_region: '北京', doctor_name_raw: '赵医生', evidence_quote: '待删除' },
  ]
  const result = reviewWorkbook(document, reports, [])
  assert.deepEqual(result.map((entry) => entry.kind), ['unchanged', 'changed', 'new', 'removed'])
})

test('keeps considered-delete entries local and flags ambiguous matches for review', () => {
  const document = { sheets: [{ index: 0, name: 'cptsd', rows: 2, cols: 6, values: [['地区', '医院名称', '诊室', '姓名', '备注', '评价'], ['北京', '医院', '', '医生', '', '反馈']], merges: [] }] }
  const result = reviewWorkbook(document, [], [{ row: 2, values: ['PRIVATE_DELETE_ROW'] }])
  const deletion = result.find((entry) => entry.kind === 'unmatched-delete')
  assert.equal(deletion.deletionValues[0], 'PRIVATE_DELETE_ROW')
})

test('does not ask to map a deletion to an old record absent from the replacement source', () => {
  const document = { sheets: [{ index: 0, name: 'cptsd', rows: 2, cols: 6, merges: [], values: [
    ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
    ['北京', '新医院', '门诊', '新医生', '', '新评价'],
  ] }] }
  const reports = [{ id: 'kdocs-s1-r2', hospital_name_raw: '旧医院', hospital_region: '北京', doctor_name_raw: '旧医生', evidence_quote: '旧评价' }]
  const result = reviewWorkbook(document, reports, [{ row: 2, values: ['旧医院', '旧医生', '旧评价'] }])
  const deletion = result.find((entry) => entry.id === 'delete-2')
  assert.equal(deletion.kind, 'unmatched-delete')
  assert.deepEqual(deletion.candidateIds, [])
})

test('substring-only deletion suggestions require a choice and can be left unmatched', () => {
  const document = { sheets: [{ index: 0, name: 'cptsd', rows: 2, cols: 6, merges: [], values: [
    ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
    ['北京', '医院甲', '', '医生乙', '', '新评价'],
  ] }] }
  const result = reviewWorkbook(document, [], [{ row: 2, values: ['旧记录里提到医院甲', '旧记录里提到医生乙', '不同评价'] }])
  const deletion = result.find((entry) => entry.id === 'delete-2')
  assert.equal(deletion.kind, 'unmatched-delete')
  assert.equal(deletion.candidateIds.length, 1)
  const decisions = [{ id: result[0].id, include: true, reviewed: true, comments: ['新评价'] }]
  assert.throws(() => applyWorkbookDecisions(document, result, decisions, []), /选择唯一目标/)
  const output = applyWorkbookDecisions(document, result, decisions, [{ id: deletion.id, targetId: 'none' }])
  assert.equal(output.sheets[0].values[1][5], '匿名反馈1：新评价')
})

test('exact deletion match removes the new source row', () => {
  const document = { sheets: [{ index: 0, name: 'cptsd', rows: 2, cols: 6, merges: [], values: [
    ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
    ['北京', '医院甲', '', '医生乙', '', '同一评价'],
  ] }] }
  const result = reviewWorkbook(document, [], [{ row: 2, values: ['北京', '医院甲', '医生乙', '同一评价'] }])
  const deletion = result.find((entry) => entry.id === 'delete-2')
  assert.equal(deletion.kind, 'considered-delete')
  const output = applyWorkbookDecisions(document, result, [{ id: result[0].id, include: true, reviewed: true, comments: ['同一评价'] }], [])
  assert.equal(output.sheets[0].values[1][5], '')
})

test('apply requires explicit review and persists only sanitized feedback', () => {
  const document = { captured_at: '2026-11-27', sheets: [{
    index: 0, name: 'cptsd', rows: 2, cols: 6, merges: [], source_row_offset: 1,
    values: [['地区', '医院名称', '诊室', '姓名', '备注', '评价'], ['北京', '医院', '门诊', '医生', 'LOCAL_ONLY_NOTE', '原评价']],
  }] }
  const entries = reviewWorkbook(document, [], [])
  assert.throws(() => applyWorkbookDecisions(document, entries, [{
    id: entries[0].id, include: true, reviewed: false, comments: ['联系 user@example.com'],
  }], []), /逐条审核/)
  assert.throws(() => applyWorkbookDecisions(document, entries, [{
    id: entries[0].id, include: true, reviewed: true, comments: ['我叫匿名示例，住在某市'],
  }], []), /移除身份线索/)
  const output = applyWorkbookDecisions(document, entries, [{
    id: entries[0].id, include: true, reviewed: true, comments: ['联系 user@example.com'],
  }], [])
  assert.equal(output.feedback_reviewed, true)
  assert.equal(output.sheets[0].values[0][5], '评价')
  assert.equal(output.sheets[0].values[1][5], '匿名反馈1：联系 〔联系方式已隐去〕')
  assert.equal(output.sheets[0].values[1][4], 'LOCAL_ONLY_NOTE')
  assert.equal(output.sheets[0].values[1][5].includes('user@example.com'), false)
  assert.equal(output.sheets[0].values[1][5].includes('kdocs-s1-r2'), false)
  const phoneConsultation = applyWorkbookDecisions(document, entries, [{
    id: entries[0].id, include: true, reviewed: true, comments: ['电话远程咨询过某医生。反馈日期：2026.6'],
  }], [])
  assert.match(phoneConsultation.sheets[0].values[1][5], /电话远程咨询过/)
})

test('review console keeps separate feedback paragraphs separate', () => {
  const document = { captured_at: '2026-11-27', sheets: [{
    index: 0, name: 'cptsd', rows: 2, cols: 6, merges: [], source_row_offset: 1,
    values: [['地区', '医院名称', '诊室', '姓名', '备注', '评价'], ['北京', '医院', '门诊', '医生', '', '原评价']],
  }] }
  const entries = reviewWorkbook(document, [], [])
  const output = applyWorkbookDecisions(document, entries, [{
    id: entries[0].id,
    include: true,
    reviewed: true,
    comments: ['第一条反馈。反馈日期：2026.6', '第二条反馈。反馈日期：2026.7'],
  }], [])
  assert.equal(
    output.sheets[0].values[1][5],
    '匿名反馈1：第一条反馈。反馈日期：2026.6\n\n匿名反馈2：第二条反馈。反馈日期：2026.7',
  )
})

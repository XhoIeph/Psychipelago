import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluationComments, reportsFromDocument } from '../scripts/import-kdocs.ts'

function document(note, evaluation) {
  return {
    captured_at: '2026-11-27',
    sheets: [{
      index: 0,
      name: 'cptsd',
      rows: 2,
      cols: 6,
      merges: [],
      values: [
        ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
        ['北京', '示例医院', '心理门诊', '示例医生', note, evaluation],
      ],
    }],
  }
}

test('public lead export excludes the local-only doctor note and source row locator', () => {
  const [report] = reportsFromDocument(document('LOCAL_ONLY_NOTE', 'PATIENT_FEEDBACK'))
  assert.equal(report.evidence_quote, 'PATIENT_FEEDBACK')
  assert.equal(report.evidence_context, undefined)
  assert.match(report.id, /^lead-[a-f0-9]{16}$/)
  assert.equal(JSON.stringify(report).includes('LOCAL_ONLY_NOTE'), false)
  assert.equal(/-sd+-rd+/.test(report.id), false)
})

test('doctor notes alone do not create a public lead', () => {
  assert.deepEqual(reportsFromDocument(document('LOCAL_ONLY_NOTE', '')), [])
})

test('feedback export removes direct contact and account identifiers', () => {
  const [feedback] = evaluationComments('用户甲：这位医生很耐心，联系 user@example.com，电话 13812345678，账号 @patient_abc，链接 https://example.com/profile')
  assert.match(feedback, /这位医生很耐心/)
  for (const value of ['user@example.com', '13812345678', '@patient_abc', 'https://']) {
    assert.equal(feedback.includes(value), false)
  }
  assert.match(feedback, /联系方式已隐去/)
  assert.match(feedback, /账号已隐去/)
  assert.match(feedback, /链接已移除/)
})

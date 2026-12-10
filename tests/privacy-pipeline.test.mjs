import test from 'node:test'
import assert from 'node:assert/strict'
import { doctorsFromDocument, evaluationComments, reportsFromDocument } from '../scripts/import-kdocs.ts'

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

test('public lead export excludes the doctor note and source row locator', () => {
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

test('doctor notes are published only after contact details are removed', () => {
  const source = document('公开简介，电话 13812345678，邮箱 doctor@example.com', '')
  source.feedback_reviewed = true
  const [doctor] = doctorsFromDocument(source, [])
  assert.match(doctor.note, /公开简介/)
  assert.equal(doctor.note.includes('13812345678'), false)
  assert.equal(doctor.note.includes('doctor@example.com'), false)
})

test('public messages stay separate from each patient feedback', () => {
  const source = document('公开介绍，电话 13812345678', '作者甲：FIRST_FEEDBACK\n作者乙：SECOND_FEEDBACK')
  source.feedback_reviewed = true
  source.public_messages_reviewed = true
  source.sheets[0].values[0] = ['地区', '医院名称', '诊室', '姓名', '公开消息', '患者反馈']
  const reports = reportsFromDocument(source)
  assert.deepEqual(reports.map(item => [item.lead_type, item.evidence_quote]), [
    ['public_message', '公开介绍，电话 〔联系方式已隐去〕'],
    ['patient_feedback', 'FIRST_FEEDBACK'],
    ['patient_feedback', 'SECOND_FEEDBACK'],
  ])
  assert.equal(reports[0].source_channel, 'public_web')
  assert.equal(reports[1].source_channel, 'browser_session')
  assert.equal(reports[0].id.endsWith('-m1'), true)
  assert.equal(reports[0].id.replace(/-m1$/u, ''), reports[1].id)
  assert.equal(reports[1].id, reports[2].id.replace(/-p2$/u, ''))
  const [doctor] = doctorsFromDocument(source, reports)
  assert.deepEqual(doctor.evaluation_items.map(item => item.text), ['FIRST_FEEDBACK', 'SECOND_FEEDBACK'])
  assert.equal(JSON.stringify(reports).includes('13812345678'), false)
})

test('a cell headed 备注 is not published as a public message', () => {
  const source = document('LOCAL_ONLY_NOTE', 'PATIENT_FEEDBACK')
  source.feedback_reviewed = true
  source.public_messages_reviewed = true
  const reports = reportsFromDocument(source)
  assert.deepEqual(reports.map(item => [item.lead_type, item.evidence_quote]), [
    ['patient_feedback', 'PATIENT_FEEDBACK'],
  ])
  const [doctor] = doctorsFromDocument(source, reports)
  assert.equal(doctor.note, 'LOCAL_ONLY_NOTE')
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

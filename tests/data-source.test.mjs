import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { evaluationComments, reportsFromDocument, mergeExactDuplicateReports, reportsWithLocations, doctorsFromDocument, doctorsWithLocations, specialtiesFromNote, sourceRows, sourceHospitalNames, markUnlinked, SOURCE_BATCH, SOURCE_CAPTURE } from '../scripts/import-kdocs.ts'
import { doctorsFileSchema, hospitalSchema, reportsFileSchema } from '../lib/schema.ts'
import { LOCATION_EVIDENCE, baseReportId, locatedHospitalId, locationTargets } from '../scripts/lib/amap.ts'
import { hospitalsFromRun, pendingHospitals, withManualCoordinates } from '../scripts/lib/hospitals.ts'
import { MANUAL_LOCATION_FILE, readManualLocations } from '../scripts/lib/locations.ts'
import { applyStoredOverrides } from '../scripts/lib/overrides.ts'

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
// 整表快照只在本地留档：原表的地址、表名与逐格内容都不进仓库，CI 上没有这份文件。
const hasSnapshot = existsSync(SOURCE_CAPTURE)
const document = hasSnapshot ? readJson(SOURCE_CAPTURE) : null
const reports = readJson('data/curated/reports.json').items
const doctors = readJson('data/curated/doctors.json').items
// curated 是「源转写 + 覆盖层」的结果，比对也得走同一条路，否则控制台改一个字这条就红。
const expected = hasSnapshot ? applyStoredOverrides('reports', reportsWithLocations(document)) : reports
// Local overrides may add reports that do not have a source row.
const sourceReports = reports.filter((report) => !report.id.startsWith('local-'))

test('待定位机构没有地理核验日期', () => {
  const targets = [{ name: '待定位机构测试', region: '北京' }]
  const [first] = pendingHospitals(targets)
  const [replayed] = pendingHospitals(targets)
  assert.equal(first.last_verified_at, undefined)
  assert.deepEqual(first, replayed)
  assert.deepEqual(hospitalSchema.parse(first), first)
})

test('医院和地区空白只从合并单元格继承，不沿用上一行', () => {
  const document = {
    captured_at: '2026-12-08', region_mode: 'explicit',
    sheets: [{ index: 0, name: 'cptsd', source_row_offset: 0, merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
      ['北京', '甲医院', '', '甲医生', '', ''],
      ['', '', '门诊', '乙医生', '', '评价正文'],
    ] }],
  }
  const rows = sourceRows(document)
  assert.equal(rows[0].region, '北京')
  assert.equal(rows[0].hospital, '甲医院')
  assert.equal(rows[1].region, '')
  assert.equal(rows[1].hospital, '')
  assert.equal(rows[1].doctor, '乙')
})

test('只有本机审核映射确认的名单续行才继承机构和地区', () => {
  const document = {
    captured_at: '2026-12-08', region_mode: 'explicit',
    hospital_continuations: [{ sheet: 'cptsd', row: 3, anchor_row: 2, evidence: ['split-name-list'] }],
    sheets: [{ index: 0, name: 'cptsd', source_row_offset: 0, merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
      ['北京', '甲医院', '', '甲医生', '', ''],
      ['', '', '', '乙医生', '', ''],
      ['', '', '', '丙医生', '', ''],
    ] }],
  }
  const rows = sourceRows(document)
  assert.equal(rows[1].region, '北京')
  assert.equal(rows[1].hospital, '甲医院')
  assert.equal(rows[2].region, '')
  assert.equal(rows[2].hospital, '')
})

test('多机构医生行的公开消息只保存一份并关联所有已确认院址', () => {
  const document = {
    captured_at: '2026-12-08', region_mode: 'explicit', feedback_reviewed: true, public_messages_reviewed: true,
    sheets: [{ index: 0, name: 'osdd-did', source_row_offset: 0, merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '公开消息', '患者反馈'],
    ['', '甲医院/乙医院', '', '王某医生', '公开信息', '作者甲：一条独立反馈'],
    ] }],
  }
  const row = sourceRows(document)[0]
  const sites = [
    { name: '甲医院', region: '北京', hospital_id: 'hospital-a' },
    { name: '乙医院', region: '北京', hospital_id: 'hospital-b' },
  ]
  const poi = (id, name) => ({ id, name, address: '', location: '116.4,39.9', pname: '北京', cityname: '北京', adcode: '110000', typecode: '090100' })
  const run = {
    source_batch: SOURCE_BATCH, generated_at: '2026-12-08', requests: 0, results: [
      { name: row.hospital, region: row.region, report_ids: [row.reportId], status: 'ambiguous', reason: 'same clinician rostered at both sites', candidates: [] },
      ...sites.map(site => ({
        name: site.name, region: site.region, report_ids: [], status: 'geocoded', reason: 'existing',
        candidates: [poi(site.hospital_id, site.name)], chosen: poi(site.hospital_id, site.name), selection_rule: 'base-name',
      })),
    ],
    multi_site_doctors: [{ source_name: row.hospital, source_region: row.region, target_name: '甲医院', locations: sites }],
  }
  const reports = reportsWithLocations(document, run)
  assert.equal(reports.length, 2)
  const message = reports.find(report => report.lead_type === 'public_message')
  const feedback = reports.find(report => report.lead_type === 'patient_feedback')
  assert.equal(message.status, 'published')
  assert.equal(message.hospital_id, undefined)
  assert.deepEqual(message.hospital_ids, ['hospital-a', 'hospital-b'])
  assert.equal(message.evidence_quote, '公开信息')
  assert.deepEqual(feedback.hospital_ids, ['hospital-a', 'hospital-b'])
  assert.equal(feedback.evidence_quote, '一条独立反馈')
  const doctors = doctorsFromDocument(document, reports, run)
  assert.equal(doctors.length, 2)
  assert.ok(doctors.every(doctor => doctor.evaluation_items?.length === 1))
  assert.ok(doctors.every(doctor => doctor.evaluation_items[0].text === '一条独立反馈'))
})

test('名录行用多个已核实院址分别建档，无法判定反馈地点时不把评价挂到任一家', () => {
  const document = {
    captured_at: '2026-12-08', region_mode: 'explicit', feedback_reviewed: true,
    sheets: [{ index: 0, name: 'osdd-did', source_row_offset: 0, merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
      ['', '甲医院/乙医院', '', '王某医生', '', '评价正文'],
    ] }],
  }
  const row = sourceRows(document)[0]
  const report = reportsFromDocument(document)[0]
  const run = {
    source_batch: 'test-batch', generated_at: '2026-12-08', requests: 0, results: [],
    multi_site_doctors: [{ source_name: row.hospital, source_region: '', target_name: '甲医院', locations: [
      { name: '甲医院', region: '', hospital_id: 'hospital-a' },
      { name: '乙医院', region: '', hospital_id: 'hospital-b' },
    ] }],
  }
  const unlinked = markUnlinked([report], {
    ...run, results: [{ name: row.hospital, region: '', report_ids: [row.reportId], status: 'ambiguous', reason: '原文列出两个不同地点，无法确认反馈发生地点', candidates: [] }],
  })[0]
  unlinked.hospital_id = 'pending-combined-site'
  const doctors = doctorsFromDocument(document, [unlinked], run)
  assert.deepEqual(doctors.map(item => item.hospital_id).sort(), ['hospital-a', 'hospital-b'])
  assert.ok(doctors.every(item => item.disorders.includes('osdd') && item.disorders.includes('did')))
  assert.ok(doctors.every(item => item.evaluation === undefined && item.evaluation_items === undefined))
  assert.match(unlinked.unlinked_reason, /^机构归属待核对：/u)
})

test('备注单独存在时不会生成无医生无线索的医院点', () => {
  const document = {
    captured_at: '2026-12-08', region_mode: 'explicit',
    sheets: [{ index: 0, name: 'cptsd', source_row_offset: 0, merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
      ['北京', '仅备注医院', '', '', '内部来源说明', ''],
    ] }],
  }
  assert.deepEqual(sourceHospitalNames(document), [])
})

test('已审核的公开消息行可建立机构关联，未审核消息不参与定位', () => {
  const document = {
    captured_at: '2026-12-08', region_mode: 'explicit',
    sheets: [{ index: 0, name: 'cptsd', source_row_offset: 0, merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '公开消息', '患者反馈'],
      ['北京', '消息医院', '', '', '公开的机构说明', ''],
    ] }],
  }
  assert.deepEqual(sourceHospitalNames(document), [])
  document.public_messages_reviewed = true
  assert.deepEqual(sourceHospitalNames(document), [{ name: '消息医院', region: '北京' }])
})

// 保真类断言（stage 必须是 unknown、院名与姓名照抄单元格、引文能回溯）只对被覆盖的
// 那个字段让路：人工修正的定义就是偏离表格，两者不可能同时成立。让路依据只有覆盖层
// 文件本身——测试里不写名单，覆盖文件删了，curated 与「源 + 覆盖层」的整份比对就会红。
// 质量类断言（医生卡存在、已发布线索挂到机构）跑合并后的数据，一律不让路。
const OVERRIDES_DIR = 'data/overrides/reports'
const reportOverrides = existsSync(OVERRIDES_DIR)
  ? readdirSync(OVERRIDES_DIR).filter((file) => file.endsWith('.json')).map((file) => readJson(resolve(OVERRIDES_DIR, file)))
  : []
const reportOverrideFields = new Map(reportOverrides.map((record) => [
  record.id,
  new Set([...Object.keys(record.set ?? {}), ...(record.clear ?? [])]),
]))
const patchedIds = reportOverrides.filter((record) => record.action === 'patch').map((record) => record.id)
const overridden = (id, field) => reportOverrideFields.get(id)?.has(field) ?? false
/** 全局计数（病症分布、回龙观条数、某个名字的条数）只数这个字段没被覆盖的记录。 */
const faithful = (field) => sourceReports.filter((report) => !overridden(report.id, field))

test('三张主表经过审核后可重放，公开线索不带工作表定位字段', { skip: !hasSnapshot }, () => {
  assert.equal(document.feedback_reviewed, true)
  assert.equal(document.public_messages_reviewed, true)
  assert.deepEqual(document.sheets.map((sheet) => sheet.name), ['cptsd', 'osdd-did', '人格障碍有repo'])
  assert.ok(reports.every((report) => report.source_url === undefined &&
    report.source_post_id === undefined && report.evidence_context === undefined))
  assert.ok(doctors.some((doctor) => typeof doctor.note === 'string' && doctor.note.length > 0))
  assert.ok(doctors.every((doctor) => !doctor.note || !/(?:1[3-9]\d{9}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/)/iu.test(doctor.note)))
  assert.ok(isDeepStrictEqual(reports, expected), 'Curated reports differ from the reviewed import and overrides')
  assert.equal(reportsFileSchema.safeParse(readJson('data/curated/reports.json')).success, true)
  assert.equal(doctorsFileSchema.safeParse(readJson('data/curated/doctors.json')).success, true)
})

test('定位可以在本机回溯，报告与每行审核后的评价一致', { skip: !hasSnapshot }, () => {
  const rows = new Map(sourceRows(document).map(row => [row.reportId, row]))
  for (const report of sourceReports) {
    const row = rows.get(baseReportId(report.id))
    assert.ok(row, report.id)
    if (!overridden(report.id, 'hospital_name_raw')) assert.ok(report.hospital_name_raw === row.hospital)
    if (!overridden(report.id, 'hospital_region')) assert.ok(report.hospital_region === (row.region || undefined))
    if (!overridden(report.id, 'department')) assert.ok(report.department === (row.department || undefined))
    if (!overridden(report.id, 'doctor_name_raw')) assert.ok(report.doctor_name_raw === (row.doctors.join('、') || undefined))
    const text = report.evidence_full_text ?? report.evidence_quote
    if (report.lead_type === 'public_message') {
      assert.ok(row.publicMessage)
      assert.equal(text, row.publicMessage)
    } else {
      assert.ok(row.comments.length > 0)
      assert.ok(row.comments.includes(text))
    }
    assert.ok(report.evidence_quote.length <= 200)
    if (report.evidence_full_text) assert.ok(report.evidence_full_text.length <= 2000)
  }
})

test('工作表按病症分组，其他字段保持未知而不是编造', () => {
  // 病症分布说的是表格本身，控制台新增的线索不参与计数；被覆盖过病症的少数几条也不参与，
  // 否则人工改一条就把整组数字带偏。
  const grouped = faithful('disorders')
  const byDisorder = Object.fromEntries([...new Set(grouped.map((report) => report.disorders.join('/')))].sort().map((group) => [
    group,
    grouped.filter((report) => report.disorders.join('/') === group).length,
  ]))
  // 一条线索最多只带一个病症组合；跨表同引文合并会带上另一张表的病症标签，
  // 所以这里同时接受单表和合并后的组合，但拒绝来源表之外的标签。
  assert.deepEqual(Object.keys(byDisorder), ['cptsd', 'cptsd/osdd/did', 'cptsd/pd', 'osdd/did', 'osdd/did/pd', 'pd'])
  assert.equal(Object.values(byDisorder).reduce((sum, count) => sum + count, 0), grouped.length)
  assert.equal(
    grouped.filter((report) => report.disorders.includes('cptsd')).length,
    byDisorder.cptsd + byDisorder['cptsd/osdd/did'] + byDisorder['cptsd/pd'],
  )
  assert.equal(
    grouped.filter((report) => report.disorders.includes('pd')).length,
    byDisorder.pd + byDisorder['osdd/did/pd'] + byDisorder['cptsd/pd'],
  )
  for (const report of sourceReports) {
    // stage 只在没被覆盖时必须是 unknown：人工改过阶段就是层里那个值。
    if (!overridden(report.id, 'stage')) assert.equal(report.stage, 'unknown')
    assert.equal(report.published_at, undefined)
    assert.equal(report.published_at_precision, 'unknown')
    assert.equal(report.diagnosis_claimed, undefined)
    assert.equal(report.verification.level, 'unverified')
    assert.equal(report.experience, null)
    assert.equal(report.evidence_source, 'article')
    // 只有挂不上机构的线索不发布；姓名格写科室、团队、整段科室介绍的行也照样发布，
    // 名称用姓名格那串原文（见 m04980：它和具体医生一样上卡，诊室显示「无」）。
    // 作者要求拿掉某一条时改的是 status，那条不再算 published——这是发布与否的唯一出口。
    if (report.status === 'unlinked') {
      assert.equal(report.status, 'unlinked')
      assert.match(report.unlinked_reason, /^(机构未定位|机构归属待核对)：/u)
      if (report.hospital_id) {
        assert.ok(readJson('data/curated/hospitals.json').items.some(hospital => hospital.id === report.hospital_id && hospital.location_status === 'pending'))
      } else {
        const run = readJson(LOCATION_EVIDENCE)
        assert.ok(run.multi_site_doctors?.some(site => site.source_name === report.hospital_name_raw), '无法确定出诊地点的多机构评价不应造一个合并医院')
      }
    } else if (overridden(report.id, 'status')) {
      assert.equal(report.unlinked_reason, undefined)
    } else {
      assert.equal(report.status, 'published')
      assert.equal(report.unlinked_reason, undefined)
      assert.equal(report.withheld_reason, undefined)
    }
    if (report.disorders.includes('pd')) assert.deepEqual(report.source_topics, ['人格障碍'])
    else assert.equal(report.source_topics, undefined)
  }
})

test('同格不同发言各自产出线索并保留在对应医生档案', () => {
  const source = {
    captured_at: '2026-11-27T00:00:00Z', region_mode: 'explicit', feedback_reviewed: true,
    sheets: [{ index: 0, name: 'cptsd', merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
      ['北京', '示例医院', '', '示例团队', '本机备注', '作者甲：第一条评价\n作者乙：第二条评价'],
    ] }],
    doctor_rosters: [{ sheet: 'cptsd', row: 2, names: ['甲医生', '乙医生'] }],
  }
  const [row] = sourceRows(source)
  const leads = reportsFromDocument(source)
  assert.deepEqual(row.doctors, ['甲医生', '乙医生'])
  assert.equal(row.comments.length, 2)
  assert.equal(leads.length, 2)
  assert.deepEqual(leads.map(item => item.evidence_quote), row.comments)
  assert.deepEqual(leads.map(item => item.id), [row.reportId, `${row.reportId}-p2`])
  assert.ok(leads.every(item => item.doctor_name_raw === '甲医生、乙医生'))
  assert.ok(leads.every(item => !/作者甲|作者乙|本机备注|示例团队/u.test(item.evidence_quote)))
})

test('机构名与地区会去除不可见格式字符后再与定位依据匹配', () => {
  const source = {
    captured_at: '2026-11-27T00:00:00Z', region_mode: 'explicit', feedback_reviewed: true,
    sheets: [{ index: 0, name: 'cptsd', merges: [], values: [
      ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
      ['安徽\u200b', '合肥立心精神病医院\u200b', '', '甲医生', '', '已审核评价'],
    ] }],
  }

  const [row] = sourceRows(source)
  assert.equal(row.region, '安徽')
  assert.equal(row.hospital, '合肥立心精神病医院')
})

test('医生档案与本批线索、定位和覆盖层可完整重放', { skip: !hasSnapshot }, () => {
  const hospitalIds = new Set(readJson('data/curated/hospitals.json').items.map(item => item.id))
  assert.deepEqual(doctors, applyStoredOverrides('doctors', doctorsWithLocations(document, expected)))
  const wang = doctors.find((doctor) => doctor.name === '王文强')
  assert.equal(wang?.department, '心理多学科门诊')
  assert.ok(wang?.note?.includes('人格障碍'))
  assert.equal(new Set(doctors.map(doctor => doctor.id)).size, doctors.length)
  assert.ok(doctors.every(doctor => doctor.disorders.length > 0), '没有评价的医生名录也应保留来源表病种分类')
  const rosterOnly = doctors.filter(doctor => !doctor.evaluation && !doctor.evaluation_items?.length)
  assert.ok(rosterOnly.length > 0)
  assert.ok(rosterOnly.every(doctor => doctor.disorders.length > 0))
  for (const doctor of doctors) {
    assert.match(doctor.id, /^kdocs-doctor-[0-9a-f]{12}$/)
    assert.ok(hospitalIds.has(doctor.hospital_id), doctor.hospital_id)
    assert.equal(doctor.title, '')
    assert.doesNotMatch(`${doctor.department}${doctor.title}`, /未录入|未知|暂无/u)
    assert.equal(doctor.last_verified_at, undefined)
    const evaluations = doctor.evaluation_items ?? []
    if (evaluations.every(item => item.text.replace(/\s+/gu, '').length < 20)) {
      assert.equal(doctor.evaluation_echoes_report, undefined)
    }
  }
})

test('保真断言的让路只发给覆盖层里真实存在的字段', () => {
  // 让路是绕过保真断言的唯一通道，所以它必须能被对账：每条 patch 覆盖都要命中一条真线索，
  // 每条被让路的记录都要有一份覆盖文件。少一份就说明名单与实际脱节了。
  for (const record of reportOverrides) {
    if (record.action === 'remove') {
      assert.ok(
        !reports.some((report) => report.id === record.id),
        `已撤下的线索仍留在公开数据：${record.id}`,
      )
      continue
    }
    assert.ok(
      reports.some((report) => report.id === record.id),
      `覆盖层指向了不存在的线索：${record.id}`,
    )
    if (record.action !== 'patch') continue
    assert.ok(reportOverrideFields.get(record.id).size > 0, `${record.id} 的 patch 没有任何字段`)
  }
  const skipped = patchedIds.filter((id) => reportOverrideFields.get(id).size > 0)
  assert.equal(skipped.length, reportOverrides.filter((record) => record.action === 'patch').length)
})

test('已发布线索点到的每个名称，在那家医院都有卡可点开', () => {
  const cards = new Set(doctors.map((doctor) => `${doctor.hospital_id}\u0000${doctor.name}`))
  const missing = []
  for (const report of reports) {
    if (report.status !== 'published' || !report.hospital_id) continue
    for (const name of (report.doctor_name_raw ?? '').split(/[、,，]/u).map((part) => part.trim()).filter(Boolean)) {
      if (!cards.has(`${report.hospital_id}\u0000${name}`)) missing.push(`${report.id} → ${name}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('机构清单等于本轮定位依据加覆盖层，未定位的线索保留院名而不编造坐标', { skip: !hasSnapshot }, () => {
  // 控制台新增的医院只存在覆盖层里，所以比对基准是「定位依据 + 覆盖层」，与 validate-data 一致。
  assert.deepEqual(
    readJson('data/curated/hospitals.json').items,
    existsSync(LOCATION_EVIDENCE) ? (() => {
      const run = readJson(LOCATION_EVIDENCE)
      assert.deepEqual(
        run.results.map(target => `${target.name}\u0000${target.region}`).sort(),
        locationTargets(reportsFromDocument(document), sourceHospitalNames(document, run)).map(target => `${target.name}\u0000${target.region}`).sort(),
        '定位依据必须覆盖三张主表内的每个医生/线索机构',
      )
      const targets = sourceHospitalNames(document, run).filter(target => !locatedHospitalId(target, run))
      return withManualCoordinates(applyStoredOverrides('hospitals', [
        ...hospitalsFromRun(run),
        ...pendingHospitals(targets),
      ]), readManualLocations())
    })() : [],
  )
  // 机构数从两个互相独立的来源对账：左边是烘焙产物（curated/hospitals.json），
  // 右边是定位依据里的机构数减去覆盖层的 remove 墓碑（各自读各自的文件）。
  // 两边读同一个派生值就成了自证，所以这里刻意不拿 applyStoredOverrides 的结果当基准。
  const evidenceRun = existsSync(LOCATION_EVIDENCE) ? readJson(LOCATION_EVIDENCE) : undefined
  const evidenceHospitals = evidenceRun ? hospitalsFromRun(evidenceRun) : []
  const removedHospitals = existsSync('data/overrides/hospitals')
    ? readdirSync('data/overrides/hospitals')
      .filter((file) => file.endsWith('.json'))
      .map((file) => readJson(resolve('data/overrides/hospitals', file)))
      .filter((record) => record.action === 'remove')
      .map((record) => record.id)
    : []
  assert.deepEqual(
    removedHospitals.filter((id) => !evidenceHospitals.some((hospital) => hospital.id === id)),
    [],
    '墓碑指向了定位依据里不存在的机构',
  )
  // 控制台新增的医院带 local- 前缀，另行计数：它们不在定位依据里。
  assert.equal(
    readJson('data/curated/hospitals.json').items.filter((item) => !item.id.startsWith('local-')).length,
    evidenceHospitals.length - removedHospitals.length + pendingHospitals(
      sourceHospitalNames(document, evidenceRun).filter(target => !locatedHospitalId(target, evidenceRun)),
    ).length,
  )
  const unlocated = reports.filter((report) => report.status === 'unlinked')
  assert.ok(unlocated.every((report) => report.hospital_name_raw && (
    report.hospital_id?.startsWith('pending-') ||
    (!report.hospital_id && report.unlinked_reason?.startsWith('机构归属待核对：'))
  )))
  assert.equal(readJson('data/curated/provinces.json').items.length, 34)
  assert.equal(readJson('data/curated/disorders.json').items.length, 7)
  assert.ok(!existsSync('data/evidence/manifest.json'))
  assert.ok(!existsSync('data/evidence/xiaohongshu'))
  assert.deepEqual(existsSync('data/runs') ? readdirSync('data/runs') : [], [])
  for (const report of reports) {
    // 源转写的 id 来自 kdocs；控制台新增的按约定带 local- 前缀，两种都算合法来源。
    assert.match(report.id, /^(?:lead-|kdocs-|local-)/)
    if (report.hospital_id) assert.match(report.hospital_id, /^(?:kdocs-amap-|pending-)/)
    assert.doesNotMatch(JSON.stringify(report), /xiaohongshu|xsec_token|author_|parent_author|reply_to_author|ip_location|retired-2026/u)
  }
  for (const folder of ['data/curated', 'data/generated', 'data/evidence']) {
    for (const file of readdirSync(folder, { recursive: true })) {
      if (String(file).endsWith('.json')) assert.doesNotMatch(readFileSync(resolve(folder, String(file)), 'utf8'), /xiaohongshu\.com|xsec_token|parent_author|reply_to_author|ip_location/u)
    }
  }
})

test('同一医生的不同反馈保留，完全相同的跨表重复合并', () => {
  const header = ['地区', '医院名称', '诊室', '姓名', '备注', '评价']
  const first = ['北京', '甲医院', '', '张三', '', 'alice：第一段\nbob：第二段']
  const second = ['北京', '甲医院', '', '张三', '', 'carol：第三段']
  const duplicated = ['北京', '甲医院', '', '张三', '', '相同的独立反馈']
  const mini = { captured_at: '2026-11-21T00:00:00Z', region_mode: 'explicit', sheets: [
    {index: 0, name: 'cptsd', merges: [], values: [header, first, second, duplicated]},
    {index: 1, name: 'osdd-did', merges: [], values: [header, duplicated]},
  ] }
  const items = mergeExactDuplicateReports(reportsFromDocument(mini))
  assert.equal(items.length, 4)
  const sameFeedback = items.filter(item => item.evidence_quote === '相同的独立反馈')
  assert.equal(sameFeedback.length, 1)
  assert.deepEqual(sameFeedback[0].disorders, ['cptsd', 'osdd', 'did'])
  const [doctor] = doctorsFromDocument(mini, items)
  assert.equal(doctor.evaluation, undefined)
  assert.deepEqual(doctor.evaluation_items.map(item => item.text), [
    '第一段', '第二段', '第三段', '相同的独立反馈',
  ])
})

test('正文相同但医生或机构不同不合并', () => {
  const header = ['地区', '医院名称', '诊室', '姓名', '备注', '评价']
  const mini = { captured_at: '2026-11-21T00:00:00Z', region_mode: 'explicit', sheets: [{
    index: 0,
    name: 'cptsd',
    merges: [],
    values: [
      header,
      ['北京', '甲医院', '', '张三', '', '同一段反馈'],
      ['北京', '甲医院', '', '李四', '', '同一段反馈'],
      ['北京', '乙医院', '', '张三', '', '同一段反馈'],
    ],
  }] }
  assert.equal(mergeExactDuplicateReports(reportsFromDocument(mini)).length, 3)
})

test('同一张表里两条同文短评仍各自保留', () => {
  const header = ['地区', '医院名称', '诊室', '姓名', '备注', '评价']
  const mini = { captured_at: '2026-11-21T00:00:00Z', region_mode: 'explicit', sheets: [{
    index: 0,
    name: 'cptsd',
    merges: [],
    values: [
      header,
      ['北京', '甲医院', '', '张三', '', '很好'],
      ['北京', '甲医院', '', '张三', '', '很好'],
    ],
  }] }
  assert.equal(mergeExactDuplicateReports(reportsFromDocument(mini)).length, 2)
})

test('高德用机构主体或指定院区，多点和未找到的机构不挂点', () => {
  const { results } = readJson(LOCATION_EVIDENCE)
  for (const result of results.filter(item => item.status !== 'geocoded')) assert.equal(result.chosen, undefined)
  const hospitals = hospitalsFromRun(readJson(LOCATION_EVIDENCE))
  const campuses = new Map(results.filter(item => item.chosen && item.campus).map(item => [item.chosen.id, item.campus]))
  for (const item of results.filter(item => item.chosen && item.selection_rule !== 'institution-building')) {
    assert.ok(item.selection_rule)
    const hospital = hospitals.find(hospital => hospital.id === `kdocs-amap-${item.chosen.id.toLowerCase()}`)
    const campus = campuses.get(item.chosen.id)
    assert.equal(hospital?.name, campus && !item.chosen.name.includes(campus) ? item.chosen.name + '（' + campus + '）' : item.chosen.name)
  }

})

test('常规构建与校验命令不再调用退役的采集入口', () => {
  const scripts = readJson('package.json').scripts
  for (const name of ['prebuild', 'data:validate', 'data:build', 'data:stats']) assert.doesNotMatch(scripts[name], /scripts\/collect|fix-privacy|data\/raw/u)
  assert.ok(!Object.keys(scripts).some((name) => name.startsWith('collect:') || name === 'evidence:manifest' || name === 'audit:sources'))
})

test('校验器拒绝私人标识与改动过的引文，并拒绝结构不成立的工作表', { skip: !hasSnapshot }, () => {
  mkdirSync('tmp', { recursive: true })
  const fixture = mkdtempSync(resolve('tmp/data-source-'))
  try {
    cpSync('data/curated', resolve(fixture, 'data/curated'), { recursive: true })
    // 覆盖层也得一起搬：curated 是「源转写 + 覆盖层」烘焙出来的，只搬一半校验器必然对不上。
    if (existsSync('data/overrides')) cpSync('data/overrides', resolve(fixture, 'data/overrides'), { recursive: true })
    mkdirSync(resolve(fixture, SOURCE_CAPTURE, '..'), { recursive: true })
    cpSync(SOURCE_CAPTURE, resolve(fixture, SOURCE_CAPTURE))
    for (const path of [LOCATION_EVIDENCE, MANUAL_LOCATION_FILE]) {
      if (!existsSync(path)) continue
      mkdirSync(resolve(fixture, path, '..'), { recursive: true })
      cpSync(path, resolve(fixture, path))
    }
    const file = readJson('data/curated/reports.json')
    file.items[0].evidence_context = { parent_author: 'test-private-identity' }
    file.items[0].evidence_quote = '未经审核的示例评价'
    writeFileSync(resolve(fixture, 'data/curated/reports.json'), JSON.stringify(file))
    const result = spawnSync(process.execPath, [resolve('scripts/validate-data.ts')], { cwd: fixture, encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /公开数据不得包含私人标识/u)
    assert.match(result.stderr, /与主线表格转写不一致/u)

    cpSync('data/curated/reports.json', resolve(fixture, 'data/curated/reports.json'))
    const validateSheets = (source) => {
      writeFileSync(resolve(fixture, SOURCE_CAPTURE), JSON.stringify(source))
      return spawnSync(process.execPath, [resolve('scripts/validate-data.ts')], { cwd: fixture, encoding: 'utf8' })
    }
    assert.equal(validateSheets(document).status, 0)
    for (const source of [
      { ...document, sheets: [] },
      { ...document, sheets: document.sheets.map((sheet, index) => ({ ...sheet, index: index + 3 })) },
      { ...document, sheets: document.sheets.map((sheet, index) => (index === 1 ? { ...sheet, values: sheet.values.slice(0, 1) } : sheet)) },
    ]) {
      const invalid = validateSheets(source)
      assert.equal(invalid.status, 1)
      assert.match(invalid.stderr, /按工作表顺序包含表头与全部数据行/u)
    }
  } finally {
    assert.ok(fixture.startsWith(`${resolve('tmp')}/`) || fixture.startsWith(`${resolve('tmp')}\\`))
    rmSync(fixture, { recursive: true })
  }
})

test('昵称独占一行时剥掉，标注前缀不当成第二个人', () => {
  // 原表里常有一格写成「昵称 / 换行 / repo：正文」：昵称不带冒号，正文开头是标注。
  // 以前把「短词 + 冒号」一律当署名，会切出一条只剩昵称的假评价（页面上就是一张只有两个字的卡）。
  assert.deepEqual(
    evaluationComments('尘尘\nrepo：厦门仙岳医院吴为阁医生对创伤有了解\n09-16\n治疗方法倾向于CBT'),
    ['repo：厦门仙岳医院吴为阁医生对创伤有了解\n09-16\n治疗方法倾向于CBT'],
  )
  assert.deepEqual(
    evaluationComments('兰因\n回复 momo : 我只去了一次心理咨询'),
    ['回复 momo : 我只去了一次心理咨询'],
  )
  // 正文中间冒出来的「补一个费用前提：」不是换了个人，但它另起一段：
  // 并进上一条会让这段费用信息只剩在全文里，卡片上看不到（cptsd 第 33 行就是这么丢的）。
  assert.deepEqual(
    evaluationComments('鲸鲸小冰\n来repo一下。\n补一个费用前提：前面做过检查可以沿用'),
    ['来repo一下。', '补一个费用前提：前面做过检查可以沿用'],
  )
  // 一格里真有两个人说话，仍然按署名分开
  assert.deepEqual(evaluationComments('alice：我去了\nbob：我也去过'), ['我去了', '我也去过'])
  assert.deepEqual(evaluationComments('alice：第一次反馈\nalice：第二次反馈'), ['第一次反馈', '第二次反馈'])
  // 新版工作簿用空行分隔同一格里的多条匿名反馈；每条反馈必须各占一张卡，不能并成一段。
  assert.deepEqual(
    evaluationComments('匿名反馈1：第一次反馈。反馈日期：2026.6\n\n第二次反馈。反馈日期：2026.7'),
    ['第一次反馈。反馈日期：2026.6', '第二次反馈。反馈日期：2026.7'],
  )
  assert.deepEqual(
    evaluationComments('第一段没有署名\n\n第二段也没有署名'),
    ['第一段没有署名', '第二段也没有署名'],
  )
  // 单独占一段的日期属于上一条反馈，不是一张只有日期的评价卡。
  assert.deepEqual(
    evaluationComments('第一条反馈\n\n2026.9\n\n第二条反馈\n\n2026.10'),
    ['第一条反馈\n反馈日期：2026.9', '第二条反馈\n反馈日期：2026.10'],
  )
  assert.deepEqual(evaluationComments('2026.9'), [])
  assert.deepEqual(evaluationComments('第一行\n第二行'), ['第一行\n第二行'])
})

test('平台专长介绍不进线索，落到医生档案的 specialties', () => {
  // 备注格里的「第三方页面显示擅长…」说的是平台怎么写这位医生，不是病友的就诊经历。
  // 当成线索会拿宣传语当病友的话；而且这一行后面若还有作者自己补的话，那句话才是线索。
  const mini = {
    captured_at: '2026-11-09T00:00:00Z',
    sheets: [
      {
        index: 0,
        name: 'cptsd',
        merges: [],
        values: [
          ['地区', '医院名称', '诊室', '姓名', '备注', '评价'],
          ['海南', '海南安宁医院', '精神科', '刘向来', '第三方页面显示擅长创伤后应激障碍、多重人格等', ''],
          ['海南', '海南省安宁医院', '精神科', '张三', '第三方页面显示擅长创伤后应激障碍', '这位医生问得很细'],
        ],
      },
    ],
  }
  const produced = reportsFromDocument(mini)
  assert.equal(produced.length, 1, '只有一句平台专长介绍的行不该产出线索')
  assert.equal(produced[0].evidence_quote, '这位医生问得很细')
  assert.ok(!produced.some((report) => /^第三方页面显示/u.test(report.evidence_quote)))

  // 专长从同一句里解析，尾巴（「等疾病的诊治」「等，出版有…」）要剥掉，引号要脱掉
  assert.deepEqual(specialtiesFromNote('第三方页面显示擅长创伤后应激障碍、多重人格等'), ['创伤后应激障碍', '多重人格'])
  assert.deepEqual(
    specialtiesFromNote('第三方页面显示擅长“创伤应激障碍”'),
    ['创伤应激障碍'],
  )
  assert.deepEqual(
    specialtiesFromNote('第三方页面显示擅长睡眠障碍、焦虑障碍等疾病的诊治'),
    ['睡眠障碍', '焦虑障碍'],
  )
  assert.deepEqual(
    specialtiesFromNote('第三方页面显示擅长焦虑障碍、应激障碍等，出版有《示例书》'),
    ['焦虑障碍', '应激障碍'],
  )
  assert.deepEqual(specialtiesFromNote('有小红书账号，初诊只在国际部'), [], '普通备注不解析成专长')
})

test('患者反馈不导入为平台专长介绍', () => {
  const offenders = reports
    .filter((report) => report.lead_type === 'patient_feedback' && report.status === 'published' && /^第三方页面显示/u.test(report.evidence_quote ?? ''))
    .map((report) => report.id)
  assert.deepEqual(offenders, [], '平台专长介绍不是病友的话，不能当线索')
})

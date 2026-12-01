const state = {
  entity: 'reports',
  query: '',
  items: [],
  selected: null,
  detail: null,
  run: null,
  logLines: [],
  geo: { id: null, candidates: [], selected: null, filter: '' },
  workbook: { id: null, entries: [], decisions: new Map(), deletions: new Map() },
}

const $ = (id) => document.getElementById(id)
let listRequest = 0
let detailRequest = 0

function canLeaveEditor() {
  const selector = $('insertForm').hidden ? '#fields [data-field], #reasonField' : '#insertFields input, #insertFields textarea, #insertFields select, #insertReason'
  const dirty = Array.from(document.querySelectorAll(selector)).some((input) => {
    if (input.type === 'checkbox') return input.checked !== input.defaultChecked
    if (input.tagName === 'SELECT') return input.value !== (input.dataset.initialValue ?? input.options[0]?.value)
    return input.value !== input.defaultValue
  })
  return !dirty || window.confirm('这份修改还没保存。要放弃修改吗？')
}

async function runEditorAction(action, message) {
  const layout = document.querySelector('.layout')
  if (layout.inert) return
  detailRequest++
  $('editorStatus').textContent = message
  layout.inert = true
  try {
    await action()
  } finally {
    layout.inert = false
    $('editorStatus').textContent = ''
  }
}

async function api(path, options) {
  const response = await fetch(path, options)
  const text = await response.text()
  const body = text ? JSON.parse(text) : {}
  if (!response.ok) {
    const error = new Error(body.error || `请求失败（${response.status}）`)
    error.body = body
    throw error
  }
  return body
}

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

async function loadStatus() {
  const status = await api('/api/status')
  const git = status.git ?? {}
  const bits = []
  if (git.branch) bits.push(git.branch)
  if (typeof git.dirty === 'number') bits.push(git.dirty > 0 ? `${git.dirty} 处未提交` : '工作区干净')
  bits.push(status.hasKey ? `Key ${status.maskedKey}` : '未配置 Key')
  if (status.running) bits.push('任务运行中')
  $('status').textContent = bits.join(' · ')
  $('runButton').disabled = Boolean(status.running)
  $('cancelButton').disabled = !status.running
}

async function loadList(openFirst = false) {
  const request = ++listRequest
  const { entity, query } = state
  let data
  try {
    data = await api(`/api/entities?type=${encodeURIComponent(entity)}&q=${encodeURIComponent(query)}`)
  } catch (error) {
    if (request === listRequest && query === state.query) $('listMeta').textContent = `列表加载失败：${error.message}`
    return
  }
  if (request !== listRequest || query !== state.query) return
  state.items = data.items
  const list = $('results')
  list.replaceChildren()
  for (const item of state.items) {
    const li = element('li')
    const button = element('button', `result${state.selected === item.id ? ' is-active' : ''}`)
    button.type = 'button'
    button.dataset.id = item.id
    button.append(element('span', 'result-title', item.title || item.id))
    if (item.subtitle) button.append(element('span', 'result-sub', item.subtitle))
    if (item.hasOverride) button.append(element('span', 'badge', '已改'))
    button.addEventListener('click', async () => {
      if (state.selected === item.id && $('insertForm').hidden) {
        detailRequest++
        $('editorTitle').focus()
        return
      }
      if (canLeaveEditor() && await loadDetail(item.id)) $('editorTitle').focus()
    })
    li.append(button)
    list.append(li)
  }
  const label = ENTITY_LABELS[state.entity] ?? state.entity
  $('listMeta').textContent = state.items.length === 0 ? `没有匹配的${label}` : `${label} · ${state.items.length} 条`
  if (openFirst && state.items.length > 0 && !state.detail && $('insertForm').hidden) {
    await loadDetail(state.items[0].id)
  }
}

function highlight() {
  for (const button of $('results').querySelectorAll('.result')) {
    button.classList.toggle('is-active', button.dataset.id === state.selected)
  }
}

async function loadDetail(id) {
  const request = ++detailRequest
  let detail
  try {
    detail = await api(`/api/entities/${encodeURIComponent(state.entity)}/${encodeURIComponent(id)}`)
  } catch (error) {
    if (request === detailRequest) $('listMeta').textContent = `无法读取条目：${error.message}`
    return false
  }
  if (request !== detailRequest) return false
  state.selected = id
  state.detail = detail
  $('insertForm').hidden = true
  highlight()
  renderEditor()
  return true
}

function renderEditor() {
  const detail = state.detail
  $('editorEmpty').hidden = Boolean(detail)
  $('editor').hidden = !detail
  $('insertForm').hidden = true
  if (!detail) return
  $('editorTitle').textContent = detail.title || detail.id
  const bits = [detail.id]
  if (detail.inserted) bits.push('本地新增（仅覆盖层）')
  if (detail.removed) bits.push('已删除（本地墓碑，源头不动）')
  if (detail.override) bits.push(`已改 · ${detail.override.by} · ${detail.override.at}`)
  if (detail.references && detail.references.count > 0) {
    bits.push(`${detail.references.count} 条线索引用此医生名，保存时会一起更新`)
  }
  $('editorMeta').textContent = bits.join(' · ')
  $('resetButton').disabled = !detail.override && !detail.removed && !detail.inserted
  const withheld = (detail.readonly ?? []).some((row) => row.name === 'status' && row.value === 'withheld')
  if (state.entity === 'hospitals') {
    $('deleteButton').textContent = detail.removed ? '恢复该机构' : '撤下该机构'
  } else if (state.entity === 'reports') {
    $('deleteButton').textContent = withheld ? '恢复展示' : detail.inserted ? '删除本地新增' : '撤下（不再展示）'
  } else {
    $('deleteButton').textContent = detail.removed ? '撤销删除' : detail.inserted ? '删除本地新增' : '删除'
  }
  const fields = $('fields')
  fields.replaceChildren()
  for (const field of detail.fields) {
    const wrap = element('div', `field${field.fromOverride ? ' is-overridden' : ''}`)
    const label = element('label', null, field.label)
    label.htmlFor = `field-${field.name}`
    label.append(element('code', 'raw-name', field.name))
    let input
    if (field.options && field.options.length > 0) {
      input = element('select')
      for (const option of field.options) {
        const node = element('option', null, field.optionLabels?.[option] ?? option)
        node.value = option
        if (option === field.value) node.selected = true
        input.append(node)
      }
      if (field.value && !field.options.includes(field.value)) {
        const extra = element('option', null, `${field.value}（未知值）`)
        extra.value = field.value
        extra.selected = true
        input.prepend(extra)
      }
      input.dataset.initialValue = input.value
    } else {
      const multiline = field.value.length > 60 || ['原文摘录', '备注', '评价', '就诊经历'].includes(field.label)
      input = element(multiline ? 'textarea' : 'input')
      if (multiline) input.defaultValue = field.value
      else {
        input.type = 'text'
        input.defaultValue = field.value
      }
    }
    input.id = `field-${field.name}`
    input.dataset.field = field.name
    wrap.append(label, input)
    fields.append(wrap)
  }
  const contextBlock = $('contextBlock')
  const contextList = $('contextList')
  contextList.replaceChildren()
  contextBlock.hidden = detail.context.length === 0
  for (const row of detail.context) {
    contextList.append(element('dt', null, row.label))
    contextList.append(element('dd', null, row.value))
  }
  const readonlyBlock = $('readonlyBlock')
  const readonlyList = $('readonlyList')
  readonlyList.replaceChildren()
  readonlyBlock.hidden = (detail.readonly ?? []).length === 0
  for (const row of detail.readonly ?? []) {
    readonlyList.append(element('dt', null, row.label))
    readonlyList.append(element('dd', null, row.value))
  }
  void loadGeo(detail)
  $('reasonField').defaultValue = detail.reason || ''
  $('reasonField').value = $('reasonField').defaultValue
  $('diffPanel').hidden = true
}

function collectPatch() {
  const patch = {}
  for (const input of $('fields').querySelectorAll('[data-field]')) {
    patch[input.dataset.field] = input.value
  }
  return patch
}

function renderDiff(diff, path, options = {}, panelId = 'diffPanel') {
  const panel = $(panelId)
  panel.replaceChildren()
  panel.hidden = false
  const rows = [...diff, ...(options.cascade ?? []).map((row) => ({
    field: `线索 ${row.reportId} · 医生姓名`,
    before: row.before,
    after: row.after,
  }))]
  panel.append(element('h3', null, options.check?.ok === false ? '操作未完成' : rows.length === 0 ? '没有字段变化' : `已保存 ${rows.length} 个字段`))
  if (options.check) {
    panel.append(element('p', `diff-check ${options.check.ok ? 'is-ok' : 'is-failed'}`, options.check.message))
  }
  for (const warning of options.warnings ?? []) {
    panel.append(element('p', 'diff-warning', warning))
  }
  if (options.action) {
    const action = element('button', 'ghost diff-action', options.action.label)
    action.type = 'button'
    action.addEventListener('click', options.action.run)
    panel.append(action)
  }
  for (const row of rows) {
    const wrap = element('div', 'diff-row')
    wrap.append(element('span', 'diff-field', row.field))
    wrap.append(element('span', 'diff-before', row.before || '（空）'))
    wrap.append(element('span', 'diff-after', row.after || '（空）'))
    panel.append(wrap)
  }
  if (path) panel.append(element('p', 'meta', `写入 ${path}`))
  if (options.tail) {
    const details = element('details', 'diff-details')
    details.append(element('summary', null, '完整日志'))
    details.append(element('pre', 'diff-tail', options.tail))
    panel.append(details)
  }
}

async function loadGeo(detail) {
  const block = $('geoBlock')
  if (state.entity !== 'hospitals') {
    block.hidden = true
    return
  }
  block.hidden = false
  const geo = state.geo = { id: detail.id, candidates: [], selected: null, filter: '' }
  $('geoCurrent').textContent = '正在读取定位…'
  $('geoQuery').disabled = false
  $('geoFilter').disabled = false
  $('geoFilter').value = ''
  $('geoExact').textContent = ''
  $('geoCandidates').replaceChildren()
  $('geoPick').disabled = true
  $('geoResult').hidden = true
  $('geoStatus').textContent = ''
  try {
    const data = await api(`/api/hospitals/${encodeURIComponent(detail.id)}/location`)
    if (state.detail !== detail || state.geo !== geo) return
    if (data.autoLocated) {
      // 已有自动定位（coordinates_source = geocoded）的机构：人工选点不会被覆盖，
      // 所以入口直接置灰并说明原因，避免「点了没反应」。新建机构没坐标，不在这条里。
      $('geoQuery').disabled = true
      $('geoFilter').disabled = true
      $('geoPick').disabled = true
      $('geoCurrent').textContent = '该机构已有自动定位（coordinates_source = geocoded），人工选点不会覆盖。'
      $('geoStatus').textContent = '要替换自动定位需要另一个显式动作，目前没有开放。'
      return
    }
    const chosen = data.entry?.chosen
    if (data.approximate) {
      // province-centroid 是省级近似位置（数据侧派生的临时值），不是自动定位，
      // 允许重选；要在旁边说清，不然人会以为当前坐标是准的。
      $('geoCurrent').textContent = `当前是省级近似位置（province-centroid）：${data.coordinates?.lng},${data.coordinates?.lat}，选定后会被替换。`
      $('geoStatus').textContent = '可以查候选并重选；选定后这条近似坐标会被替换。'
      return
    }
    $('geoCurrent').textContent = chosen
      ? `当前定位：${chosen.name}（${chosen.location}）`
      : data.entry?.status === 'queried'
        ? '查过候选，但还没有选定位置。'
        : data.coordinates
          ? `当前定位：${data.coordinates.lng},${data.coordinates.lat}（来源 ${data.source ?? '未知'}）`
          : '还没有坐标；点「查候选」开始。'
  } catch (error) {
    if (state.detail === detail && state.geo === geo) $('geoStatus').textContent = error.message
  }
}

function renderGeoCandidates() {
  const list = $('geoCandidates')
  list.replaceChildren()
  const keyword = state.geo.filter.trim().toLowerCase()
  const visible = keyword
    ? state.geo.candidates.filter((candidate) => candidate.name.toLowerCase().includes(keyword))
    : state.geo.candidates
  const hospitalName = (state.detail?.title ?? '').trim()
  const exact = state.geo.candidates.filter((candidate) => candidate.name.trim() === hospitalName).length
  if (state.geo.candidates.length > 0) {
    $('geoExact').textContent = `共 ${state.geo.candidates.length} 条候选；名称完全一致 ${exact} 条。${
      exact === 1 ? '那一条就是同名机构。' : exact === 0 ? '没有同名机构，请核对名称或省份。' : ''
    }`
  } else {
    $('geoExact').textContent = ''
  }
  if (visible.length === 0) {
    list.append(element('p', 'meta', '没有名称包含这个词的候选；清空过滤框看全部。'))
    return
  }
  for (const candidate of visible) {
    const row = element('button', 'geo-candidate')
    row.type = 'button'
    row.dataset.poi = candidate.id
    if (state.geo.selected === candidate.id) row.classList.add('is-selected')
    row.append(element('span', 'geo-candidate-name', `${candidate.shortlisted ? '· ' : ''}${candidate.name}`))
    row.append(element('span', 'geo-candidate-meta', [candidate.region, candidate.address, candidate.typecode ? `typecode=${candidate.typecode}` : ''].filter(Boolean).join(' · ')))
    if (candidate.usedBy) {
      row.append(element('span', 'geo-candidate-warn', `这个位置已用于 ${candidate.usedBy}`))
    }
    row.addEventListener('click', () => {
      state.geo.selected = candidate.id
      for (const node of list.querySelectorAll('.geo-candidate')) {
        node.classList.toggle('is-selected', node.dataset.poi === candidate.id)
      }
      $('geoPick').disabled = false
    })
    list.append(row)
  }
}

async function queryGeo() {
  const geo = state.geo
  if (!geo.id) return
  $('geoStatus').textContent = '正在向高德查询…'
  $('geoPick').disabled = true
  try {
    const data = await api(`/api/hospitals/${encodeURIComponent(geo.id)}/location-query`, { method: 'POST' })
    if (state.geo !== geo) return
    state.geo.candidates = data.candidates ?? []
    state.geo.selected = null
    $('geoFilter').value = state.geo.filter
    renderGeoCandidates()
    $('geoStatus').textContent = state.geo.candidates.length > 0
      ? `查到 ${state.geo.candidates.length} 条候选；点一条选中，再点「用这个位置写入」。`
      : '高德没有查到候选。检查机构名称与省份是否写全，改完再查；不要手填经纬度。'
  } catch (error) {
    if (state.geo === geo) $('geoStatus').textContent = error.message
  }
}

async function pickGeo() {
  const id = state.detail?.id
  const poiId = state.geo.selected
  if (!id || !poiId) return
  $('geoStatus').textContent = '正在写入本机定位…'
  try {
    const data = await api(`/api/hospitals/${encodeURIComponent(id)}/location-pick`, {
      method: 'POST',
      body: JSON.stringify({ poiId }),
    })
    const chosen = data.chosen
    const usedNote = data.usedBy ? `⚠ 这个位置已用于 ${data.usedBy}，两个机构会叠成一个图钉。` : ''
    $('geoStatus').textContent = `已写入本机定位，data/evidence/locations/amap-manual.json 里会多一条。${usedNote ? ' ' + usedNote : ''}`
    $('geoCurrent').textContent = chosen ? `当前定位：${chosen.name}（${chosen.location}）` : ''
    const panel = $('geoResult')
    panel.replaceChildren()
    panel.hidden = false
    panel.append(element('h3', null, '已选定的位置'))
    const rows = [
      ['机构', chosen?.name ?? ''],
      ['经纬度', chosen?.location ?? ''],
      ['地址', [chosen?.pname, chosen?.cityname, chosen?.adname, chosen?.address].filter(Boolean).join(' ')],
      ['typecode', chosen?.typecode ?? ''],
    ]
    for (const [field, value] of rows) {
      const row = element('div', 'diff-row')
      row.append(element('span', 'diff-field', field))
      row.append(element('span', 'diff-after', value || '（空）'))
      panel.append(row)
    }
    panel.append(element('p', 'meta', '文件：data/evidence/locations/amap-manual.json'))
  } catch (error) {
    $('geoStatus').textContent = error.message
  }
}

async function save() {
  if (!state.detail) return
  const id = state.detail.id
  const patch = collectPatch()
  try {
    const result = await api('/api/overrides', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity: state.entity, id, patch, reason: $('reasonField').value }),
    })
    await loadDetail(id)
    await loadList()
    renderDiff(result.diff, result.path, { cascade: result.cascade, check: result.check, warnings: result.warnings })
  } catch (error) {
    const body = error.body ?? {}
    renderDiff(body.diff ?? [], null, {
      cascade: body.cascade,
      check: { ok: false, message: body.error || error.message },
      tail: body.tail,
    })
  }
}

async function resetOverride() {
  if (!state.detail) return
  try {
    const result = await api(`/api/overrides/${encodeURIComponent(state.entity)}/${encodeURIComponent(state.detail.id)}`, {
      method: 'DELETE',
    })
    await loadDetail(state.detail.id)
    await loadList()
    const cascaded = result.cascade?.length ?? 0
    const message = cascaded > 0 ? `已还原为原始数据，并回退 ${cascaded} 条级联线索。` : '已还原为原始数据。'
    renderDiff([], null, { check: { ok: true, message } })
  } catch (error) {
    renderDiff([], null, { check: { ok: false, message: error.message } })
  }
}

const ENTITY_LABELS = { reports: '线索', doctors: '医生', hospitals: '医院' }

const INSERT_FIELDS = {
  reports: [
    { name: 'source_url', label: '来源链接', required: true, hint: '公开可访问的原帖链接' },
    { name: 'evidence_quote', label: '原文摘录', multiline: true, required: true, hint: '≤200 字，逐字引用' },
    { name: 'hospital_id', label: '所属医院', options: 'hospitals', required: true, hint: '选机构，地图才挂得上' },
    { name: 'disorders', label: '病症', options: 'disorders', kind: 'checkboxes', required: true, hint: '可多选；不按默认值补' },
    { name: 'stage', label: '阶段', options: 'stages', required: true, hint: '必选；不按默认值补' },
    { name: 'platform', label: '平台', options: 'platforms' },
    { name: 'doctor_name_raw', label: '医生姓名', datalist: 'doctors', required: true, hint: '可挑现有医生，也可自由填写；姓名格空着的线索挂不上卡片' },
  ],
  doctors: [
    { name: 'name', label: '姓名', required: true },
    { name: 'hospital_id', label: '所属医院', options: 'hospitals', required: true },
    { name: 'department', label: '科室' },
    { name: 'title', label: '职称' },
    { name: 'note', label: '备注', multiline: true },
    { name: 'evaluation', label: '评价', multiline: true },
  ],
  hospitals: [
    { name: 'name', label: '机构名称', required: true, hint: '照源表的写法，别顺手改成正名' },
    { name: 'province', label: '省份', options: 'provinces', required: true },
    { name: 'city', label: '城市', hint: '留空就跟省份同名' },
  ],
}

async function loadInsertOptions() {
  if (!state.insertOptions) state.insertOptions = await api('/api/insert-options')
  return state.insertOptions
}

function optionNode(value, label) {
  const node = element('option', null, label)
  node.value = value
  return node
}

async function openInsertForm() {
  if (!$('insertForm').hidden || !canLeaveEditor()) return
  const request = ++detailRequest
  const options = await loadInsertOptions()
  if (request !== detailRequest) return
  $('editorEmpty').hidden = true
  $('editor').hidden = true
  $('insertForm').hidden = false
  $('insertTitle').textContent = `新增${ENTITY_LABELS[state.entity] ?? state.entity}`
  const fields = $('insertFields')
  fields.replaceChildren()
  for (const def of INSERT_FIELDS[state.entity]) {
    const wrap = element('div', 'field')
    const label = element('label', null, def.label)
    label.htmlFor = `insert-${def.name}`
    label.append(element('code', 'raw-name', def.name))
    if (def.required) label.append(element('span', 'hint', '必填'))
    if (def.hint) wrap.append(element('p', 'hint', def.hint))
    let input
    const source = def.options ? options[def.options] : null
    if (def.kind === 'checkboxes' && source) {
      // 病症是多值：按 checkbox 收，提交时组装成数组。
      input = element('div', 'checkbox-list')
      input.id = `insert-${def.name}`
      input.dataset.insertField = def.name
      input.dataset.insertKind = 'checkboxes'
      for (const opt of source) {
        const value = typeof opt === 'string' ? opt : opt.value ?? opt.id
        const item = element('label', 'checkbox-item')
        const box = element('input')
        box.type = 'checkbox'
        box.value = value
        box.dataset.insertOption = def.name
        item.append(box, element('span', null, typeof opt === 'string' ? opt : opt.label ?? value))
        input.append(item)
      }
      wrap.append(label, input)
      fields.append(wrap)
      continue
    }
    if (source) {
      input = element('select')
      input.append(optionNode('', '（必选）'))
      for (const opt of source) {
        if (typeof opt === 'string') input.append(optionNode(opt, def.labels?.[opt] ?? opt))
        else input.append(optionNode(opt.value ?? opt.id, opt.label ?? opt.value ?? opt.id))
      }
    } else {
      input = element(def.multiline ? 'textarea' : 'input')
      if (!def.multiline) input.type = 'text'
      if (def.datalist && Array.isArray(options[def.datalist])) {
        const list = element('datalist')
        list.id = `insert-list-${def.name}`
        for (const name of options[def.datalist]) list.append(optionNode(name, name))
        input.setAttribute('list', list.id)
        wrap.append(list)
      }
    }
    input.id = `insert-${def.name}`
    input.dataset.insertField = def.name
    wrap.append(label, input)
    fields.append(wrap)
  }
  if (state.entity === 'hospitals') {
    // 新机构没有坐标：地图上暂时没有图钉，这是预期，不是丢数据。
    fields.append(
      element(
        'p',
        'hint hint-block',
        '新机构没有坐标，地图上暂时没有图钉；要定位请用 node scripts/geocode-hospitals.ts --query <机构 id> 查候选、再 --pick 选定。',
      ),
    )
  }
  $('insertReason').value = ''
  $('insertDiff').hidden = true
  fields.querySelector('[data-insert-field]')?.focus()
}

async function submitInsert() {
  const patch = {}
  for (const input of $('insertFields').querySelectorAll('[data-insert-field]')) {
    if (input.dataset.insertKind === 'checkboxes') {
      const checked = Array.from(input.querySelectorAll('input[type="checkbox"]:checked')).map((box) => box.value)
      if (checked.length > 0) patch[input.dataset.insertField] = checked
      continue
    }
    const value = input.value.trim()
    if (value) patch[input.dataset.insertField] = value
  }
  const missing = []
  if (state.entity === 'reports') {
    if (!patch.source_url) missing.push('来源链接')
    if (!patch.hospital_id) missing.push('所属医院')
    if (!patch.disorders) missing.push('病症')
    if (!patch.stage) missing.push('阶段')
  }
  if (missing.length > 0) {
    renderDiff(
      [{ field: '保存失败', before: '', after: `还缺：${missing.join('、')}` }],
      null,
      {},
      'insertDiff',
    )
    return
  }
  const id = `local-${Date.now().toString(36)}`
  try {
    const result = await api('/api/overrides', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'insert',
        entity: state.entity,
        id,
        patch,
        provenance: { sourceUrl: patch.source_url, quote: patch.evidence_quote },
        reason: $('insertReason').value,
      }),
    })
    const opened = await loadDetail(id)
    renderDiff(result.diff, result.path, { check: result.check, warnings: result.warnings }, opened ? 'diffPanel' : 'insertDiff')
    await loadList()
  } catch (error) {
    const body = error.body ?? {}
    renderDiff(
      body.diff ?? [{ field: '保存失败', before: '', after: error.message }],
      null,
      { check: body.check ?? { ok: false, message: error.message }, tail: body.tail },
      'insertDiff',
    )
  }
}

function rehomeKeyword(hospitalName) {
  // 线索里的 hospital_name_raw 常是机构名的后缀（「北京回龙观医院」），
  // 直接拿全名搜会一条都命中不了，去掉「附属」前的校名再搜。
  const cut = hospitalName.indexOf('附属')
  const short = cut >= 0 ? hospitalName.slice(cut + 2) : hospitalName
  return short.replace(/[（(].*$/u, '').trim() || hospitalName
}

function goRehome(hospitalName) {
  const reportsTab = document.querySelector('.tab[data-entity="reports"]')
  if (!reportsTab) return
  const keyword = rehomeKeyword(hospitalName)
  state.query = keyword
  $('search').value = keyword
  reportsTab.click()
}

async function removeEntity() {
  const detail = state.detail
  if (!detail) return
  const withheld = (detail.readonly ?? []).some((row) => row.name === 'status' && row.value === 'withheld')
  const undo = detail.removed || withheld
  const name = detail.title || detail.id
  const confirmText = state.entity === 'reports'
    ? (undo
        ? `恢复展示「${name}」？`
        : `撤下的是本地这一条：站点不再展示它，源头不动，可以随时恢复。\n\n确定撤下「${name}」？`)
    : state.entity === 'hospitals'
      ? (undo
          ? `恢复「${name}」？`
          : `撤下的是本地这一家机构，源头不动，可以还原。\n\n确定撤下「${name}」？`)
      : (undo
          ? `撤销删除「${name}」？记录会恢复显示。`
          : `删的是本地这一条，源头不动，可以还原。\n\n确定删除「${name}」？`)
  if (!window.confirm(confirmText)) return
  try {
    let message
    if (state.entity === 'reports' && !undo && !detail.inserted) {
      // 源表那一行必须留在库里：用 withheld 让它不出现在站点，而不是写 remove 墓碑。
      await api('/api/overrides', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          entity: 'reports',
          id: detail.id,
          patch: { status: 'withheld' },
          reason: '撤下这条线索，站点不再展示',
        }),
      })
      message = '已撤下，站点不再展示；点「恢复展示」可以还原。'
    } else if (undo) {
      await api(`/api/overrides/${encodeURIComponent(state.entity)}/${encodeURIComponent(detail.id)}`, {
        method: 'DELETE',
      })
      message = withheld
        ? '已恢复展示。'
        : state.entity === 'hospitals'
          ? '已恢复该机构。'
          : '已撤销删除，记录恢复显示。'
    } else {
      await api('/api/overrides', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'remove', entity: state.entity, id: detail.id, reason: '' }),
      })
      message = state.entity === 'reports'
        ? '已删除本地新增。'
        : state.entity === 'hospitals'
          ? '已撤下该机构。'
          : '已删除本地这一条，源头未改，可从覆盖层还原。'
    }
    await loadList()
    // 撤下后条目可能不再命中当前搜索词，仍要刷新详情，
    // 否则按钮会停在「撤下」而覆盖层其实已经写了 withheld。
    await loadDetail(detail.id)
    renderDiff([], null, { check: { ok: true, message } })
  } catch (error) {
    const options = { check: { ok: false, message: error.message } }
    if (state.entity === 'hospitals') {
      options.action = { label: '去改挂：看指向它的线索与医生', run: () => goRehome(detail.title || '') }
    }
    renderDiff([], null, options)
  }
}

async function loadSteps() {
  const data = await api('/api/pipeline')
  const list = $('steps')
  list.replaceChildren()
  for (const step of data.steps) {
    const li = element('li')
    li.dataset.step = step.id
    li.append(element('span', null, step.title))
    li.append(element('span', 'meta', step.note || ''))
    li.append(element('span', 'state', '待运行'))
    list.append(li)
  }
}

function renderRun(run) {
  if (!run) return
  state.run = run
  for (const step of run.steps) {
    const li = $('steps').querySelector(`[data-step="${step.id}"]`)
    if (!li) continue
    li.classList.toggle('is-current', run.currentStep === step.id)
    const stateCell = li.querySelector('.state')
    const dur = step.durationMs ? ` · ${(step.durationMs / 1000).toFixed(1)}s` : ''
    stateCell.textContent = `${step.status}${step.exitCode === null || step.exitCode === undefined ? '' : ` · ${step.exitCode}`}${dur}`
    stateCell.classList.toggle('is-failed', step.status === 'failed')
  }
}

function appendLog(lines) {
  if (lines.length === 0) return
  state.logLines.push(...lines)
  if (state.logLines.length > 400) state.logLines = state.logLines.slice(-400)
  $('log').textContent = state.logLines.join('\n')
  $('log').scrollTop = $('log').scrollHeight
}

function watch(runId) {
  const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`)
  source.onmessage = (event) => {
    const payload = JSON.parse(event.data)
    if (payload.type === 'log') appendLog((payload.lines || []).map((line) => `[${payload.step}] ${line}`))
    if (payload.type === 'step' && payload.run) renderRun(payload.run)
    if (payload.type === 'run' && payload.run) {
      renderRun(payload.run)
      if (['succeeded', 'failed', 'cancelled'].includes(payload.run.status)) {
        source.close()
        loadStatus()
        loadRuns()
      }
    }
  }
  source.onerror = () => source.close()
}

async function startRun() {
  try {
    const body = JSON.stringify({ includeUiTests: false })
    const result = await api('/api/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    })
    state.logLines = []
    $('log').textContent = ''
    renderRun(result.run)
    watch(result.run.id)
    loadStatus()
    loadRuns()
  } catch (error) {
    appendLog([`无法启动：${error.message}`])
  }
}

async function cancelRun() {
  if (!state.run) return
  try {
    await api(`/api/runs/${encodeURIComponent(state.run.id)}/cancel`, { method: 'POST' })
  } catch (error) {
    appendLog([`取消失败：${error.message}`])
  }
}

async function loadRuns() {
  const data = await api('/api/runs')
  const list = $('runs')
  list.replaceChildren()
  for (const run of data.runs) {
    const li = element('li')
    const button = element('button', 'ghost small', run.id)
    button.type = 'button'
    button.addEventListener('click', async () => {
      const detail = await api(`/api/runs/${encodeURIComponent(run.id)}`)
      renderRun(detail.run)
      state.logLines = []
      $('log').textContent = ''
      appendLog([`${detail.run.status} · ${detail.run.startedAt}`])
    })
    li.append(button)
    li.append(element('span', 'meta', `${run.startedAt} · ${run.status}`))
    li.append(element('span', 'meta', ''))
    list.append(li)
  }
}

function initTheme() {
  const button = $('themeToggle')
  const stored = localStorage.getItem('tc.console.theme')
  const initial = stored === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.theme = initial
  button.setAttribute('aria-pressed', String(initial === 'dark'))
  button.textContent = initial === 'dark' ? '白天' : '夜间'
  button.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    localStorage.setItem('tc.console.theme', next)
    button.setAttribute('aria-pressed', String(next === 'dark'))
    button.textContent = next === 'dark' ? '白天' : '夜间'
  })
}

function initTabs() {
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', async () => {
      if (tab.dataset.entity === state.entity || !canLeaveEditor()) return
      detailRequest++
      state.entity = tab.dataset.entity
      state.selected = null
      state.detail = null
      state.insertOptions = null
      $('insertForm').hidden = true
      $('results').replaceChildren()
      $('listMeta').textContent = '正在加载…'
      for (const other of document.querySelectorAll('.tab')) {
        const active = other === tab
        other.classList.toggle('is-active', active)
        other.setAttribute('aria-selected', String(active))
      }
      renderEditor()
      $('editorEmpty').hidden = false
      await loadList(true)
    })
  }
}

function initPipeline() {
  $('pipelineToggle').addEventListener('click', () => {
    const body = $('pipelineBody')
    const open = body.hidden
    body.hidden = !open
    $('pipelineToggle').setAttribute('aria-expanded', String(open))
  })
  $('runButton').addEventListener('click', startRun)
  $('cancelButton').addEventListener('click', cancelRun)
}

const REVIEW_LABELS = {
  new: '新增', changed: '有变化', unchanged: '未变化', removed: '主表已移除',
  'considered-delete': '确认撤下', 'unmatched-delete': '删除待匹配',
}

function addTextCell(row, value) {
  const cell = element('td', 'review-item')
  cell.textContent = value || '无'
  row.append(cell)
}

function renderWorkbookReview(data) {
  state.workbook = { id: data.id, entries: data.entries, decisions: new Map(), deletions: new Map() }
  const counts = $('workbookCounts')
  counts.replaceChildren()
  for (const [kind, count] of Object.entries(data.counts)) {
    if (kind === 'privacyReview') counts.append(element('span', 'privacy-warning', '需逐条核对匿名化 ' + count + ' 条'))
    else counts.append(element('span', null, (REVIEW_LABELS[kind] ?? kind) + ' ' + count))
  }
  const body = $('workbookRows')
  body.replaceChildren()
  for (const entry of data.entries) {
    const row = document.createElement('tr')
    const status = document.createElement('td')
    status.textContent = REVIEW_LABELS[entry.kind] ?? entry.kind
    row.append(status)
    const item = entry.source
      ? [entry.source.hospital, entry.source.region, entry.source.doctor, entry.source.department].filter(Boolean).join(' · ')
      : entry.previous
        ? [entry.previous.hospital, entry.previous.region, entry.previous.doctor].filter(Boolean).join(' · ')
        : '删除表第 ' + entry.deletionRow + ' 行'
    addTextCell(row, item)
    addTextCell(row, entry.previous?.text?.join('\n\n') ?? '')

    const textCell = document.createElement('td')
    if (entry.source) {
      const area = document.createElement('textarea')
      area.value = entry.source.comments.join('\n\n')
      area.dataset.reviewText = entry.id
      textCell.append(area)
      if (entry.needsPrivacyReview) textCell.append(element('strong', 'privacy-warning', '疑似联系方式或身份线索，确认匿名化后再纳入'))
    } else if (entry.deletionValues) {
      const select = document.createElement('select')
      select.dataset.deletionId = entry.id
      const blank = element('option', null, '选择对应记录')
      blank.value = ''
      select.append(blank)
      if (entry.kind === 'unmatched-delete') {
        const none = element('option', null, (entry.candidateIds ?? []).length ? '无可靠匹配（保留新表记录）' : '无对应项（旧来源会按新表撤下）')
        none.value = 'none'
        select.append(none)
      }
      for (const candidateId of entry.candidateIds ?? []) {
        const candidate = state.workbook.entries.find((candidateEntry) => candidateEntry.id === candidateId)
        const label = candidate?.source
          ? candidate.source.hospital + ' · ' + candidate.source.doctor + ' · 第 ' + candidate.source.row + ' 行'
          : candidate?.previous
            ? candidate.previous.hospital + ' · ' + candidate.previous.doctor
            : candidateId
        const option = element('option', null, label)
        option.value = candidateId
        select.append(option)
      }
      textCell.append(select)
    } else {
      textCell.textContent = '旧线索将不进入新快照'
    }
    row.append(textCell)

    const actions = document.createElement('td')
    actions.className = 'review-actions'
    if (entry.source) {
      const include = document.createElement('input')
      include.type = 'checkbox'
      include.checked = entry.kind !== 'removed'
      include.dataset.reviewInclude = entry.id
      const label = element('label', null, entry.kind === 'removed' ? '复核后重新加入' : '纳入本次公开数据')
      label.prepend(include)
      const reviewed = document.createElement('input')
      reviewed.type = 'checkbox'
      reviewed.dataset.reviewed = entry.id
      const reviewLabel = element('label', null, '已核对评价内容与匿名化')
      reviewLabel.prepend(reviewed)
      actions.append(label, document.createElement('br'), reviewLabel)
    } else if (entry.deletionValues) {
      actions.textContent = entry.kind === 'unmatched-delete' ? '匹配后确认撤下' : '确认撤下'
    }
    row.append(actions)
    body.append(row)
  }
  $('workbookReviewPanel').hidden = false
  $('workbookApply').disabled = false
}

async function reviewWorkbookFile() {
  const file = $('workbookFile').files?.[0]
  if (!file) { $('workbookStatus').textContent = '先选择本机 xlsx 文件'; return }
  $('workbookStatus').textContent = '正在本机解析并比对…'
  $('workbookApply').disabled = true
  try {
    const result = await api('/api/import/review', {
      method: 'POST',
      headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      body: file,
    })
    renderWorkbookReview(result)
    $('workbookStatus').textContent = '工作簿只在本机内存中预览；未保存、未上传'
  } catch (error) { $('workbookStatus').textContent = error.message }
}

async function applyWorkbookReview() {
  const decisions = state.workbook.entries.filter((entry) => entry.source).map((entry) => ({
    id: entry.id,
    include: document.querySelector('[data-review-include="' + CSS.escape(entry.id) + '"]').checked,
    reviewed: document.querySelector('[data-reviewed="' + CSS.escape(entry.id) + '"]').checked,
    comments: document.querySelector('[data-review-text="' + CSS.escape(entry.id) + '"]').value.split(/\n{2,}/u).map((value) => value.trim()).filter(Boolean),
  }))
  const deletions = state.workbook.entries.filter((entry) => entry.deletionValues).map((entry) => ({
    id: entry.id,
    targetId: document.querySelector('[data-deletion-id="' + CSS.escape(entry.id) + '"]').value || '',
  }))
  $('workbookApply').disabled = true
  $('workbookStatus').textContent = '正在写入本地审核结果…'
  try {
    const result = await api('/api/import/apply', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: state.workbook.id, decisions, deletions }),
    })
    $('workbookReviewPanel').hidden = true
    state.workbook = { id: null, entries: [], decisions: new Map(), deletions: new Map() }
    $('workbookStatus').textContent = result.message
  } catch (error) {
    $('workbookApply').disabled = false
    $('workbookStatus').textContent = error.message
  }
}

function initWorkbookImport() {
  const fileInput = $('workbookFile')
  $('workbookChoose').addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', () => {
    $('workbookFileStatus').textContent = fileInput.files?.length ? '已选择本机工作簿' : '未选择'
  })
  $('workbookReview').addEventListener('click', reviewWorkbookFile)
  $('workbookApply').addEventListener('click', applyWorkbookReview)
  $('workbookCancel').addEventListener('click', () => {
    state.workbook = { id: null, entries: [], decisions: new Map(), deletions: new Map() }
    $('workbookReviewPanel').hidden = true
    $('workbookApply').disabled = true
    $('workbookStatus').textContent = '已丢弃本地预览'
  })
}

async function boot() {
  initTheme()
  initTabs()
  initPipeline()
  initWorkbookImport()
  for (const id of ['editor', 'insertForm']) {
    $(id).addEventListener('input', (event) => {
      if (event.target.id !== 'geoFilter') detailRequest++
    })
  }
  $('search').addEventListener('input', (event) => {
    state.query = event.target.value
    window.clearTimeout(boot.timer)
    boot.timer = window.setTimeout(() => loadList(), 180)
  })
  $('editor').addEventListener('submit', (event) => {
    event.preventDefault()
    void runEditorAction(save, '正在保存并校验…')
  })
  $('resetButton').addEventListener('click', () => {
    if (canLeaveEditor()) void runEditorAction(resetOverride, '正在还原…')
  })
  $('geoQuery').addEventListener('click', () => {
    void queryGeo()
  })
  $('geoPick').addEventListener('click', () => {
    void runEditorAction(pickGeo, '正在保存定位…')
  })
  $('geoFilter').addEventListener('input', (event) => {
    state.geo.filter = event.target.value
    renderGeoCandidates()
  })
  $('deleteButton').addEventListener('click', () => {
    if (canLeaveEditor()) void runEditorAction(removeEntity, '正在处理条目…')
  })
  $('newButton').addEventListener('click', () => {
    openInsertForm().catch((error) => {
      $('listMeta').textContent = `无法打开新增表单：${error.message}`
    })
  })
  $('insertCancel').addEventListener('click', () => {
    if (!canLeaveEditor()) return
    $('insertForm').hidden = true
    if (state.detail) renderEditor()
    else $('editorEmpty').hidden = false
  })
  $('insertForm').addEventListener('submit', (event) => {
    event.preventDefault()
    void runEditorAction(submitInsert, '正在新增并校验…')
  })
  await loadStatus()
  await loadSteps()
  await loadList(true)
  await loadRuns()
}

boot().catch((error) => {
  $('listMeta').textContent = `加载失败：${error.message}`
})

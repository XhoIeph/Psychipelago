import type { FormEvent } from 'react'
import type { PsyExposureAnswer, PsyPcl5Exposure } from '@/lib/psy/types'

const lifeEvents = [
  '自然灾害', '火灾或爆炸', '交通事故', '工作、家中或休闲活动中的严重事故', '接触有毒物质',
  '遭到身体攻击', '遭到武器攻击或威胁', '遭到性侵害', '其他不愿意或感到不适的性经历', '战斗或身处战区',
  '遭到拘禁或劫持', '危及生命的疾病或伤害', '目睹或接触他人严重的痛苦', '突然的暴力死亡', '突然的意外死亡',
  '自己造成他人重伤、受到伤害或死亡', '其他压力很大的事件或经历',
]
const exposureTypes = ['亲身经历', '亲眼目睹', '得知亲友经历', '工作中接触', '不确定', '不适用']
const experience = ['我亲身经历', '我亲眼目睹', '我得知亲近的家人或朋友经历了这件事', '我因工作反复接触这件事的细节', '其他']
const deathCauses = ['事故或暴力', '自然原因', '不适用']

export default function Pcl5Exposure({ mode, answers, onContinue }: {
  mode: PsyPcl5Exposure
  answers?: PsyExposureAnswer[]
  onContinue: (answers: PsyExposureAnswer[]) => void
}) {
  const extended = mode === 'lec5'
  const labels = new Map<string, string>()
  const savedAnswers = new Map(answers?.map(({ label, answer }) => [label, answer]))
  const names = {
    current: '目前最困扰你的事件',
    when: '这件事大约多久前发生？',
    experience: '你是如何经历这件事的？',
    cause: '如果有亲近的家人或朋友去世，是什么原因？',
  }
  const text = (name: string, label: string) => {
    labels.set(name, label)
    return <label className="tc-pcl5-text">{label}<input type="text" name={name} defaultValue={savedAnswers.get(label) ?? ''} /></label>
  }
  const options = (name: string, label: string, values: string[], multiple = false) => {
    labels.set(name, label)
    const selected = savedAnswers.get(label)?.split('、') ?? []
    return (
      <fieldset className="tc-pcl5-field" key={name}>
        <legend>{label}</legend>
        <div className="tc-pcl5-options">
          {values.map((value) => (
            <label key={value}>
              <input type={multiple ? 'checkbox' : 'radio'} name={name} value={value} defaultChecked={selected.includes(value)} />
              {value}
            </label>
          ))}
        </div>
      </fieldset>
    )
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const answers = [...labels].flatMap(([name, label]) => {
      const answer = form.getAll(name).map((value) => String(value).trim()).filter(Boolean).join('、')
      return answer ? [{ label, answer }] : []
    })
    onContinue(answers)
  }

  return (
    <form className="tc-psy-questions" onSubmit={submit}>
      <header className="tc-psy-quiz-head">
        <h1>创伤事件信息</h1>
        <p className="tc-psy-note">这些问题可跳过。填写内容保存在当前浏览器，不计入症状分数。</p>
      </header>
      {extended && (
        <section className="tc-psy-question tc-pcl5-fields" aria-labelledby="pcl5-lec-heading">
          <h2 id="pcl5-lec-heading">生活事件清单（LEC-5）</h2>
          <p>回顾从童年到现在的经历。每项可选多项。</p>
          {lifeEvents.map((label, index) => options('lec-' + index, label, exposureTypes, true))}
          {text('other-event', '如果选了最后一项，可以简述那件事。')}
        </section>
      )}
      <section className="tc-psy-question tc-pcl5-fields" aria-labelledby="pcl5-event-heading">
        <h2 id="pcl5-event-heading">Criterion A 事件问题</h2>
        <p>选一件现在最困扰你的事。可以是一次事件，也可以是多次相似的经历。</p>
        {text('current', names.current)}
        {text('when', names.when)}
        {!extended && options('serious', '这件事是否涉及实际或可能发生的死亡、重伤或性暴力？', ['是', '否'])}
        {options('experience', names.experience, experience, extended)}
        {text('experience-other', '如果选择「其他」，可以描述经历方式。')}
        {extended && options('danger', '当时有人面临生命危险吗？', ['我的生命受到威胁', '其他人的生命受到威胁', '没有'], true)}
        {extended && options('injury', '当时有人重伤或死亡吗？', ['我受了重伤', '其他人重伤或死亡', '没有'], true)}
        {extended && options('sexual-violence', '这件事涉及性暴力吗？', ['是', '否'])}
        {options('cause', names.cause, deathCauses)}
        {extended && options('occurrences', '你有过几次压力相当或接近的经历？', ['一次', '不止一次'])}
        {extended && text('occurrences-count', '如果不止一次，可以估计总次数。')}
      </section>
      <div className="tc-psy-quiz-actions">
        <button className="tc-button tc-button--active" type="submit">继续答症状题</button>
      </div>
    </form>
  )
}

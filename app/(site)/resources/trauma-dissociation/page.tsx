import type { Metadata } from 'next'
import { TransitionLink } from '@/components/PageTransition'
import { ArrowLeft, Sprout, Waves } from 'lucide-react'
import { ArticleTableOfContents } from '@/components/resources/ArticleTableOfContents'
import styles from './article.module.css'

const title = '创伤与解离：PTSD、CPTSD 与解离障碍'
const introduction = '按 PTSD、CPTSD、DID／解离障碍三大类梳理，横跨诊断、评估与治疗。'
const chapters = [
  ['overview', '总览 · 三大类脉络'],
  ['ptsd', '第一类 · PTSD｜创伤后应激障碍'],
  ['cptsd', '第二类 · CPTSD｜复杂性创伤后应激障碍'],
  ['dissociation', '第三类 · 解离与解离性身份障碍（DID）'],
  ['continuum', '跨类收束 · APA–ISSTD 2024 与连续谱'],
  ['glossary', '术语对照表'],
  ['references', '文献来源'],
] as const

export const metadata: Metadata = {
  title: title + '｜群岛 Psychipelago',
  description: introduction,
  alternates: { canonical: '/resources/trauma-dissociation/' },
  robots: { index: false, follow: true },
}

export default function TraumaDissociationResource() {
  return (
    <div className="tc-resource-article-layout">
      <ArticleTableOfContents chapters={chapters} />
      <article className="tc-prose tc-resource-article" aria-labelledby="article-title">
        <TransitionLink href="/resources/" className="tc-resource-back"><ArrowLeft size={16} aria-hidden="true" />返回资源目录</TransitionLink>
        <header className="tc-resource-hero">
          <p className={styles.credit}><Sprout size={16} aria-hidden="true" />志愿整理</p>
          <h1 id="article-title">{title}</h1>
          <p className="tc-resource-intro">{introduction}</p>
          <Waves className={styles.wave} size={42} strokeWidth={1.35} aria-hidden="true" />
        </header>
        <ArticleTableOfContents chapters={chapters} mobile />
        <p><TransitionLink href="/resources/trauma-dissociation-basics/">另读：创伤与解离的常见概念</TransitionLink></p>

      <section className={styles.chapter} data-chapter="overview" aria-labelledby="overview">
        <h2 id="overview">总览 · 三大类脉络</h2>

        <p>本文将六份指南文献（ISTSS／ISSTD／APA，2003–2024）按三大类梳理——创伤后应激障碍、复杂性创伤后应激障碍、解离障碍——呈现从应激相关到解离相关的表现：从一过性的恐惧反应，到身份的深刻紊乱。</p>

        <ul className={styles.overview}>
          <li><strong>PTSD｜创伤后应激障碍</strong>：再体验、回避、持续的威胁感。ICD-11 将其分为三组核心症状，DSM-5 采用更宽的界定，并列出解离亚型。</li>
          <li><strong>CPTSD｜复杂性创伤后应激障碍</strong>：在 PTSD 的核心症状之外，还包括自我组织紊乱，涉及情绪调节、负性自我概念与关系困难。</li>
          <li><strong>DID／解离障碍</strong>：关注意识、记忆与身份整合的紊乱，也包括解离症状的正性与负性区分、结构性解离等理论视角。</li>
        </ul>

        <p>三大类不能仅理解为一条由轻到重的直线。反复、人际性、早发的创伤可能与发展中的自我受到更深的影响有关，但创伤的类型、次数或年龄本身不能确定一个人会符合哪种诊断。PTSD、CPTSD 与解离障碍各有诊断边界，症状也可以交叠；下文所说的“连续谱”是原看板采用的组织视角，不是所有患者都会沿它发展。</p>

        <p>文献映射：① ISTSS CPTSD 立场文件（成人，2019）；② ISTSS CPTSD 立场文件（儿童青少年，2019）；③ ISTSS PTSD 预防与治疗指南（2019）；④ ISSTD 成人 DID 治疗指南·第三修订（2011）；⑤ ISSTD 儿童青少年解离指南（2003）；⑥ APA–ISSTD 成人复杂创伤史专业实践指南（2024）。原看板列出的第⑦份文件与第③份相同，合并为一项。</p>
      </section>

      <section className={styles.chapter} data-chapter="ptsd" aria-labelledby="ptsd">
        <h2 id="ptsd">第一类 · PTSD｜创伤后应激障碍</h2>

        <p>定义与诊断、循证治疗、早期干预与预防。</p>

        <h3>1.1 定义与诊断</h3>

        <p>在 ICD-11 中，PTSD 归入“与应激特别相关的障碍”，包含三个核心症状群：创伤性事件在当下的再体验、对创伤提示物的回避，以及持续的现实威胁感。这一构念将 PTSD 概念化为一种条件性恐惧反应。</p>

        <p>DSM-5 则采取另一路径：未设立 CPTSD 诊断，而是扩宽 PTSD 的定义，新增一个症状群（认知与心境的负性改变），并增设“解离亚型”。</p>

        <h3>1.2 流行病学与病程</h3>

        <p>全球至少有三分之二的人一生中会经历至少一次创伤性事件（Benjet et al., 2016）。但仅有少数暴露者会发展为 PTSD——大多数人可自然恢复。原看板由此引出早期观察与循证干预的讨论。</p>

        <h3>1.3 循证治疗（ISTSS 2019）</h3>

        <p>原看板在这一节按成人、儿童青少年，以及心理治疗、药物和其他干预整理治疗推荐。本文不转录或摘译推荐表，保留<a href="https://istss.org/clinical-resources/trauma-treatment/istss-prevention-and-treatment-guidelines/">原指南官方入口与更正说明</a>供查阅。</p>

        <h3>1.4 早期干预与预防（创伤后三个月内）</h3>

        <p>这一节讨论创伤后三个月内的早期干预与预防，成人与儿童青少年的证据需要分别看待。原看板把“个体心理疏导增加儿童症状”归于 ISTSS 2019；这与官方更正的实际内容不符，本文不沿用该结论。具体建议见<a href="https://istss.org/clinical-resources/trauma-treatment/istss-prevention-and-treatment-guidelines/">原指南官方入口</a>。</p>

        <div className={styles.takeaway}>
        <h3>PTSD · 类别内小结</h3>

        <p>PTSD 的核心是对创伤性事件的反应，包括再体验、回避与持续的威胁感。三类资料中，PTSD 的多种心理治疗已有较系统的研究；具体治疗仍需考虑年龄、症状和个人处境。早期干预同样需要区分方法与证据，不能从一种干预的结论推论出所有倾听、陪伴和支持都有害。</p>
        </div>
      </section>

      <section className={styles.chapter} data-chapter="cptsd" aria-labelledby="cptsd">
        <h2 id="cptsd">第二类 · CPTSD｜复杂性创伤后应激障碍</h2>

        <p>ICD-11 定义、DSO 三症状群、治疗立场与儿童发育视角。</p>

        <h3>2.1 定义与诊断（ICD-11）</h3>

        <p>2018 年 6 月，WHO 的 ICD-11 正式引入复杂性创伤后应激障碍（CPTSD）。CPTSD 包含 PTSD 的三个核心症状群，另加三个反映创伤对“自我组织”系统影响的症状群——(1) 情感（情绪）调节、(2) 自我概念、(3) 关系领域的困难——常见于持续、多重或反复的创伤暴露情境。PTSD 与 CPTSD 二者只能诊断其一，不可同时诊断。</p>

        <h3>2.2 PTSD 与 CPTSD 之辨——依据症状，而非创伤史</h3>

        <p>ICD-11 对 PTSD 与 CPTSD 的诊断依据症状与功能损害，而非创伤史。慢性或反复的创伤是 CPTSD 的风险因素而非必要条件：具有易感性的个体可能因单一极端事件发展为 CPTSD；相反，具有良好复原力的个体即便经历慢性创伤（如童年反复性虐待），也可能仅发展为 PTSD，甚至两者皆不发生。</p>

        <h3>2.3 “自我组织紊乱”（DSO）三症状群详述</h3>

        <ul>
          <li><strong>情绪失调</strong>：情绪调节方面严重且弥漫的问题——持续易激惹、愤怒，或难以平复。</li>
          <li><strong>负性自我概念</strong>：持续认为自己渺小、失败或无价值，并伴有与应激源相关的深切羞耻、内疚或挫败感。</li>
          <li><strong>人际关系紊乱</strong>：在维系关系、与他人亲近方面持续困难。</li>
        </ul>

        <h3>2.4 成人 CPTSD 的治疗立场</h3>

        <p>原看板从成人 CPTSD 的复杂表现出发，讨论治疗目标与创伤记忆加工的安排。原文将“稳定化必须先于创伤记忆加工”写成统一前提，本文不沿用这一绝对表述，也不复述相关文件的具体建议。对应文件为<a href="https://istss.org/wp-content/uploads/2024/08/ISTSS-Guidelines-Position-Paper-on-Compex-PTSD-in-Adults.pdf">《ISTSS 成人 CPTSD 立场文件》</a>。</p>

        <h3>2.5 儿童 CPTSD——审慎的发育性评估</h3>

        <p>三个“自我组织紊乱”症状群在儿童发展与儿童精神病理学中均有认识，但未必如 ICD-11 所要求的那样与创伤或 PTSD 相关。发脾气或情绪调节差在某些年龄可能属发育正常。因此，评估需要分辨这些表现是否在创伤后出现，是否与其他明确的创伤相关症状（如噩梦、回避、过度警觉）一同出现。</p>

        <p>儿童情绪失调成因多元，涉及生物学、依恋与环境；极端失调或对应 DSM-5 的破坏性情绪失调障碍（DMDD）。负性自我概念可能是抑郁或破坏性行为障碍的症状或后果。关系困难在早期严重忽视后或对应去抑制性社会参与障碍（DSED）。评估需要鉴别这些情况，而不能只按经历推断诊断。</p>

        <div className={styles.takeaway}>
        <h3>CPTSD · 类别内小结</h3>

        <p>CPTSD 保留了 PTSD 的核心症状，又增加自我组织紊乱（情绪、自我概念、关系）。其诊断取决于症状谱与功能损害，而非创伤清单。儿童评估则要先分清这些表现与创伤、其他障碍和发育常态的关系。</p>
        </div>
      </section>

      <section className={styles.chapter} data-chapter="dissociation" aria-labelledby="dissociation">
        <h2 id="dissociation">第三类 · 解离与解离性身份障碍（DID）</h2>

        <p>解离定义、诊断与理论、评估、分阶段治疗与儿童解离。原看板这部分引用较早版本的指南与分类，下文保留其主题和基本知识，指南的完整文字、条目及操作清单不作翻译或改编。</p>

        <h3>3.1 什么是解离？</h3>

        <p>DSM-IV-TR 将解离障碍的核心特征描述为意识、记忆、身份或知觉这些通常整合的功能发生紊乱。Dell 与 O'Neil（2009）进一步阐述：病理性解离是个体心理功能正常整合的部分或完全紊乱，可能表现为令人惊愕的、自主性的侵入，如听到声音、人格解体、现实解体，以及“被强加的”思维、冲动、情绪与行动。</p>

        <p>承袭 Pierre Janet 的区分，解离症状分为负性症状（某一心理过程的减弱或丧失，如遗忘、麻木）与正性症状（某一过程的产生或夸大，如闪回、侵入）。</p>

        <h3>3.2 DID——诊断与流行病学</h3>

        <p>原看板转述的是 DSM-IV-TR 的 DID 条目（300.14），涉及身份或人格状态、行为掌控、无法用普通健忘解释的记忆空白，以及物质和躯体疾病等因素。本文不逐条翻译该诊断标准；现行评估还需考虑身份、自我感与主导行动感的变化，以及文化背景和儿童幻想游戏等因素。</p>

        <p>原看板引用 ISSTD 2011 指南汇总的研究，列出一般人群样本中的 1%–3%，以及部分精神科住院和专项治疗项目样本中的 1%–5%。这些数字来自不同地区、年代、样本与方法，不应被理解为当前各地人群的统一患病率。</p>

        <p>原看板引用 Kluft（2009）的观察：仅 6% 的患者会持续显露其 DID。它还讨论了解离、PTSD 与其他身心困扰并存时的识别困难，以及临床主动询问解离症状的重要性。</p>

        <h3>3.3 发展理论模型</h3>

        <ul>
          <li><strong>发展性／创伤模型</strong>：交替身份源于受创儿童未能在各行为状态间发展出统一的自我感，尤其在早发创伤与依恋紊乱的背景下。原看板讨论过 5 岁前创伤的情况，也提出早期解离可能是一种发展性的适应，但这不是个人经历的诊断界线。</li>
          <li><strong>背叛创伤（Freyd）</strong>：紊乱的照护者—儿童依恋进一步破坏儿童整合经验的能力；对背叛的“视而不见”有助于维系与照护者之间必要的关系。</li>
          <li><strong>结构性解离（Van der Hart 等）</strong>：人格分化为负责日常功能的“看似正常部分”（ANP）与负责防御／生存的“情绪部分”（EP）；慢性创伤可能产生更复杂的分化。</li>
          <li><strong>社会认知模型</strong>：这一取向讨论暗示、治疗互动、媒体及社会文化期待对 DID 表现的影响。原看板将其标为“被批驳”，过窄地呈现了持续的学术争论；这里将其作为一种解释视角，而不是已被彻底否定的结论。</li>
        </ul>

        <h3>3.4 交替身份</h3>

        <p>DID 患者是单一的人，却在主观上体验到具有相对心理自主性的多个交替身份。原看板还提及小样本研究中的生理差异，包括视敏度、药物反应、脑电图／诱发电位，以及 fMRI、SPECT／PET 所测的脑活动或局部血流。这些发现描述特定研究中的现象，不能作为个人自行识别 DID 的生理检查标准。</p>

        <h3>3.5 评估</h3>

        <p>原看板区分临床访谈、筛查工具与结构化访谈，涉及解离体验量表（DES）、DSM-IV 解离障碍定式临床访谈（SCID-D），以及儿童和青少年评估。本文不转译这些工具的使用说明、诊断程序或原指南的具体操作建议。</p>

        <p>原看板列出的儿童青少年工具如下，名称仅用于查阅文献：</p>

        <table className="tc-table">
          <thead>
            <tr><th scope="col">工具</th><th scope="col">用途</th></tr>
          </thead>
          <tbody>
            <tr><td>青少年解离体验量表（A-DES）</td><td>青少年自评筛查</td></tr>
            <tr><td>儿童解离清单（CDC）</td><td>由照护者进行的筛查</td></tr>
            <tr><td>儿童知觉改变量表（CPAS）</td><td>自评筛查</td></tr>
            <tr><td>SCID-D（适用于注意力良好的青少年）</td><td>结构化访谈</td></tr>
            <tr><td>儿童创伤症状清单（TSCC）</td><td>创伤后症状筛查</td></tr>
          </tbody>
        </table>

        <p>这一节还讨论躯体疾病鉴别、创伤史与记忆的关系、避免暗示性提问，以及儿童通过游戏、艺术或躯体感受表达经验等议题。具体评估程序和注意事项见<a href="https://www.isst-d.org/publications-resources/resources-for-professionals/child-adolescent-treatment-guidelines/">原指南官方入口</a>。</p>

        <h3>3.6 治疗——分阶段模型</h3>

        <p>原看板用三个阶段介绍 DID 治疗：</p>

        <ol>
          <li><strong>安全、稳定与症状减轻</strong>：建立治疗关系，关注安全、情绪与症状管理。</li>
          <li><strong>面对、修通与整合创伤记忆</strong>：讨论创伤记忆的处理与整合。</li>
          <li><strong>身份整合与康复</strong>：关注身份协作、日常生活与康复。</li>
        </ol>

        <p>这三个标题概括了原看板的治疗脉络，并非固定的个人疗程。原文还讨论个体心理治疗、其他治疗方式与阶段间的往返，本文不转译其具体操作、技术或疗程建议。相关内容见<a href="https://www.isst-d.org/publications-resources/resources-for-professionals/adult-treatment-guidelines/">ISSTD 成人 DID 治疗指南官方入口</a>。</p>

        <h3>3.7 儿童解离——基于症状的取向</h3>

        <p>原看板以发展视角介绍儿童解离，指出解离可能伴随多种儿童临床表现，并说明 2003 年指南采用基于症状的评估与治疗取向。其中“未特定的解离性障碍”（DDNOS）是旧分类中的名称，不应直接套用于现行分类。</p>

        <p>原看板归纳的儿童五类症状表现为：</p>

        <ol>
          <li>意识不连贯：出神状态、“断片”、注意波动。</li>
          <li>自传性遗忘：对知识或记忆的提取出现波动。</li>
          <li>情绪与行为波动：暴怒发作、退行等自我调节困难。</li>
          <li>相信有替代自我或想象伙伴在掌控自己的行为。</li>
          <li>人格解体与现实解体。</li>
        </ol>

        <p>这一节还讨论儿童治疗的安全优先、完整的孩子、家庭参与及避免过度特殊化等原则。本文不转译其具体临床建议，完整原文见<a href="https://www.isst-d.org/publications-resources/resources-for-professionals/child-adolescent-treatment-guidelines/">儿童青少年解离指南官方入口</a>。</p>

        <div className={styles.takeaway}>
        <h3>DID／解离 · 类别内小结</h3>

        <p>解离涉及意识、记忆、身份与知觉整合的紊乱，表现可以是一过性的，也可以达到 DID 的诊断要求。不同理论对发展过程有不同解释，不能据单一模型断定某个人的经历。原看板将主动询问、综合评估、治疗节奏与儿童发展背景放在同一个框架中讨论。</p>
        </div>
      </section>

      <section className={styles.chapter} data-chapter="continuum" aria-labelledby="continuum">
        <h2 id="continuum">跨类收束 · APA–ISSTD 2024 与连续谱</h2>

        <p>APA–ISSTD 2024 面向有复杂创伤史的成人，采用跨诊断视角。原看板还从教育与培训、公平／多元／包容，以及专业工作者的自我照护三个方面补充讨论。</p>

        <h3>HISTORY：指南结构</h3>

        <p>原看板用 HISTORY 的七个字母组织该指南的建议。本文保留这一缩写、指南的主题和<a href="https://www.apa.org/practice/guidelines/adults-complex-trauma-histories.pdf">官方原文入口</a>，不复制指南原文，也不翻译或改写七项建议。</p>

        <h3>连续谱总结</h3>

        <p>创伤性事件——尤其是反复、人际性、早发的创伤——可能产生不同的结果。ICD-11 将 PTSD 与 CPTSD（伴自我组织紊乱）归入应激相关障碍；解离障碍则关注意识、记忆与身份整合的紊乱。它们可以放在同一个知识框架中讨论，但不能由此推断每个 PTSD 或 CPTSD 患者都会发展为 DID，或每个 DID 患者都有完全相同的创伤史。</p>

        <p>原看板以发展性与全生命周期视角贯穿三类资料，并讨论解离、治疗节奏、人本、关系与创伤知情等主题。</p>

        <h3>领域演进时间线</h3>

        <ul>
          <li><strong>2003／2004</strong> — ISSD 儿童青少年解离指南定稿／刊发：基于症状、发展取向。</li>
          <li><strong>2011</strong> — ISSTD 成人 DID 指南·第三修订：分阶段治疗。</li>
          <li><strong>2018–2019</strong> — ICD-11 引入 CPTSD；ISTSS PTSD 指南与 CPTSD 立场文件（成人、儿童青少年）。</li>
          <li><strong>2024</strong> — APA–ISSTD 成人复杂创伤史专业实践指南：以“HISTORY”组织七项实践建议。</li>
        </ul>
      </section>

      <section className={styles.chapter} data-chapter="glossary" aria-labelledby="glossary">
        <h2 id="glossary">术语对照表</h2>

        <table className="tc-table">
          <thead>
            <tr><th scope="col">English</th><th scope="col">简体中文</th><th scope="col">备注</th></tr>
          </thead>
          <tbody>
            <tr><td>Posttraumatic Stress Disorder (PTSD)</td><td>创伤后应激障碍</td><td>ICD-11 与 DSM-5 的构念不同</td></tr>
            <tr><td>Complex PTSD (CPTSD)</td><td>复杂性创伤后应激障碍</td><td>ICD-11 中的诊断；包含 PTSD 核心症状与 DSO</td></tr>
            <tr><td>Disturbances in Self-Organization (DSO)</td><td>自我组织紊乱</td><td>CPTSD 的三组附加症状</td></tr>
            <tr><td>Dissociation</td><td>解离</td><td>意识／记忆／身份／知觉整合的紊乱</td></tr>
            <tr><td>Dissociative Identity Disorder (DID)</td><td>解离性身份障碍</td><td>旧称“多重人格障碍”</td></tr>
            <tr><td>Dissociative Disorder NOS (DDNOS)</td><td>未特定的解离性障碍</td><td>旧分类名称；见儿童解离一节</td></tr>
            <tr><td>Depersonalization / Derealization</td><td>人格解体／现实解体</td><td>解离相关的体验</td></tr>
            <tr><td>Dissociative amnesia / fugue</td><td>解离性遗忘／解离性漫游</td><td></td></tr>
            <tr><td>Alternate identity / alter</td><td>交替身份／替代身份（部分）</td><td>DID 中的身份状态</td></tr>
            <tr><td>Structural dissociation</td><td>结构性解离</td><td>ANP／EP 模型</td></tr>
            <tr><td>Apparently Normal Part (ANP)</td><td>人格的看似正常部分</td><td>负责日常功能</td></tr>
            <tr><td>Emotional Part (EP)</td><td>人格的情绪部分</td><td>负责防御／生存</td></tr>
            <tr><td>Betrayal trauma</td><td>背叛创伤</td><td>Freyd 理论</td></tr>
            <tr><td>Attachment (secure / disorganized)</td><td>依恋（安全型／紊乱型）</td><td></td></tr>
            <tr><td>Adverse Childhood Experiences (ACEs)</td><td>童年期不良经历</td><td></td></tr>
            <tr><td>Trauma-Informed Care (TIC)</td><td>创伤知情照护</td><td>“你经历了什么？”</td></tr>
            <tr><td>Phase-oriented treatment</td><td>分阶段治疗</td><td>安全、加工、整合与康复</td></tr>
            <tr><td>Abreaction</td><td>情绪疏泄</td><td>与创伤相关的强烈情绪释放</td></tr>
            <tr><td>Grounding techniques</td><td>接地技术（扎根技术）</td><td>稳定化技术</td></tr>
            <tr><td>Psychoeducation</td><td>心理教育</td><td></td></tr>
            <tr><td>Cognitive Processing Therapy (CPT)</td><td>认知加工疗法</td><td>PTSD 心理治疗之一</td></tr>
            <tr><td>Prolonged Exposure (PE)</td><td>延长暴露疗法</td><td>PTSD 心理治疗之一</td></tr>
            <tr><td>Eye Movement Desensitization and Reprocessing (EMDR)</td><td>眼动脱敏与再加工</td><td>PTSD 心理治疗之一</td></tr>
            <tr><td>Trauma-Focused CBT (TF-CBT / CBT-T)</td><td>聚焦创伤的认知行为治疗</td><td>需结合年龄与指南适用条件理解</td></tr>
            <tr><td>Narrative Exposure Therapy (NET)</td><td>叙事暴露疗法</td><td></td></tr>
            <tr><td>Present-Centred Therapy</td><td>当下中心疗法</td><td></td></tr>
            <tr><td>Dialectical Behavior Therapy (DBT)</td><td>辩证行为治疗</td><td></td></tr>
            <tr><td>Somatic Experiencing</td><td>躯体体验疗法</td><td></td></tr>
            <tr><td>Transcranial Magnetic Stimulation (TMS)</td><td>经颅磁刺激</td><td></td></tr>
            <tr><td>Vicarious trauma / Secondary traumatic stress</td><td>替代性创伤／继发性创伤应激</td><td>与专业工作者自我照护有关</td></tr>
            <tr><td>Posttraumatic growth</td><td>创伤后成长</td><td></td></tr>
            <tr><td>Transdiagnostic</td><td>跨诊断</td><td>APA–ISSTD 2024 的视角之一</td></tr>
            <tr><td>Moral injury</td><td>道德创伤</td><td></td></tr>
            <tr><td>Randomized Controlled Trial (RCT)</td><td>随机对照试验</td><td></td></tr>
            <tr><td>Systematic review / Meta-analysis</td><td>系统综述／荟萃分析</td><td></td></tr>
          </tbody>
        </table>
      </section>

      <section className={styles.chapter} data-chapter="references" aria-labelledby="references">
        <h2 id="references">文献来源</h2>

        <p>本文依据<a href="https://www.workbuddy.link/p/yNrep6slHAY9aicoVQ4BHd">《创伤与解离 · 交互式知识看板》</a>改编，已取得看板作者关于中文改编与网络发布的授权。</p>

        <p>以下列出原看板对应的六份独立文献。它们用于书目说明和原文查阅；正文没有复制或翻译 APA 指南，也没有转录 ISTSS 治疗指南的推荐表。</p>

        <ol>
          <li>International Society for Traumatic Stress Studies (ISTSS). <em>ISTSS Guidelines Position Paper on Complex PTSD in Adults</em>. 2019. <a href="https://istss.org/wp-content/uploads/2024/08/ISTSS-Guidelines-Position-Paper-on-Compex-PTSD-in-Adults.pdf">官方文件</a></li>
          <li>ISTSS. <em>ISTSS Guidelines Position Paper on Complex PTSD in Children and Adolescents</em>. 2019. <a href="https://istss.org/wp-content/uploads/2024/08/ISTSS-Guidelines-Position-Paper-on-Complex-PTSD-in-Children-and-Adolescents.pdf">官方文件</a></li>
          <li>ISTSS Guidelines Committee. <em>Posttraumatic Stress Disorder Prevention and Treatment Guidelines: Methodology and Recommendations</em>. March 19, 2019. <a href="https://istss.org/clinical-resources/trauma-treatment/istss-prevention-and-treatment-guidelines/">官方入口及更正说明</a></li>
          <li>International Society for the Study of Trauma and Dissociation (ISSTD). <em>Guidelines for Treating Dissociative Identity Disorder in Adults, Third Revision</em>. <em>Journal of Trauma &amp; Dissociation</em>, 12(2), 115–187. 2011. <a href="https://www.isst-d.org/wp-content/uploads/2025/12/GUIDELINES_REVISED2011.pdf">官方文件</a></li>
          <li>International Society for the Study of Dissociation (ISSD). <em>Guidelines for the Evaluation and Treatment of Dissociative Symptoms in Children and Adolescents</em>. <em>Journal of Trauma &amp; Dissociation</em>, 5(3). 2004（2003 年定稿）. <a href="https://www.isst-d.org/wp-content/uploads/2025/12/childguidelines-ISSTD-2003.pdf">官方文件</a></li>
          <li>American Psychological Association (APA) &amp; ISSTD. <em>APA Guidelines for Working with Adults with Complex Trauma Histories</em>. 2024. <a href="https://www.apa.org/practice/guidelines/adults-complex-trauma-histories.pdf">官方文件</a></li>
        </ol>
      </section>
      </article>
    </div>
  )
}

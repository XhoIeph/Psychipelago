const items = [
  '我希望自己能更经常感到自信，能自在地做自己。',
  '我很难描述平常的自己是什么样子。',
  '有时我觉得，自己也许永远都弄不清真正的自己是谁。',
  '有时我觉得自己一团糟，没有人能理解我。',
  '和别人不一样，我对自己将来要做什么没什么头绪。',
  '哪怕一直在想办法改善，我还是会一再陷入同样的困境。',
  '面对别人的「建设性批评」，我表面上装作没事，心里却很担心。',
  '到了新的环境，我真的需要有人帮我熟悉情况，才能自在起来。',
  '开始一项新活动时，有人在场帮我很重要。',
  '顺着别人的想法做，比按自己的想法冒着失败的风险更稳妥。',
  '即使知道该怎么做，我也喜欢先听别人说我的选择没问题，再行动。',
  '我觉得跟着别人做比做自己想做的事好，免得我显得与众不同。',
  '如果一个朋友或同事对我生气，我就开始想换个朋友，因为我没必要让自己那么心烦。',
  '别人给不了我想要的，所以只要碰到机会，我就得尽量从他们那里拿到能拿到的东西。',
  '即使是我认识的人，只要看出他们难过或生气，我就想尽快离开。',
  '琢磨我自己或别人的个人反应，是在浪费时间。',
  '别人说，我不太会听他们讲。',
  '别人会说，我往往高估自己有多少个真正亲近的朋友。',
  '别人可能会说，比起花时间和人相处，我更有动力把事情做成。',
  '少了别人的要求，我觉得自己一个人能做得更好。',
  '别人说我不容易被了解。',
  '别人问到我的私事时，我常常不自在。',
  '和大多数人不同，我既不想依靠别人，也不想被别人依靠。',
  '我需要很长时间才会把自己的过去告诉别人。',
];

const contexts = ['人际关系', '工作或学习'];
const domains = ['身份认同', '自我导向', '共情', '亲密关系'];
const questions = contexts.flatMap((context, section) => items.map((text, index) => ({
  id: section * items.length + index + 1,
  text,
  groupPrompt: '请根据你在「' + context + '」中的情况作答。',
})));
const contextDimensions = contexts.flatMap((context, section) => domains.map((domain, index) => ({
  name: context + '／' + domain,
  items: Array.from({ length: 6 }, (_, item) => section * items.length + index * 6 + item + 1),
})));

export default {
  meta: {
    id: 'dlopfqsf', name: 'DLOPFQ-SF', fullName: 'DSM-5 人格功能水平问卷（简版）',
    englishName: 'DSM-5 Levels of Personality Functioning Questionnaire — Short Form', category: '人格与情绪调节',
    formVersion: 'dlopfqsf-zh-site-24x2',
    attribution: { url: 'https://etd.ohiolink.edu/acprod/odb_etd/ws/send_file/send?accession=toledo1734100982776123&disposition=inline' },
  },
  questions,
  defaultOptions: ['非常不同意', '不同意', '有些不同意', '有些同意', '同意', '非常同意']
    .map((label, index) => ({ label, value: index + 1 })),
  scoring: {
    method: 'sum', primaryMetricLabel: 'DLOPFQ-SF 总分', primaryMetricUnit: '分', minScore: 48, maxScore: 288,
    dimensions: contextDimensions,
  },
};

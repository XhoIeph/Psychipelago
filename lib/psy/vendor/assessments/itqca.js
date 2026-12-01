const meta = {
  id: 'itqca', name: 'ITQ-CA', fullName: '国际创伤问卷（儿童和青少年版）',
  englishName: 'International Trauma Questionnaire — Child and Adolescent Version',
  category: '创伤与解离', timeframe: '过去一个月', formVersion: 'itqca-zh-tmg-22',
  attribution: { url: 'https://static.wixstatic.com/ugd/be25b4_473dc674b22e49d6a29e2f6e04b64cf2.pdf' },
};
const defaultOptions = ['从来没有', '少许', '有时候', '很多', '几乎总是']
  .map((label, value) => ({ label, value }));
const yesNo = [{ label: '有', value: 1 }, { label: '没有', value: 0 }];
const firstSymptoms = [
  '恶梦让我记起所发生的事情。',
  '事情的影像在脑海中出现，感觉它好像正在发生。',
  '试着不去想起所发生的事情，或不为它产生情感。',
  '远离任何让我记起事情的东西（人物、地点、对象、情况、对话）。',
  '过份小心（检查谁在我附近）。', '容易受惊。',
];
const secondSymptoms = [
  '当感到不快时（生气、害怕或伤心），我难以平静下来。',
  '无法产生任何情绪或内心感到空虚。', '感觉好像一个失败的人。', '认为自己不是一个好人。',
  '感觉与其他人不亲近。', '难以与其他人保持亲近的关系。',
];
const areas = ['与朋友相处', '与家人相处', '你的学校课业', '其他对你很重要的东西（爱好、与其他人的关系）', '你的整体快乐'];
const ptsdIds = [1, 2, 3, 4, 5, 6];
const dsoIds = [12, 13, 14, 15, 16, 17];
const ptsdImpact = [7, 8, 9, 10, 11];
const dsoImpact = [18, 19, 20, 21, 22];
const symptoms = (texts, ids, start) => texts.map((text, index) => ({
  id: ids[index], text, displayNumber: String(start + index),
}));
const impact = (offset, group) => areas.map((text, index) => ({
  id: offset + index, text: group + '是否干扰：' + text, displayNumber: '影响 ' + (index + 1), options: yesNo,
}));
const questions = [
  ...symptoms(firstSymptoms, ptsdIds, 1), ...impact(7, '前六题'),
  ...symptoms(secondSymptoms, dsoIds, 7), ...impact(18, '后六题'),
];
const clusters = ['再体验', '回避', '当前威胁感', '情绪失调', '负面自我概念', '人际关系困扰'];

function computeResult(responses) {
  const sum = (ids) => ids.reduce((total, id) => total + responses[id], 0);
  const ptsd = sum(ptsdIds);
  const dso = sum(dsoIds);
  const meetsClusters = (ids) => [0, 2, 4].every((start) =>
    ids.slice(start, start + 2).some((id) => responses[id] >= 2),
  );
  const meetsPtsd = meetsClusters(ptsdIds) && sum(ptsdImpact) > 0;
  const meetsDso = meetsClusters(dsoIds) && sum(dsoImpact) > 0;
  const classification = meetsPtsd ? (meetsDso ? 'cptsd' : 'ptsd') : 'below-threshold';
  const level = {
    cptsd: '达到 CPTSD 筛查标准', ptsd: '达到 PTSD 筛查标准',
    'below-threshold': '未达到 PTSD 或 CPTSD 筛查标准',
  }[classification];
  const metric = (label, value, max, unit = '分') => ({ label, value, max, unit });
  const now = new Date();
  return {
    scaleId: meta.id, scaleName: meta.name, scaleFullName: meta.fullName,
    scaleEnglishName: meta.englishName, scaleCategory: meta.category, scaleTimeframe: meta.timeframe,
    scoringVersion: meta.formVersion, primaryScore: ptsd + dso,
    primaryMetric: metric('症状总分', ptsd + dso, 48), classification, level, levelType: 'info',
    secondaryMetrics: [
      metric('PTSD 症状', ptsd, 24), metric('自我组织困难（DSO）症状', dso, 24),
      metric('PTSD 症状影响的生活领域', sum(ptsdImpact), 5, '项'),
      metric('DSO 症状影响的生活领域', sum(dsoImpact), 5, '项'),
    ],
    summary: '筛查时分别检查每个症状簇是否至少有一项达到 2 分，以及对应的症状是否影响了至少一个生活领域。',
    dimensionScores: clusters.map((name, index) => ({
      name, score: sum([...ptsdIds, ...dsoIds].slice(index * 2, index * 2 + 2)), max: 8,
    })),
    answers: questions.map(({ id, text, options }) => ({
      id, text, value: responses[id], scored: responses[id],
      label: (options ?? defaultOptions).find(({ value }) => value === responses[id])?.label,
    })),
    timestamp: now.toISOString(), completedTimeFormatted: now.toLocaleString('zh-CN', { hour12: false }),
  };
}

export default { meta, questions, defaultOptions, scoring: { computeResult } };

import items from '../lpfs-sr-items.js';

const meta = {
  id: 'lpfssr', name: 'LPFS-SR', fullName: '人格功能水平量表（完整自评版）',
  englishName: 'Level of Personality Functioning Scale — Self Report', category: '人格与情绪调节',
  formVersion: 'lpfssr-zh-site-80',
  attribution: { url: 'https://supp.apa.org/psycarticles/supplemental/pas0000450/LevelQuesForm.pdf' },
};
// Negative weights are part of Morey's original key; these responses are not reverse coded.
const domains = {
  '身份认同': { 4: -.5, 7: 2.5, 8: 1.5, 15: 3.5, 23: 1.5, 33: 2.5, 35: 2.5, 40: -.5, 47: 3.5, 48: .5, 50: 1.5, 55: 2.5, 56: 2.5, 57: 3.5, 62: 3.5, 65: .5, 66: 2.5, 71: 3.5, 72: 2.5, 74: .5, 76: -.5, 77: 1.5, 79: 1.5 },
  '自我导向': { 1: -.5, 14: -.5, 16: 3.5, 22: 3.5, 24: 2.5, 25: 2.5, 28: .5, 29: .5, 30: 3.5, 34: .5, 36: 1.5, 41: 1.5, 42: 2.5, 51: -.5, 53: 2.5, 58: 3.5, 59: 3.5, 64: .5, 70: 1.5, 78: 1.5, 80: .5 },
  '共情': { 2: 2.5, 11: -.5, 17: 2.5, 18: 2.5, 20: 1.5, 21: 3.5, 31: 1.5, 32: 3.5, 38: 1.5, 44: -.5, 49: 3.5, 54: 2.5, 60: .5, 61: -.5, 68: .5, 75: .5 },
  '亲密关系': { 3: 2.5, 5: 2.5, 6: .5, 9: 3.5, 10: 3.5, 12: 1.5, 13: 1.5, 19: 3.5, 26: -.5, 27: 1.5, 37: -.5, 39: -.5, 43: 3.5, 45: 2.5, 46: 2.5, 52: .5, 63: 3.5, 67: .5, 69: 3.5, 73: 2.5 },
};
const weights = Object.assign({}, ...Object.values(domains));
const questions = items.map((text, index) => ({ id: index + 1, text }));
const defaultOptions = ['完全不符合', '有一点符合', '大体符合', '非常符合']
  .map((label, index) => ({ label, value: index + 1 }));

function computeResult(responses) {
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const answers = questions.map(({ id, text }) => ({ id, text, value: responses[id], scored: weights[id] * responses[id] }));
  const dimensionScores = Object.entries(domains).map(([name, weightsById]) => ({
    name,
    score: sum(Object.keys(weightsById).map((id) => answers[Number(id) - 1].scored)),
    max: sum(Object.values(weightsById).map((weight) => Math.max(weight, weight * 4))),
  }));
  const primaryScore = sum(dimensionScores.map(({ score }) => score));
  const now = new Date();
  return {
    scaleId: meta.id, scaleName: meta.name, scaleFullName: meta.fullName,
    scaleEnglishName: meta.englishName, scaleCategory: meta.category, scoringVersion: meta.formVersion,
    primaryScore, primaryMetric: {
      label: '加权总分', value: primaryScore,
      min: sum(Object.values(weights).map((weight) => Math.min(weight, weight * 4))),
      max: sum(dimensionScores.map(({ max }) => max)), unit: '分',
    },
    level: '', levelType: 'info', dimensionScores,
    summary: '四个维度按原版题目权重计分。分数较高表示该维度的困难在本次作答中较明显。',
    answers, timestamp: now.toISOString(), completedTimeFormatted: now.toLocaleString('zh-CN', { hour12: false }),
  };
}

export default { meta, questions, defaultOptions, scoring: { computeResult } };

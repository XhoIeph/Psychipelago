import items from '../pid5-items.js';

const meta = {
  id: 'pid5', name: 'PID-5', fullName: 'DSM-5 人格量表（成人完整版）',
  englishName: 'Personality Inventory for DSM-5 — Adult', category: '人格与情绪调节',
  formVersion: 'pid5-zh-dsm5-220',
  attribution: { url: 'https://www.mhealthu.com/index.php/list_liangbiao/120/267?page=2' },
};
const defaultOptions = ['非常或经常不符合', '有时或有点不符合', '有时或有点符合', '非常或经常符合']
  .map((label, value) => ({ label, value }));
const questions = items.map((text, index) => ({ id: index + 1, text }));
const reverse = new Set([7, 30, 35, 58, 87, 90, 96, 97, 98, 131, 142, 155, 164, 177, 210, 215]);
const facets = {
  '快感缺失': [1, 23, 26, 30, 124, 155, 157, 189],
  '焦虑': [79, 93, 95, 96, 109, 110, 130, 141, 174],
  '寻求关注': [14, 43, 74, 111, 113, 173, 191, 211],
  '冷酷': [11, 13, 19, 54, 72, 73, 90, 153, 166, 183, 198, 200, 207, 208],
  '欺骗': [41, 53, 56, 76, 126, 134, 142, 206, 214, 218],
  '抑郁倾向': [27, 61, 66, 81, 86, 104, 119, 148, 151, 163, 168, 169, 178, 212],
  '易分心': [6, 29, 47, 68, 88, 118, 132, 144, 199],
  '古怪': [5, 21, 24, 25, 33, 52, 55, 70, 71, 152, 172, 185, 205],
  '情绪不稳': [18, 62, 102, 122, 138, 165, 181],
  '夸大': [40, 65, 114, 179, 187, 197],
  '敌意': [28, 32, 38, 85, 92, 116, 158, 170, 188, 216],
  '冲动': [4, 16, 17, 22, 58, 204],
  '回避亲密': [89, 97, 108, 120, 145, 203],
  '不负责任': [31, 129, 156, 160, 171, 201, 210],
  '操纵': [107, 125, 162, 180, 219],
  '知觉失调': [36, 37, 42, 44, 59, 77, 83, 154, 192, 193, 213, 217],
  '固执': [46, 51, 60, 78, 80, 100, 121, 128, 137],
  '情感受限': [8, 45, 84, 91, 101, 167, 184],
  '僵化的完美主义': [34, 49, 105, 115, 123, 135, 140, 176, 196, 220],
  '冒险': [3, 7, 35, 39, 48, 67, 69, 87, 98, 112, 159, 164, 195, 215],
  '分离不安全感': [12, 50, 57, 64, 127, 149, 175],
  '顺从': [9, 15, 63, 202],
  '猜疑': [2, 103, 117, 131, 133, 177, 190],
  '异常信念与体验': [94, 99, 106, 139, 143, 150, 194, 209],
  '退缩': [10, 20, 75, 82, 136, 146, 147, 161, 182, 186],
};
const domains = {
  '负性情感': ['情绪不稳', '焦虑', '分离不安全感'],
  '疏离': ['退缩', '快感缺失', '回避亲密'],
  '对抗': ['操纵', '欺骗', '夸大'],
  '去抑制': ['不负责任', '冲动', '易分心'],
  '精神质': ['异常信念与体验', '古怪', '知觉失调'],
};
const round = (value) => Number(value.toFixed(2));

function computeResult(responses) {
  const answers = questions.map(({ id, text }) => ({
    id, text, value: responses[id], scored: reverse.has(id) ? 3 - responses[id] : responses[id],
  }));
  const averages = Object.fromEntries(Object.entries(facets).map(([name, ids]) => [
    name, ids.reduce((sum, id) => sum + answers[id - 1].scored, 0) / ids.length,
  ]));
  const now = new Date();
  return {
    scaleId: meta.id, scaleName: meta.name, scaleFullName: meta.fullName,
    scaleEnglishName: meta.englishName, scaleCategory: meta.category, scoringVersion: meta.formVersion,
    level: '', levelType: 'info',
    summary: '五个特质域和 25 项具体特质均以 0–3 分呈现。分数越高，表示相关特质在本次自评中越明显。',
    dimensionScores: Object.entries(domains).map(([name, traits]) => ({
      name, score: round(traits.reduce((sum, trait) => sum + averages[trait], 0) / traits.length), max: 3,
    })),
    secondaryMetricsTitle: '25 项具体特质',
    secondaryMetrics: Object.entries(averages).map(([label, value]) => ({ label, value: round(value), max: 3 })),
    answers, timestamp: now.toISOString(), completedTimeFormatted: now.toLocaleString('zh-CN', { hour12: false }),
  };
}

export default { meta, defaultOptions, questions, scoring: { computeResult } };

import standard from './pcl5.js';

const { levels: _monthlyLevels, ...scoring } = standard.scoring;

export default {
  ...standard,
  meta: {
    ...standard.meta,
    id: 'pcl5week', fullName: '创伤后应激障碍检查量表（过去一周）',
    timeframe: '过去一周', formVersion: 'pcl5-zh-psymetra-week',
    description: '记录过去一周的创伤后应激症状。',
    instructions: standard.meta.instructions.replace('过去的一个月内', '过去一周'),
    attribution: { url: 'https://www.ptsd.va.gov/professional/assessment/documents/PCL5_Standard_form_week.PDF' },
  },
  scoring,
};

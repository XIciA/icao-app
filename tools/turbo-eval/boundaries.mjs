// New comparisons not used to tune the first three prompts. Context can guide spelling, not replace audible content.
const sample = (id, question, audioText, expected, extra = {}) => ({
  id, module: 'sentences900', input: { question }, audioText, expected, voice: 'Daniel', ...extra,
});
const clean = { clean: true };
const wrong = { required: ['replace'] };
export const boundaries = [
  sample('british-tree', 'Speedbird 739.', 'Speedbird seven tree niner.', clean),
  sample('british-tree-wrong', 'Speedbird 759.', 'Speedbird seven tree niner.', wrong),
  sample('british-left', 'Runway 09L.', 'Runway zero niner left.', clean),
  sample('british-left-wrong', 'Runway 09R.', 'Runway zero niner left.', wrong),
  sample('british-code', 'Taxi via G5.', 'Taxi via Golf fife.', clean),
  sample('british-code-wrong', 'Taxi via G3.', 'Taxi via Golf fife.', wrong),
  sample('british-decimal', 'Contact 127.35.', 'Contact one two seven decimal tree fife.', clean),
  sample('british-decimal-wrong', 'Contact 127.53.', 'Contact one two seven decimal tree fife.', wrong),
  sample('british-missing', 'China Southern 5131.', 'China Southern fife one one.', { required: ['missing'] }),
  ...['5131', '5151'].map(value => sample('masked-' + value, 'China Southern ' + value + '.',
    'China Southern fife one', { status: 'unclear' }, { masked: true })),
];
export { balancedRules } from '../../services/api/src/ai/turbo-rules.ts';

export const annotationRule = '题面括号中若为前面已经给出的英文全称的缩写、数字的读音注释或经纬度方向的展开，只需要把对应内容说一次。不要因未重复朗读同一含义判漏词。括号外的设备名、方向、数字和代码仍须核对。';

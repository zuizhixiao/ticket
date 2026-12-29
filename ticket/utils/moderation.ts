export const RISK_TEXT_MESSAGE = '文字存在风险，请重新上传'
export const RISK_IMAGE_MESSAGE = '图片存在风险，请重新上传'

const riskWords = [
  '办理证件',
  '出售枪支',
  '代开发票',
  '赌博网站',
  '博彩平台',
  '色情直播',
  '成人视频',
  '裸聊',
  '毒品交易',
  '冰毒',
  '海洛因',
  '迷药',
  '催情药',
  '刷单返利',
  '兼职刷单',
  '杀猪盘',
  '代办银行卡',
  '出售身份证',
  '加微信',
  '加v',
  '薇信',
  'vx',
  'qq群',
  'telegram',
  '电报群'
]

const urlPattern = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|cn|net|org)(\/|\b))/i
const phonePattern = /1[3-9]\d{9}/

export function containsRiskText(value: string): boolean {
  if (Array.from(value).length > 300) return true
  const lower = value.trim().toLowerCase()
  if (urlPattern.test(lower) || phonePattern.test(lower)) return true
  const compact = lower.normalize('NFKC').replace(/[\s\p{P}\p{S}\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '')
  return riskWords.some((word) => compact.includes(word))
}

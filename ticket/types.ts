export interface User {
  id: number
  nickname: string
  avatar: string
  role: number
  createTime: number
}

export interface TicketTemplate {
  id: number
  name: string
  url: string
  titleColor: string
  textColor: string
}

export interface TicketFields {
  movieTitle: string
  language: string
  format: string
  cinemaName: string
  hallSeat: string
  startTime: string
  exclusiveName: string
  titleFontSize: number
  textFontSize: number
}

export interface ProductImage {
  id: number
  filename: string
  url: string
  thumbUrl: string
  createTime: number
}

export interface Paged<T> {
  list: T[]
  total: number
  page: number
  size: number
}

export interface LoginResult {
  token: string
  user: User
  isNew?: boolean
}

export interface UploadResult {
  id: number
  url: string
  thumbUrl: string
  filename: string
  type: string
  createTime: number
}

export interface TextCheckResult {
  safe: boolean
  field: string
  message: string
}

export const DEFAULT_FIELDS: TicketFields = {
  movieTitle: '',
  language: '国语',
  format: '2D',
  cinemaName: '',
  hallSeat: '',
  startTime: '',
  exclusiveName: '',
  titleFontSize: 48,
  textFontSize: 26
}

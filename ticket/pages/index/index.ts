import { api, uploadImage } from '../../utils/api'
import { API_BASE } from '../../config'
import { choosePoster as pickPosterImage, saveToAlbum, toast } from '../../utils/media'
import {
  RISK_IMAGE_MESSAGE,
  RISK_TEXT_MESSAGE,
  containsRiskText
} from '../../utils/moderation'
import { getToken } from '../../utils/storage'
import { CANVAS_H, CANVAS_W, drawTicket } from '../../lib/drawing'
import { DEFAULT_FIELDS } from '../../types'
import type { TicketFields, TicketTemplate } from '../../types'

type FieldKey =
  | 'movieTitle'
  | 'cinemaName'
  | 'hallSeat'
  | 'startTime'
  | 'exclusiveName'

const languageOptions = ['国语', '粤语', '日语', '英语', '韩语', '法语']
const formatOptions = ['2D', '3D', 'IMAX', '杜比全景声']
const titleColors = ['#ffffff', '#f2dd96', '#ffd6a5', '#c9e4ff', '#ffb3c7']
const textColors = ['#f9d9c2', '#efe9db', '#d4af37', '#b9d7ff', '#f7c8d8']

const templatePaths: Record<number, string> = {}
let renderSequence = 0
let previewObserver: ReturnType<typeof tt.createIntersectionObserver> | undefined
let approvedFields: TicketFields = { ...DEFAULT_FIELDS }
let lastCheckedFields: Record<FieldKey, string> = editableFieldValues(DEFAULT_FIELDS)
let textModerationVersion = 0

Page({
  data: {
    canvasWidth: 320,
    canvasHeight: 640,
    canvasBufferWidth: CANVAS_W,
    canvasBufferHeight: CANVAS_H,
    templates: [] as TicketTemplate[],
    currentTemplateId: 0,
    templatePath: '',
    posterPath: '',
    moderatingPoster: false,
    loadingTemplates: true,
    generating: false,
    fields: { ...DEFAULT_FIELDS } as TicketFields,
    titleColor: '#ffffff',
    textColor: '#f9d9c2',
    languages: languageOptions,
    formats: formatOptions,
    titleColors,
    textColors,
    generatedPath: '',
    showPreview: false,
    loggedIn: false,
    previewBottom: 0,
    floatPreviewPath: '',
    showFloatPreview: false
  },

  onLoad() {
    approvedFields = { ...DEFAULT_FIELDS }
    lastCheckedFields = editableFieldValues(approvedFields)
    textModerationVersion += 1
    const info = tt.getSystemInfoSync()
    // 页面左右各 24rpx，预览舞台不再留内边距，让画布贴边铺满。
    const width = Math.max(260, Math.floor(info.windowWidth - 26))
    const bufferScale = info.pixelRatio || 1
    this.setData({
      canvasWidth: width,
      canvasHeight: width * 2,
      canvasBufferWidth: width * bufferScale,
      canvasBufferHeight: width * 2 * bufferScale,
      loggedIn: !!getToken()
    })
  },

  onReady() {
    tt.createSelectorQuery()
      .select('.preview-panel')
      .boundingClientRect((rect) => {
        if (rect) this.setData({ previewBottom: rect.bottom })
      })
      .exec()
    previewObserver?.disconnect()
    previewObserver = this.createIntersectionObserver().relativeToViewport()
    previewObserver.observe('.preview-panel', (result) => {
      const shouldShow = result.intersectionRatio <= 0 && !this.data.showPreview
      if (shouldShow !== this.data.showFloatPreview) {
        this.setData({ showFloatPreview: shouldShow })
      }
    })
    this.scheduleDraw()
    setTimeout(() => this.scheduleDraw(), 300)
    void this.loadTemplates()
  },

  onShow() {
    this.setData({ loggedIn: !!getToken() })
  },

  onPageScroll(event?: { scrollTop: number }) {
    if (!event || this.data.previewBottom <= 0) return
    const shouldShow =
      !this.data.showPreview && event.scrollTop > this.data.previewBottom - 8
    if (shouldShow !== this.data.showFloatPreview) {
      this.setData({ showFloatPreview: shouldShow })
    }
  },

  onUnload() {
    textModerationVersion += 1
    previewObserver?.disconnect()
    previewObserver = undefined
  },

  async loadTemplates() {
    try {
      const result = await api.templates()
      this.setData({ templates: result.list, loadingTemplates: false })
      const first = result.list[0]
      if (first) await this.selectTemplate(first)
      else this.scheduleDraw()
    } catch (error) {
      this.setData({ loadingTemplates: false })
      toast(error instanceof Error ? error.message : '模板加载失败', 'error')
      this.scheduleDraw()
    }
  },

  async selectTemplate(template: TicketTemplate) {
    this.setData({
      currentTemplateId: template.id,
      titleColor: template.titleColor || '#ffffff',
      textColor: template.textColor || '#f9d9c2'
    })
    let path = templatePaths[template.id]
    if (!path) {
      try {
        path = await downloadTemplate(template.id)
        templatePaths[template.id] = path
      } catch (error) {
        console.warn('template image load failed:', error)
        path = ''
      }
    }
    this.setData({ templatePath: path }, () => this.scheduleDraw())
  },

  onTemplateTap(event: { currentTarget: { dataset: { id?: number | string } } }) {
    const id = Number(event.currentTarget.dataset.id)
    const template = this.data.templates.find((item) => item.id === id)
    if (template) void this.selectTemplate(template)
  },

  scheduleDraw() {
    const sequence = ++renderSequence
    setTimeout(() => {
      if (sequence === renderSequence) this.drawCanvas()
    }, 80)
  },

  drawCanvas(onDrawn?: () => void) {
    const ctx = tt.createCanvasContext('ticketCanvas')
    const template = this.data.templates.find((item) => item.id === this.data.currentTemplateId) || null
    drawTicket({
      ctx,
      canvasWidth: this.data.canvasBufferWidth,
      canvasHeight: this.data.canvasBufferHeight,
      template,
      templatePath: this.data.templatePath,
      posterPath: this.data.posterPath,
      titleColor: this.data.titleColor,
      textColor: this.data.textColor,
      fields: approvedFields
    })
    if (onDrawn) ctx.draw(false, onDrawn)
    else ctx.draw(false, () => this.capturePreview())
  },

  capturePreview() {
    tt.canvasToTempFilePath({
      canvasId: 'ticketCanvas',
      width: this.data.canvasBufferWidth,
      height: this.data.canvasBufferHeight,
      destWidth: 500,
      destHeight: 1000,
      success: (result) => {
        this.setData({ floatPreviewPath: result.tempFilePath })
      },
      fail: () => undefined
    })
  },

  onFieldInput(event: {
    currentTarget: { dataset: { field?: string } }
    detail: { value?: string }
  }) {
    const field = event.currentTarget.dataset.field as FieldKey | undefined
    if (!field) return
    const value = event.detail.value || ''
    const fields = { ...this.data.fields, [field]: value }
    this.setData({ fields })
  },

  onFieldBlur(event: {
    currentTarget: { dataset: { field?: string } }
    detail: { value?: string }
  }) {
    const field = event.currentTarget.dataset.field as FieldKey | undefined
    if (!field) return
    const value = event.detail.value ?? this.data.fields[field]
    if (value === lastCheckedFields[field]) return
    if (containsRiskText(value)) {
      this.rejectTextField(field)
      return
    }
    const fields = { ...this.data.fields, [field]: value }
    this.setData({ fields })
    void this.moderateField(field, value)
  },

  async moderateField(field: FieldKey, value: string) {
    const version = textModerationVersion
    try {
      const result = await api.checkText({ [field]: value })
      if (version !== textModerationVersion || this.data.fields[field] !== value) return
      if (!result.safe) {
        this.rejectTextField(result.field || field, result.message)
        return
      }
      approvedFields = { ...approvedFields, [field]: value }
      lastCheckedFields[field] = value
      this.drawCanvas()
    } catch (error) {
      if (version !== textModerationVersion || this.data.fields[field] !== value) return
      toast(error instanceof Error ? error.message : '内容审核服务暂不可用，请稍后重试', 'error')
    }
  },

  async ensureTextSafe(): Promise<boolean> {
    const version = ++textModerationVersion
    const snapshot = { ...this.data.fields }
    try {
      const result = await api.checkText(toModerationPayload(snapshot))
      if (version !== textModerationVersion) return false
      if (!result.safe) {
        this.rejectTextField(result.field, result.message)
        return false
      }
      approvedFields = { ...snapshot }
      lastCheckedFields = editableFieldValues(snapshot)
      this.drawCanvas()
      return true
    } catch (error) {
      toast(error instanceof Error ? error.message : '内容审核服务暂不可用，请稍后重试', 'error')
      return false
    }
  },

  rejectTextField(field: string, message?: string) {
    const fields = { ...this.data.fields }
    if (field in fields) {
      const key = field as FieldKey
      fields[key] = approvedFields[key]
      lastCheckedFields[key] = approvedFields[key]
    }
    this.setData({ fields }, () => this.drawCanvas())
    toast(message || RISK_TEXT_MESSAGE, 'error')
  },

  onSizeChange(event: {
    currentTarget: { dataset: { field?: string } }
    detail: { value?: number }
  }) {
    const field = event.currentTarget.dataset.field
    if (field !== 'titleFontSize' && field !== 'textFontSize') return
    const fields = { ...this.data.fields, [field]: Number(event.detail.value || 26) }
    this.setData({ fields }, () => this.scheduleDraw())
  },

  onLanguageChange(event: { detail: { value?: number | string } }) {
    const language = this.data.languages[Number(event.detail.value)]
    if (!language) return
    approvedFields = { ...approvedFields, language }
    this.setData({ fields: { ...this.data.fields, language } }, () => this.scheduleDraw())
  },

  onFormatChange(event: { detail: { value?: number | string } }) {
    const format = this.data.formats[Number(event.detail.value)]
    if (!format) return
    approvedFields = { ...approvedFields, format }
    this.setData({ fields: { ...this.data.fields, format } }, () => this.scheduleDraw())
  },

  onTitleColor(event: { currentTarget: { dataset: { color?: string } } }) {
    const color = event.currentTarget.dataset.color
    if (color) this.setData({ titleColor: color }, () => this.scheduleDraw())
  },

  onTextColor(event: { currentTarget: { dataset: { color?: string } } }) {
    const color = event.currentTarget.dataset.color
    if (color) this.setData({ textColor: color }, () => this.scheduleDraw())
  },

  async choosePoster() {
    if (this.data.moderatingPoster) return
    try {
      const path = await pickPosterImage()
      this.setData({ moderatingPoster: true })
      try {
        await uploadImage(path, 'poster')
        this.setData({ posterPath: path }, () => this.scheduleDraw())
      } catch (error) {
        toast(error instanceof Error ? error.message : RISK_IMAGE_MESSAGE, 'error')
      } finally {
        this.setData({ moderatingPoster: false })
      }
    } catch (error) {
      if (error instanceof Error && error.message !== 'cancel') toast(error.message, 'error')
    }
  },

  removePoster() {
    this.setData({ posterPath: '' }, () => this.scheduleDraw())
  },

  resetEditor() {
    textModerationVersion += 1
    approvedFields = { ...DEFAULT_FIELDS }
    lastCheckedFields = editableFieldValues(approvedFields)
    const template =
      this.data.templates.find((item) => item.id === this.data.currentTemplateId) || null
    this.setData(
      {
        fields: { ...DEFAULT_FIELDS },
        posterPath: '',
        titleColor: template?.titleColor || '#ffffff',
        textColor: template?.textColor || '#f9d9c2'
      },
      () => this.scheduleDraw()
    )
  },

  validate(): boolean {
    const checks: [string, string][] = [
      [this.data.fields.movieTitle, '电影标题'],
      [this.data.fields.hallSeat, '影厅和座位'],
      [this.data.fields.startTime, '放映时间'],
      [this.data.fields.exclusiveName, '特殊 ID']
    ]
    const missing = checks.find(([value]) => !value.trim())
    if (missing) {
      toast(`请填写${missing[1]}`, 'error')
      return false
    }
    if (!this.data.posterPath) {
      toast('请先选择电影海报', 'error')
      return false
    }
    return true
  },

  async generate() {
    if (this.data.generating || !this.validate()) return
    this.setData({ generating: true })
    try {
      if (!(await this.ensureTextSafe())) {
        this.setData({ generating: false })
        return
      }
      const filePath = await this.exportCanvas()
      try {
        await uploadImage(filePath, 'product')
      } catch (error) {
        this.setData({ generating: false })
        toast(error instanceof Error ? error.message : RISK_IMAGE_MESSAGE, 'error')
        return
      }

      let saved = false
      try {
        await saveToAlbum(filePath)
        saved = true
      } catch {
        toast('图片已通过审核，请在预览中授权保存到相册')
      }

      if (saved) {
        toast(getToken() ? '已保存到相册和我的成品' : '已保存到相册', 'success')
      }

      this.setData({
        generatedPath: filePath,
        showPreview: true,
        showFloatPreview: false,
        generating: false
      })
    } catch (error) {
      this.setData({ generating: false })
      toast(error instanceof Error ? error.message : '生成失败，请重试', 'error')
    }
  },

  exportCanvas(): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      this.drawCanvas(() => {
        tt.canvasToTempFilePath({
          canvasId: 'ticketCanvas',
          width: this.data.canvasBufferWidth,
          height: this.data.canvasBufferHeight,
          destWidth: 700,
          destHeight: 1400,
          success(result) {
            resolve(result.tempFilePath)
          },
          fail(error) {
            reject(new Error(error.errMsg || '图片导出失败'))
          }
        })
      })
    })
  },

  async saveGenerated() {
    if (!this.data.generatedPath) return
    try {
      await saveToAlbum(this.data.generatedPath)
      toast('已保存到相册', 'success')
    } catch {
      toast('保存失败，请检查相册权限', 'error')
    }
  },

  closePreview() {
    this.setData({ showPreview: false })
  },

  scrollToPreview() {
    tt.pageScrollTo({ scrollTop: 0, duration: 0 })
  },

  noop() {},

  goHome() {},

  goProducts() {
    tt.reLaunch({ url: '/pages/products/index' })
  },

  goProfile() {
    tt.reLaunch({ url: '/pages/profile/index' })
  }
})

function toModerationPayload(fields: TicketFields): Record<string, string> {
  return {
    movieTitle: fields.movieTitle,
    cinemaName: fields.cinemaName,
    hallSeat: fields.hallSeat,
    startTime: fields.startTime,
    exclusiveName: fields.exclusiveName,
    language: fields.language,
    format: fields.format
  }
}

function editableFieldValues(fields: TicketFields): Record<FieldKey, string> {
  return {
    movieTitle: fields.movieTitle,
    cinemaName: fields.cinemaName,
    hallSeat: fields.hallSeat,
    startTime: fields.startTime,
    exclusiveName: fields.exclusiveName
  }
}

interface TemplateImageData {
  data: ArrayBuffer
  extension: string
}

async function downloadTemplate(id: number): Promise<string> {
  const image = await requestTemplateImage(id)
  const base64 = encodeBase64(image.data)
  const filePath = `ttfile://user/template-${id}.${image.extension}`
  const fileSystem = tt.getFileSystemManager()
  await new Promise<void>((resolve, reject) => {
    fileSystem.writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success() {
        resolve()
      },
      fail(error) {
        reject(new Error(error.errMsg || '模板缓存失败'))
      }
    })
  })
  return filePath
}

function encodeBase64(buffer: ArrayBuffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const bytes = new Uint8Array(buffer)
  const parts: string[] = []
  const bytesPerBatch = 3 * 4096
  for (let offset = 0; offset < bytes.length; offset += bytesPerBatch) {
    const end = Math.min(offset + bytesPerBatch, bytes.length)
    let chunk = ''
    for (let index = offset; index < end; index += 3) {
      const remaining = end - index
      const first = bytes[index]
      const second = remaining > 1 ? bytes[index + 1] : 0
      const third = remaining > 2 ? bytes[index + 2] : 0
      chunk +=
        alphabet[first >> 2] +
        alphabet[((first & 3) << 4) | (second >> 4)] +
        (remaining > 1 ? alphabet[((second & 15) << 2) | (third >> 6)] : '=') +
        (remaining > 2 ? alphabet[third & 63] : '=')
    }
    parts.push(chunk)
  }
  return parts.join('')
}

function requestTemplateImage(id: number): Promise<TemplateImageData> {
  return new Promise<TemplateImageData>((resolve, reject) => {
    tt.request({
      url: `${API_BASE}/api/templates/${id}/image`,
      method: 'GET',
      responseType: 'arraybuffer',
      success(response) {
        if (
          response.statusCode < 200 ||
          response.statusCode >= 300 ||
          !(response.data instanceof ArrayBuffer)
        ) {
          reject(new Error('模板下载失败'))
          return
        }
        const contentType =
          response.header['content-type'] || response.header['Content-Type'] || ''
        const extension = contentType.includes('png')
          ? 'png'
          : contentType.includes('webp')
            ? 'webp'
            : 'jpg'
        resolve({ data: response.data, extension })
      },
      fail(error) {
        reject(new Error(error.errMsg || '模板下载失败'))
      }
    })
  })
}

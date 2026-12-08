import { api, uploadImage } from '../../utils/api'
import { choosePoster, saveToAlbum, toast } from '../../utils/media'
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
        path = await downloadTemplate(template.url)
        templatePaths[template.id] = path
      } catch {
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
      fields: this.data.fields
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
    const fields = { ...this.data.fields, [field]: event.detail.value || '' }
    this.setData({ fields }, () => this.scheduleDraw())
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
    this.setData({ fields: { ...this.data.fields, language } }, () => this.scheduleDraw())
  },

  onFormatChange(event: { detail: { value?: number | string } }) {
    const format = this.data.formats[Number(event.detail.value)]
    if (!format) return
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
    try {
      const path = await choosePoster()
      this.setData({ posterPath: path }, () => this.scheduleDraw())
    } catch (error) {
      if (error instanceof Error && error.message !== 'cancel') toast(error.message, 'error')
    }
  },

  removePoster() {
    this.setData({ posterPath: '' }, () => this.scheduleDraw())
  },

  resetEditor() {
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
      const filePath = await this.exportCanvas()
      let saved = false
      try {
        await saveToAlbum(filePath)
        saved = true
      } catch {
        toast('图片已生成，请在预览中授权保存到相册')
      }

      if (getToken()) {
        try {
          await uploadImage(filePath, 'product')
          if (saved) toast('已保存到相册和我的成品', 'success')
        } catch {
          toast(saved ? '已保存到相册，云端同步失败' : '已生成，云端同步失败')
        }
      } else if (saved) {
        toast('已保存到相册', 'success')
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

async function downloadTemplate(url: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    tt.downloadFile({
      url,
      success(result) {
        if (result.statusCode >= 200 && result.statusCode < 300) resolve(result.tempFilePath)
        else reject(new Error('模板下载失败'))
      },
      fail(error) {
        reject(new Error(error.errMsg || '模板下载失败'))
      }
    })
  })
}

import type { TicketFields, TicketTemplate } from '../types'

export const CANVAS_W = 700
export const CANVAS_H = 1400
const BODY_COLOR = '#f9d9c2'

type CanvasContext = ReturnType<typeof tt.createCanvasContext>

export interface DrawOptions {
  ctx: CanvasContext
  canvasWidth: number
  canvasHeight: number
  template: TicketTemplate | null
  templatePath: string
  posterPath: string
  titleColor: string
  textColor: string
  fields: TicketFields
}

function normalizeColor(value: string, fallback: string): string {
  return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(value) ? value : fallback
}

function roundRect(ctx: CanvasContext, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function styleName(template: TicketTemplate | null): string {
  const url = template?.url || ''
  const filename = url.split('/').pop()?.split('?')[0] || ''
  return filename.replace(/\.[^.]+$/, '')
}

function drawCorner(ctx: CanvasContext, color: string, x: number, y: number): void {
  const size = 15
  ctx.save()
  ctx.translate(x, y)
  ctx.setStrokeStyle(color)
  ctx.setLineWidth(2)
  ctx.beginPath()
  ctx.moveTo(-size / 2, -size / 2)
  ctx.lineTo(size / 2, -size / 2)
  ctx.moveTo(-size / 2, -size / 2)
  ctx.lineTo(-size / 2, size / 2)
  ctx.stroke()
  ctx.restore()
}

function drawDecorations(ctx: CanvasContext, name: string): void {
  if (name === 'classic') {
    drawCorner(ctx, '#007bff', 20, 20)
    drawCorner(ctx, '#007bff', 680, 20)
    drawCorner(ctx, '#007bff', 20, 1380)
    drawCorner(ctx, '#007bff', 680, 1380)
  } else if (name === 'modern') {
    ctx.save()
    ctx.setStrokeStyle('rgba(255,255,255,0.3)')
    ctx.setLineWidth(2)
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath()
      ctx.arc(80 + i * 80, 900, 40, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  } else if (name === 'elegant') {
    ctx.save()
    ctx.setStrokeStyle('rgba(255,255,255,0.4)')
    ctx.setLineWidth(3)
    ctx.beginPath()
    ctx.moveTo(80, 900)
    ctx.quadraticCurveTo(350, 880, 620, 900)
    ctx.stroke()
    ctx.restore()
  }
}

function drawInfo(ctx: CanvasContext, fields: TicketFields, titleColor: string, textColor: string): void {
  const titleFontSize = fields.titleFontSize || 48
  const textFontSize = fields.textFontSize || 26
  const firstLineY = 1017
  const secondLineY = firstLineY + titleFontSize + 35

  ctx.setTextAlign('left')
  ctx.setTextBaseline('alphabetic')
  ctx.setFillStyle(titleColor)
  ctx.setFontSize(titleFontSize)
  ctx.fillText(fields.movieTitle.trim() || '电影标题', 34, firstLineY)

  ctx.setFillStyle(textColor)
  ctx.setFontSize(textFontSize)
  const second = `${fields.language} ${fields.format} | ${fields.cinemaName.trim() || '影院名称'}`
  ctx.fillText(second, 34, secondLineY)
  ctx.fillText(fields.hallSeat.trim() || '影厅号及座位号', 34, secondLineY + textFontSize + 17)
  ctx.fillText(fields.startTime.trim() || '开始时间', 34, secondLineY + (textFontSize + 17) * 2)

  ctx.setTextAlign('center')
  ctx.setFillStyle(titleColor)
  ctx.setFontSize(35)
  ctx.fillText('@' + (fields.exclusiveName.trim() || '特殊ID'), 350, 1306)
  ctx.setFillStyle(textColor)
  ctx.setFontSize(24)
  ctx.fillText('专属纪念票', 350, 1348)
}

export function drawTicket(options: DrawOptions): void {
  const {
    ctx,
    canvasWidth,
    canvasHeight,
    templatePath,
    posterPath,
    template,
    fields
  } = options
  const titleColor = normalizeColor(options.titleColor, '#ffffff')
  const textColor = normalizeColor(options.textColor, BODY_COLOR)

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvasWidth, canvasHeight)
  ctx.scale(canvasWidth / CANVAS_W, canvasHeight / CANVAS_H)

  // 先铺默认票面，模板远程加载失败时也不会留下空白。
  ctx.setFillStyle('#f6f2e8')
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
  ctx.setStrokeStyle('#d8c9a5')
  ctx.setLineWidth(3)
  ctx.strokeRect(12, 12, CANVAS_W - 24, CANVAS_H - 24)
  if (templatePath) {
    ctx.drawImage(templatePath, 0, 0, CANVAS_W, CANVAS_H)
  }

  if (posterPath) {
    const posterWidth = 617
    const posterHeight = 845
    const posterX = (CANVAS_W - posterWidth) / 2
    ctx.save()
    roundRect(ctx, posterX, 40, posterWidth, posterHeight, 20)
    ctx.clip()
    ctx.drawImage(posterPath, posterX, 40, posterWidth, posterHeight)
    ctx.restore()

    ctx.save()
    roundRect(ctx, posterX, 40, posterWidth, posterHeight, 20)
    ctx.setStrokeStyle('#ffffff')
    ctx.setLineWidth(4)
    ctx.stroke()
    ctx.restore()
  }

  drawInfo(ctx, fields, titleColor, textColor)
  drawDecorations(ctx, styleName(template))
}

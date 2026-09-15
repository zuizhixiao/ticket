<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import AppHeader from '@/components/layout/AppHeader.vue'
import Modal from '@/components/ui/Modal.vue'
import { templateApi, uploadApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/composables/toast'
import { DEFAULT_FIELDS } from '@/types'
import type { Template, TicketFields } from '@/types'
import {
  CANVAS_H,
  CANVAS_W,
  DEFAULT_TEXT_COLOR,
  DEFAULT_TITLE_COLOR,
  drawTicket,
  normalizeHexColor,
  templateStyleNameFromUrl
} from '@/lib/ticket/drawing'
import type { TicketTemplateStyle } from '@/lib/ticket/drawing'
import {
  canvasToBlob,
  downloadBlob,
  fileToImage,
  isWeChatBrowser,
  loadImage,
  safeFilename
} from '@/lib/ticket/media'

interface LoadedTpl {
  item: Template
  img: HTMLImageElement | null
}

const canvasRef = ref<HTMLCanvasElement | null>(null)
const floatCanvasRef = ref<HTMLCanvasElement | null>(null)
const posterInput = ref<HTMLInputElement | null>(null)
const fileInputEl = ref<HTMLInputElement | null>(null)

// 移动端悬浮预览:主预览滚出视口后在左上角显示缩小版
const canFloat = ref(false)
const mainVisible = ref(true)
const floatCollapsed = ref(false)
const showFloat = computed(() => canFloat.value && !mainVisible.value)
// 悬浮预览画布尺寸(2:1,与 700×1400 票根同比)。略高于显示宽度以保证清晰度
const FLOAT_CANVAS_W = 360
const FLOAT_CANVAS_H = 720

const templates = ref<LoadedTpl[]>([])
const loadingTemplates = ref(true)
const current = ref<LoadedTpl | null>(null)
const poster = ref<HTMLImageElement | null>(null)
const dragging = ref(false)

const fields = reactive<TicketFields>({ ...DEFAULT_FIELDS })
const saving = ref(false)

// 文字颜色:默认取当前模板的配置,用户可自行覆盖
const titleColor = ref(DEFAULT_TITLE_COLOR)
const textColor = ref(DEFAULT_TEXT_COLOR)
const fallbackTitleColor = ref(DEFAULT_TITLE_COLOR)
const fallbackTextColor = ref(DEFAULT_TEXT_COLOR)

const previewUrl = ref('')
const previewName = ref('')
const wechat = isWeChatBrowser()

const auth = useAuthStore()
const router = useRouter()

let ctx: CanvasRenderingContext2D | null = null
let renderTimer: number | undefined

function render() {
  if (!ctx) return
  const style: TicketTemplateStyle = {
    name: current.value ? templateStyleNameFromUrl(current.value.item.url) : null,
    titleColor: titleColor.value,
    textColor: textColor.value
  }
  const params = {
    width: CANVAS_W,
    height: CANVAS_H,
    templateImg: current.value?.img ?? null,
    style,
    poster: poster.value,
    fields
  }
  drawTicket({ ctx, ...params })

  // 悬浮预览:直接缩绘主画布。drawTicket 内部是 700×1400 绝对坐标,
  // 换个尺寸重绘会被裁切,缩绘才能保证与主预览完全一致。
  const fctx = floatCanvasRef.value?.getContext('2d')
  if (fctx) fctx.drawImage(canvasRef.value!, 0, 0, FLOAT_CANVAS_W, FLOAT_CANVAS_H)
}

function scheduleRender() {
  if (renderTimer) window.clearTimeout(renderTimer)
  renderTimer = window.setTimeout(render, 60)
}

watch(fields, scheduleRender, { deep: true })
watch([titleColor, textColor], scheduleRender)
// 悬浮画布由 v-if 挂载/卸载:出现时补一次渲染,避免空白缩略图
watch(floatCanvasRef, () => render())

/** 重置样式:颜色回到所选模板配色,字号回到默认字号。 */
function resetStyle() {
  titleColor.value = fallbackTitleColor.value
  textColor.value = fallbackTextColor.value
  fields.titleFontSize = DEFAULT_FIELDS.titleFontSize
  fields.textFontSize = DEFAULT_FIELDS.textFontSize
}

// ---------- 浮动预览 ----------
let mainObserver: IntersectionObserver | null = null
let narrowQuery: MediaQueryList | null = null

function syncCanFloat(e: MediaQueryList | MediaQueryListEvent) {
  // 与 CSS 中「预览不再 sticky」的区间一致(>1180px 时预览常驻,无需浮动)
  canFloat.value = e.matches
}

function setupFloatingPreview() {
  const canvas = canvasRef.value
  if (!canvas) return

  narrowQuery = window.matchMedia('(max-width: 1180px)')
  syncCanFloat(narrowQuery)
  narrowQuery.addEventListener('change', syncCanFloat)

  mainObserver = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1]
      if (!entry) return
      mainVisible.value = entry.isIntersecting
      // 主预览回到视口后复位收起状态,下次滚出仍是展开的缩略图
      if (entry.isIntersecting) floatCollapsed.value = false
    },
    { threshold: 0 }
  )
  mainObserver.observe(canvas)
}

/** 点悬浮预览:滚回主预览 */
function scrollToMainPreview() {
  canvasRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

/** 展开/收起缩略图(收起后只留一个小按钮,不挡表单) */
async function toggleFloatCollapse() {
  floatCollapsed.value = !floatCollapsed.value
  if (!floatCollapsed.value) {
    // 画布由 v-else 重新挂载,等 DOM 就绪后补一次缩略图
    await nextTick()
    render()
  }
}

/** 触屏上防止长按缩略图弹出系统保存菜单 */
function onFloatContextMenu(e: Event) {
  e.preventDefault()
}

// 触摸滚动会先触发 pointerdown;若随后发生位移(滚动)则不当作点击
let floatPress: { x: number; y: number } | null = null

function onFloatPointerDown(e: PointerEvent) {
  if (e.pointerType === 'mouse') return
  floatPress = { x: e.clientX, y: e.clientY }
}

function onFloatPointerMove(e: PointerEvent) {
  if (!floatPress) return
  if (Math.abs(e.clientX - floatPress.x) > 8 || Math.abs(e.clientY - floatPress.y) > 8) floatPress = null
}

function onFloatClick() {
  // 触摸设备走 pointerup 判定,避免滚动误触
  if (window.matchMedia('(hover: none)').matches) return
  scrollToMainPreview()
}

function onFloatPointerUp(e: PointerEvent) {
  if (!floatPress) return
  const moved = Math.abs(e.clientX - floatPress.x) > 8 || Math.abs(e.clientY - floatPress.y) > 8
  floatPress = null
  if (!moved) scrollToMainPreview()
}

onMounted(async () => {
  ctx = canvasRef.value?.getContext('2d') ?? null
  render()
  setupFloatingPreview()
  await loadTemplates()
})

onBeforeUnmount(() => {
  if (renderTimer) window.clearTimeout(renderTimer)
  mainObserver?.disconnect()
  narrowQuery?.removeEventListener('change', syncCanFloat)
})

// ---------- 模板 ----------
async function loadTemplates() {
  loadingTemplates.value = true
  try {
    const { list } = await templateApi.listPublic()
    const loaded: LoadedTpl[] = []
    for (const item of list) {
      let img: HTMLImageElement | null = null
      try {
        img = await loadImage(item.url)
      } catch {
        /* 单个模板失败不阻断 */
      }
      loaded.push({ item, img })
    }
    templates.value = loaded
    if (!current.value && loaded.length) selectTpl(loaded[0])
  } catch {
    toast('模板加载失败,请刷新重试', 'error')
  } finally {
    loadingTemplates.value = false
    render()
  }
}

function selectTpl(t: LoadedTpl) {
  current.value = t
  // 切换模板时样式回到默认(用户覆盖不跨模板保留)
  fallbackTitleColor.value = normalizeHexColor(t.item.titleColor, DEFAULT_TITLE_COLOR)
  fallbackTextColor.value = normalizeHexColor(t.item.textColor, DEFAULT_TEXT_COLOR)
  resetStyle()
  render()
}

// ---------- 海报 ----------
function pickPoster() {
  fileInputEl.value?.click()
}

async function onPosterFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) await applyPoster(file)
}

async function applyPoster(file: File) {
  if (!file.type.startsWith('image/')) {
    toast('请选择图片文件', 'error')
    return
  }
  try {
    poster.value = await fileToImage(file)
    render()
    // 选择海报后立即异步上传(游客也上传,静默失败不影响本地预览)
    uploadApi.upload(file, file.name, 'poster').catch(() => undefined)
  } catch {
    toast('海报读取失败', 'error')
  }
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void applyPoster(file)
}

function removePoster() {
  poster.value = null
  render()
}

// ---------- 生成 ----------
function requireText(key: 'movieTitle' | 'hallSeat' | 'startTime' | 'exclusiveName', label: string): boolean {
  if (!fields[key].trim()) {
    toast(`请填写${label}`, 'error')
    return false
  }
  return true
}

async function generate() {
  if (!poster.value) {
    toast('请先上传电影海报', 'error')
    return
  }
  if (!requireText('movieTitle', '电影标题')) return
  if (!requireText('hallSeat', '影厅号及座位号')) return
  if (!requireText('startTime', '开始时间')) return
  if (!requireText('exclusiveName', '特殊ID')) return

  const canvas = canvasRef.value
  if (!canvas) return

  saving.value = true
  try {
    const blob = await canvasToBlob(canvas)
    const name = `${safeFilename(fields.movieTitle)}_${Date.now()}.png`
    previewName.value = name
    previewUrl.value = URL.createObjectURL(blob)

    // 1) 无论是否登录都上传成品图到云端(失败不阻断本地下载)
    try {
      const res = await uploadApi.upload(blob, name, 'product')
      if (auth.token) {
        toast('已保存到「我的成品」', 'success')
      } else {
        toast('图片已生成并上传云端', 'success')
      }
      if (res.url) previewUrl.value = res.url
    } catch {
      toast('云端保存失败,已保留本地图片', 'error')
    }

    // 2) 微信内长按保存 / 常规下载
    if (!wechat) downloadBlob(blob, name)
  } catch {
    toast('生成失败,请重试', 'error')
  } finally {
    saving.value = false
  }
}

function resetEditor() {
  Object.assign(fields, { ...DEFAULT_FIELDS })
  poster.value = null
  resetStyle()
  render()
}

function toLogin() {
  router.push({ path: '/login', query: { redirect: '/' } })
}

function downloadPreview() {
  if (!previewUrl.value) return
  const a = document.createElement('a')
  a.href = previewUrl.value
  a.download = previewName.value || 'ticket.png'
  document.body.appendChild(a)
  a.click()
  a.remove()
}
</script>

<template>
  <div class="page">
    <AppHeader />

    <main class="editor-main fade-up">
      <!-- 左:预览舞台 -->
      <section class="stage-wrap">
        <div class="stage">
          <canvas ref="canvasRef" width="700" height="1400"></canvas>
        </div>

        <div class="row">
          <button class="btn btn-primary" :class="{ grow: true }" :disabled="saving" @click="generate">
            <span v-if="saving" class="spinner"></span>
            <span v-else>✦</span>
            {{ saving ? '正在生成并保存…' : '生成票根并保存' }}
          </button>
          <button class="btn btn-ghost" @click="resetEditor">重置</button>
        </div>
        <p v-if="wechat || auth.token" class="small muted" style="text-align: center">
          {{
            wechat
              ? '生成后长按图片即可保存到相册 📱'
              : '已生成,自动下载并同步到「我的成品」💾'
          }}
        </p>
      </section>

      <!-- 右:控制面板 -->
      <aside class="control-panel">
        <!-- 模板 -->
        <div class="panel control-section">
          <h3 class="panel-title">🎨 选择背景模板</h3>
          <div v-if="loadingTemplates" class="tpl-grid">
            <div v-for="n in 6" :key="n" class="skel" style="aspect-ratio: 2/4"></div>
          </div>
          <div v-else class="tpl-grid">
            <div
              v-for="t in templates"
              :key="t.item.id"
              class="tpl-item"
              :class="{ active: current === t }"
              @click="selectTpl(t)"
            >
              <img v-if="t.img" :src="t.item.url" alt="" loading="lazy" />
              <div v-else style="height:100%;background:#000"></div>
              <span class="tpl-tick">✓</span>
            </div>
          </div>
        </div>

        <!-- 海报 -->
        <div class="panel control-section">
          <h3 class="panel-title">🎭 上传电影海报</h3>
          <div
            v-if="!poster"
            class="poster-drop"
            :class="{ drag: dragging }"
            @click="pickPoster"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="onDrop"
          >
            <div style="font-size: 34px">🖼️</div>
            <div>点击选择或拖拽海报到此处</div>
            <div class="small muted mt-1">支持 JPG / PNG / GIF / WebP</div>
          </div>
          <div v-else class="row wrap">
            <div class="poster-prev">
              <img :src="poster.src" alt="海报预览" />
              <button class="poster-rm" title="移除海报" @click="removePoster">✕</button>
            </div>
            <div class="small muted" style="flex:1;min-width:120px">
              <p>海报已就绪 ✓</p>
              <p style="font-size:12px">将按票面区域裁切显示</p>
            </div>
          </div>
          <input
            ref="fileInputEl"
            type="file"
            accept="image/*"
            hidden
            @change="onPosterFile"
          />
        </div>

        <!-- 信息 -->
        <div class="panel control-section">
          <h3 class="panel-title">🎫 编辑票根信息</h3>
          <div class="field mb-2">
            <label class="field-label" for="movieTitle">电影标题 *</label>
            <input v-model="fields.movieTitle" id="movieTitle" class="input" placeholder="例如:流浪地球" />
          </div>
          <div class="form-grid-2 mb-2">
            <div class="field">
              <label class="field-label">语言</label>
              <select v-model="fields.language" class="select">
                <option>国语</option>
                <option>粤语</option>
                <option>日语</option>
                <option>英语</option>
                <option>韩语</option>
                <option>法语</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label">格式</label>
              <select v-model="fields.format" class="select">
                <option>2D</option>
                <option>3D</option>
                <option>IMAX</option>
                <option>杜比全景声</option>
              </select>
            </div>
          </div>
          <div class="field mb-2">
            <label class="field-label" for="cinemaName">影院名称</label>
            <input v-model="fields.cinemaName" id="cinemaName" class="input" placeholder="例如:星光国际影城" />
          </div>
          <div class="field mb-2">
            <label class="field-label" for="hallSeat">影厅号及座位号 *</label>
            <input v-model="fields.hallSeat" id="hallSeat" class="input" placeholder="例如:3号厅 7排12座" />
          </div>
          <div class="field mb-2">
            <label class="field-label" for="startTime">放映时间 *</label>
            <input v-model="fields.startTime" id="startTime" class="input" placeholder="例如:2026-02-14 19:30" />
          </div>
          <div class="field">
            <label class="field-label" for="exclusiveName">特殊 ID *</label>
            <input v-model="fields.exclusiveName" id="exclusiveName" class="input" placeholder="例如:LOVE0214" />
            <p class="small muted">将显示在票根底部 @你的专属ID</p>
          </div>
        </div>

        <!-- 字体样式:每个元素一行,左边字号,右边颜色 -->
        <div class="panel control-section">
          <h3 class="panel-title">🔤 字体样式</h3>

          <div class="style-row">
            <span class="field-label style-row-label">电影标题</span>
            <input
              v-model.number="fields.titleFontSize"
              type="range"
              min="20"
              max="60"
              class="range"
              :title="`标题字号 ${fields.titleFontSize}px`"
            />
            <span class="small muted style-row-num">{{ fields.titleFontSize }}px</span>
            <input
              id="titleColor"
              v-model="titleColor"
              type="color"
              class="color-input"
              :title="`标题颜色 ${titleColor}`"
            />
          </div>

          <div class="style-row">
            <span class="field-label style-row-label">正文字体</span>
            <input
              v-model.number="fields.textFontSize"
              type="range"
              min="12"
              max="40"
              class="range"
              :title="`正文字号 ${fields.textFontSize}px`"
            />
            <span class="small muted style-row-num">{{ fields.textFontSize }}px</span>
            <input
              id="textColor"
              v-model="textColor"
              type="color"
              class="color-input"
              :title="`正文颜色 ${textColor}`"
            />
          </div>

          <div class="row-between mt-2">
            <span class="small muted">默认取所选模板配色与字号</span>
            <button class="btn btn-ghost btn-sm" type="button" @click="resetStyle">重置默认样式</button>
          </div>
        </div>
      </aside>
    </main>

    <!-- 预览大图 -->
    <Modal :show="!!previewUrl" title="你的专属票根" @close="previewUrl = ''">
      <img v-if="previewUrl" :src="previewUrl" class="lightbox-img" alt="票根成品" />
      <div class="row mt-2">
        <button class="btn btn-ghost" @click="previewUrl = ''">关闭</button>
        <button class="btn btn-primary grow" @click="downloadPreview">💾 下载图片</button>
      </div>
      <div v-if="!auth.token" class="row mt-1" style="justify-content: center">
        <span class="small muted">想长期保存?</span>
        <a class="small text-gold-grad" style="cursor: pointer" @click="toLogin">
          登录并同步到「我的成品」→
        </a>
      </div>
      <p v-if="wechat" class="small muted mt-1" style="text-align:center">
        💡 在微信中,请长按上方图片选择「保存到手机」
      </p>
    </Modal>

    <!-- 移动端:主预览滚出视口后,左上角悬浮缩略图(点击滚回,可收起) -->
    <div
      v-if="showFloat"
      class="float-preview"
      :class="{ collapsed: floatCollapsed }"
      title="点击回到预览"
      role="button"
      tabindex="0"
      aria-label="回到票根预览"
      @click="onFloatClick"
      @keydown.enter="scrollToMainPreview"
      @contextmenu="onFloatContextMenu"
      @pointerdown="onFloatPointerDown"
      @pointermove="onFloatPointerMove"
      @pointerup="onFloatPointerUp"
      @pointercancel="floatPress = null"
    >
      <canvas v-if="!floatCollapsed" ref="floatCanvasRef" :width="FLOAT_CANVAS_W" :height="FLOAT_CANVAS_H"></canvas>
      <span v-else class="float-mini">🎬 预览</span>
      <button class="float-toggle" type="button" :aria-expanded="!floatCollapsed" @click.stop="toggleFloatCollapse">
        {{ floatCollapsed ? '▸' : '▾' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* 字体样式区块:一行装下「名称 + 字号滑杆 + 数值 + 颜色」,窄屏自动换行 */
.style-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.style-row + .style-row {
  margin-top: 14px;
}

.style-row-label {
  width: 62px;
}

.style-row-num {
  width: 44px;
  text-align: right;
}

/* 移动端悬浮预览:左上角缩略图,点击滚回主预览 */
.float-preview {
  position: fixed;
  left: 12px;
  /* 顶栏 64px 且 sticky(z-index 40),缩略图贴其下方并让出层级 */
  top: 76px;
  z-index: 30;
  box-sizing: border-box;
  width: var(--float-w, 180px);
  padding: 5px;
  border-radius: 14px;
  border: 1px solid rgba(212, 175, 55, 0.45);
  background: rgba(11, 10, 15, 0.72);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55);
  cursor: pointer;
  animation: float-in 0.18s ease-out;
}

.float-preview canvas {
  display: block;
  width: 100%;
  /* 锁定 1:2 票根比例,避免卡片 padding 把比例带偏 */
  aspect-ratio: 1 / 2;
  height: auto;
  border-radius: 7px;
  background: #000;
}

/* 收起态:只剩一个小药丸,不再遮挡表单 */
.float-preview.collapsed {
  width: auto;
  padding: 0;
  border-radius: 999px;
}

.float-mini {
  display: block;
  padding: 8px 30px 8px 12px;
  font-size: 12px;
  line-height: 1;
  color: var(--gold-2);
  white-space: nowrap;
}

/* 展开/收起开关 */
.float-toggle {
  position: absolute;
  top: 5px;
  right: 5px;
  z-index: 1;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 50%;
  border: 1px solid rgba(212, 175, 55, 0.5);
  background: rgba(11, 10, 15, 0.82);
  color: var(--gold-2);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
}

.float-toggle:hover {
  background: rgba(212, 175, 55, 0.22);
  color: #fff;
}

.float-preview.collapsed .float-toggle {
  top: 50%;
  right: 4px;
  transform: translateY(-50%);
}

@keyframes float-in {
  from {
    opacity: 0;
    transform: translateY(-6px) scale(0.96);
  }
}

@media (max-width: 760px) {
  .float-preview {
    --float-w: 170px;
    left: 10px;
    top: 72px;
  }
}

@media (max-width: 380px) {
  .float-preview {
    --float-w: 150px;
    left: 8px;
  }
}

@media (max-width: 480px) {
  .style-row-label {
    width: 100%;
  }
}
</style>

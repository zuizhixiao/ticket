import { api, downloadImage } from '../../utils/api'
import { saveToAlbum, toast } from '../../utils/media'
import { getToken } from '../../utils/storage'
import type { ProductImage } from '../../types'

Page({
  data: {
    loggedIn: false,
    loading: true,
    products: [] as ProductImage[],
    previewUrl: '',
    previewId: 0
  },

  onShow() {
    const loggedIn = !!getToken()
    this.setData({ loggedIn })
    if (loggedIn) void this.loadProducts()
    else this.setData({ loading: false, products: [] })
  },

  async loadProducts() {
    this.setData({ loading: true })
    try {
      const result = await api.products()
      this.setData({ products: result.list, loading: false })
    } catch (error) {
      this.setData({ loading: false })
      if (!getToken()) this.setData({ loggedIn: false })
      else toast(error instanceof Error ? error.message : '成品加载失败', 'error')
    }
  },

  onPreview(event: { currentTarget: { dataset: { id?: number | string } } }) {
    const id = Number(event.currentTarget.dataset.id)
    const product = this.data.products.find((item) => item.id === id)
    if (product) this.setData({ previewUrl: product.url, previewId: product.id })
  },

  closePreview() {
    this.setData({ previewUrl: '', previewId: 0 })
  },

  noop() {},

  async savePreview() {
    if (!this.data.previewUrl) return
    toast('正在保存')
    try {
      const filePath = await downloadImage(this.data.previewUrl)
      await saveToAlbum(filePath)
      toast('已保存到相册', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
    }
  },

  deleteProduct(event: { currentTarget: { dataset: { id?: number | string } } }) {
    const id = Number(event.currentTarget.dataset.id)
    if (!id) return
    tt.showModal({
      title: '删除成品',
      content: '删除后不可恢复，确定继续吗？',
      confirmText: '删除',
      success: (result) => {
        if ((result as { confirm?: boolean }).confirm) void this.confirmDelete(id)
      }
    })
  },

  async confirmDelete(id: number) {
    try {
      await api.deleteProduct(id)
      this.setData({
        products: this.data.products.filter((item) => item.id !== id),
        previewUrl: this.data.previewId === id ? '' : this.data.previewUrl,
        previewId: this.data.previewId === id ? 0 : this.data.previewId
      })
      toast('已删除', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    }
  },

  goLogin() {
    tt.reLaunch({ url: '/pages/profile/index' })
  },

  goHome() {
    tt.reLaunch({ url: '/pages/index/index' })
  },

  goProducts() {},

  goProfile() {
    tt.reLaunch({ url: '/pages/profile/index' })
  }
})

import { api } from '../../utils/api'
import { toast } from '../../utils/media'
import { clearAuth, getToken, getUser, setAuth } from '../../utils/storage'
import type { LoginResult, User } from '../../types'

Page({
  data: {
    token: '',
    user: null as User | null,
    nickname: '',
    password: '',
    loggingIn: false
  },

  onShow() {
    const token = getToken()
    this.setData({ token, user: getUser() })
    if (token) void this.refreshUser()
  },

  async refreshUser() {
    try {
      const user = await api.me()
      this.setData({ user })
      tt.setStorageSync('ticket_user', JSON.stringify(user))
    } catch {
      if (!getToken()) this.setData({ token: '', user: null })
    }
  },

  loginWithDouyin() {
    if (this.data.loggingIn) return
    this.setData({ loggingIn: true })
    tt.login({
      force: true,
      success: (result) => {
        if (!result.code) {
          this.setData({ loggingIn: false })
          toast('请先登录抖音账号', 'error')
          return
        }
        void this.finishDouyinLogin(result.code)
      },
      fail: () => {
        this.setData({ loggingIn: false })
        toast('抖音登录已取消或不可用', 'error')
      }
    })
  },

  async finishDouyinLogin(code: string) {
    try {
      const result = await api.douyinLogin(code)
      this.applyLogin(result)
    } catch (error) {
      toast(error instanceof Error ? error.message : '抖音登录失败', 'error')
    } finally {
      this.setData({ loggingIn: false })
    }
  },

  onNicknameInput(event: { detail: { value?: string } }) {
    this.setData({ nickname: event.detail.value || '' })
  },

  onPasswordInput(event: { detail: { value?: string } }) {
    this.setData({ password: event.detail.value || '' })
  },

  async accountLogin() {
    if (this.data.loggingIn) return
    if (!this.data.nickname.trim() || !this.data.password) {
      toast('请输入昵称和密码', 'error')
      return
    }
    this.setData({ loggingIn: true })
    try {
      const result = await api.accountLogin(this.data.nickname.trim(), this.data.password)
      this.applyLogin(result)
    } catch (error) {
      toast(error instanceof Error ? error.message : '登录失败', 'error')
    } finally {
      this.setData({ loggingIn: false })
    }
  },

  applyLogin(result: LoginResult) {
    setAuth(result)
    this.setData({
      token: result.token,
      user: result.user,
      nickname: '',
      password: ''
    })
    toast(result.isNew ? '账号已创建' : '登录成功', 'success')
  },

  logout() {
    tt.showModal({
      title: '退出登录',
      content: '确定退出当前账号吗？',
      success: (result) => {
        if (!(result as { confirm?: boolean }).confirm) return
        clearAuth()
        this.setData({ token: '', user: null })
        toast('已退出登录')
      }
    })
  },

  goHome() {
    tt.reLaunch({ url: '/pages/index/index' })
  },

  goProducts() {
    tt.reLaunch({ url: '/pages/products/index' })
  },

  goProfile() {}
})

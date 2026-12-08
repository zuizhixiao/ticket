import { api } from '../../utils/api'
import { toast } from '../../utils/media'
import { clearAuth, getToken, getUser, setAuth } from '../../utils/storage'
import type { LoginResult, User } from '../../types'

interface DouyinProfile {
  nickname: string
  avatar: string
}

Page({
  data: {
    token: '',
    user: null as User | null,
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
    void getUserProfile()
      .then((profile) => this.loginWithDouyinCode(profile))
      .catch((error) => {
        this.setData({ loggingIn: false })
        toast(error instanceof Error ? error.message : '获取抖音资料失败', 'error')
      })
  },

  loginWithDouyinCode(profile: DouyinProfile) {
    tt.login({
      force: true,
      success: (result) => {
        if (!result.code) {
          this.setData({ loggingIn: false })
          toast('请先登录抖音账号', 'error')
          return
        }
        void this.finishDouyinLogin(result.code, profile)
      },
      fail: () => {
        this.setData({ loggingIn: false })
        toast('抖音登录已取消或不可用', 'error')
      }
    })
  },

  async finishDouyinLogin(code: string, profile: DouyinProfile) {
    try {
      const result = await api.douyinLogin(code, profile.nickname, profile.avatar)
      this.applyLogin(result)
    } catch (error) {
      toast(error instanceof Error ? error.message : '抖音登录失败', 'error')
    } finally {
      this.setData({ loggingIn: false })
    }
  },

  applyLogin(result: LoginResult) {
    setAuth(result)
    this.setData({
      token: result.token,
      user: result.user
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

function getUserProfile(): Promise<DouyinProfile> {
  return new Promise<DouyinProfile>((resolve, reject) => {
    tt.getUserProfile({
      success(result) {
        const nickname = result.userInfo.nickName.trim()
        if (!nickname) {
          reject(new Error('未获取到抖音昵称，请重新授权'))
          return
        }
        resolve({
          nickname,
          avatar: result.userInfo.avatarUrl
        })
      },
      fail(error) {
        if (/privacy agreement|privacy scope|APIScopeError/i.test(error.errMsg || '')) {
          reject(new Error('请先在抖音开放平台声明用户资料隐私权限'))
          return
        }
        reject(new Error('未授权抖音昵称和头像，登录已取消'))
      }
    })
  })
}

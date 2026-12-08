import { API_BASE } from '../config'
import type { LoginResult, Paged, ProductImage, TicketTemplate, UploadResult } from '../types'
import { clearAuth, getToken } from './storage'

interface ApiEnvelope<T> {
  code: number
  message: string
  data: T
}

function parseBody<T>(raw: object | string | ArrayBuffer): ApiEnvelope<T> {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      throw new Error('服务返回格式错误')
    }
  }
  const body = value as ApiEnvelope<T>
  if (!body || typeof body.code !== 'number') {
    throw new Error('服务返回格式错误')
  }
  return body
}

function request<T>(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
  data?: object
): Promise<T> {
  const token = getToken()
  return new Promise<T>((resolve, reject) => {
    tt.request({
      url: API_BASE + '/api' + path,
      method,
      data,
      header: token ? { Authorization: 'Bearer ' + token } : {},
      success(response) {
        try {
          const body = parseBody<T>(response.data)
          if (response.statusCode === 401) clearAuth()
          if (response.statusCode < 200 || response.statusCode >= 300 || body.code !== 0) {
            reject(new Error(body.message || '请求失败'))
            return
          }
          resolve(body.data)
        } catch (error) {
          reject(error)
        }
      },
      fail(error) {
        reject(new Error(error.errMsg || '网络连接失败'))
      }
    })
  })
}

export const api = {
  templates(): Promise<{ list: TicketTemplate[]; total: number }> {
    return request('/templates')
  },

  douyinLogin(code: string): Promise<LoginResult> {
    return request('/douyin/login', 'POST', { code })
  },

  accountLogin(nickname: string, password: string): Promise<LoginResult> {
    return request('/auth/login', 'POST', { nickname, password })
  },

  me(): Promise<LoginResult['user']> {
    return request('/auth/me')
  },

  products(page = 1, size = 20): Promise<Paged<ProductImage>> {
    return request(`/user/products?page=${page}&size=${size}`)
  },

  deleteProduct(id: number): Promise<null> {
    return request(`/user/products/${id}`, 'DELETE')
  }
}

export function uploadImage(filePath: string, type: 'poster' | 'product'): Promise<UploadResult> {
  const token = getToken()
  return new Promise<UploadResult>((resolve, reject) => {
    tt.uploadFile({
      url: API_BASE + '/api/uploads',
      filePath,
      name: 'file',
      formData: { type },
      header: token ? { Authorization: 'Bearer ' + token } : {},
      success(response) {
        try {
          const body = parseBody<UploadResult>(response.data)
          if (response.statusCode === 401) clearAuth()
          if (response.statusCode < 200 || response.statusCode >= 300 || body.code !== 0) {
            reject(new Error(body.message || '上传失败'))
            return
          }
          resolve(body.data)
        } catch (error) {
          reject(error)
        }
      },
      fail(error) {
        reject(new Error(error.errMsg || '上传失败'))
      }
    })
  })
}

export function downloadImage(url: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    tt.downloadFile({
      url,
      success(response) {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error('图片下载失败'))
          return
        }
        resolve(response.tempFilePath)
      },
      fail(error) {
        reject(new Error(error.errMsg || '图片下载失败'))
      }
    })
  })
}

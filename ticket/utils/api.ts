import { API_BASE } from '../config'
import type {
  LoginResult,
  Paged,
  ProductImage,
  TextCheckResult,
  TicketTemplate,
  UploadResult
} from '../types'
import { clearAuth, getToken } from './storage'

interface ApiEnvelope<T> {
  code: number
  message: string
  data: T
}

class ApiFormatError extends Error {
  constructor() {
    super('服务返回格式错误')
  }
}

function parseBody<T>(raw: object | string | ArrayBuffer): ApiEnvelope<T> {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      throw new ApiFormatError()
    }
  }
  const body = value as ApiEnvelope<T>
  if (!body || typeof body.code !== 'number') {
    throw new ApiFormatError()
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

  checkText(fields: Record<string, string>): Promise<TextCheckResult> {
    return request('/content/text/check', 'POST', { fields })
  },

  douyinLogin(code: string, nickname: string, avatar: string): Promise<LoginResult> {
    return request('/douyin/login', 'POST', { code, nickname, avatar })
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

export async function uploadImage(
  filePath: string,
  type: 'poster' | 'product'
): Promise<UploadResult> {
  try {
    return await uploadMultipart(filePath, type)
  } catch (error) {
    if (!(error instanceof ApiFormatError)) throw error
    return uploadBase64(filePath, type)
  }
}

function uploadMultipart(
  filePath: string,
  type: 'poster' | 'product'
): Promise<UploadResult> {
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

function uploadBase64(
  filePath: string,
  type: 'poster' | 'product'
): Promise<UploadResult> {
  return new Promise<UploadResult>((resolve, reject) => {
    tt.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success(file) {
        const token = getToken()
        tt.request({
          url: API_BASE + '/api/uploads/base64',
          method: 'POST',
          data: {
            type,
            filename: filePath.split(/[\\/]/).pop() || type,
            data: file.data
          },
          header: {
            'content-type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {})
          },
          success(response) {
            try {
              const body = parseBody<UploadResult>(response.data)
              if (response.statusCode === 401) clearAuth()
              if (
                response.statusCode < 200 ||
                response.statusCode >= 300 ||
                body.code !== 0
              ) {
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
      },
      fail(error) {
        reject(new Error(error.errMsg || '读取图片失败'))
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

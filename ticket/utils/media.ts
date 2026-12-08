export function choosePoster(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const chooseMedia = tt.chooseMedia as typeof tt.chooseMedia | undefined
    if (typeof chooseMedia !== 'function') {
      chooseImageFallback(resolve, reject)
      return
    }

    chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album'],
      sizeType: ['compressed'],
      success(result) {
        const file = result.tempFiles[0]
        if (!file) {
          chooseImageFallback(resolve, reject)
          return
        }
        resolve(file.tempFilePath)
      },
      fail(error) {
        if (error.errMsg?.includes('cancel')) {
          reject(new Error('cancel'))
          return
        }
        if (/privacy agreement|privacy scope|APIScopeError/i.test(error.errMsg || '')) {
          reject(new Error('请先在抖音开放平台隐私协议中声明相册权限'))
          return
        }
        console.warn('chooseMedia failed, fallback to chooseImage:', error.errMsg)
        chooseImageFallback(resolve, reject)
      }
    })
  })
}

interface LegacyChooseResult {
  tempFilePaths?: string[]
  tempFiles?: { path?: string }[]
}

function chooseImageFallback(
  resolve: (path: string) => void,
  reject: (reason: Error) => void
): void {
  const chooseImage = (
    tt as unknown as {
      chooseImage?: (options: {
        count: number
        sizeType: string[]
        sourceType: string[]
        success: (result: LegacyChooseResult) => void
        fail: (error: { errMsg?: string }) => void
      }) => void
    }
  ).chooseImage
  if (typeof chooseImage !== 'function') {
    reject(new Error('当前版本不支持选择相册图片'))
    return
  }

  chooseImage({
    count: 1,
    sizeType: ['compressed'],
    sourceType: ['album'],
    success(result) {
      const path = result.tempFilePaths?.[0] || result.tempFiles?.[0]?.path
      if (path) resolve(path)
      else reject(new Error('未读取到图片文件'))
    },
    fail(error) {
      const message = error.errMsg || '选择图片失败'
      if (message.includes('cancel')) {
        reject(new Error('cancel'))
        return
      }
      if (/auth|authorize|permission|deny/i.test(message)) {
        reject(new Error('未获得相册权限，请在小程序设置中开启'))
        return
      }
      if (/privacy agreement|privacy scope|APIScopeError/i.test(message)) {
        reject(new Error('请先在抖音开放平台隐私协议中声明相册权限'))
        return
      }
      reject(new Error(message))
    }
  })
}

export function saveToAlbum(filePath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tt.saveImageToPhotosAlbum({
      filePath,
      success() {
        resolve()
      },
      fail(error) {
        reject(new Error(error.errMsg || '保存到相册失败'))
      }
    })
  })
}

export function toast(title: string, icon: 'success' | 'error' | 'none' = 'none'): void {
  tt.showToast({ title, icon: icon === 'error' ? 'fail' : icon, duration: 2200 })
}

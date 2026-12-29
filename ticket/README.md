# 抖音原生小程序

该目录使用抖音原生 TTML / TTSS / TypeScript,不依赖 Vue 或浏览器 DOM。

## 页面

- `pages/index/index`:票根编辑器、模板、海报、文字样式、Canvas 预览、保存相册和云端成品。
- `pages/products/index`:登录后查看、预览、保存和删除我的成品。
- `pages/profile/index`:抖音一键登录、已有账号登录、退出登录。

## 运行环境

当前 `config.ts` 使用线上服务 `https://tk.6612138.xyz`。开发阶段 `urlCheck=false`，避免开发者工具重启后恢复域名校验导致模板图片无法加载。

如需临时本地调试，可改为 `http://localhost:8081` 并关闭 `urlCheck`。

1. 启动 Go 后端:

```powershell
$env:SERVER_PORT='8081'
$env:MYSQL_DRIVER='sqlite'
$env:MYSQL_PATH='./data.db'
$env:STORAGE_TYPE='mos'
$env:STORAGE_ENDPOINT='127.0.0.1:9000'
$env:STORAGE_BUCKET='preview'
$env:STORAGE_ACCESS_KEY_ID='preview'
$env:STORAGE_ACCESS_KEY_SECRET='preview'
go run ./cmd/server
```

2. 在抖音开发者工具导入 `D:\project\node\ticket\ticket`。
3. 线上环境的 API 地址统一在 `config.ts` 修改。
4. 使用 `npx -y -p typescript tsc --noEmit -p tsconfig.json` 检查 TypeScript。

## 抖音登录

后端配置以下环境变量后,个人中心可直接使用 `tt.login` 一键登录:

```powershell
$env:DOUYIN_APP_ID='tt...'
$env:DOUYIN_APP_SECRET='...'
```

AppSecret 只能保存在服务端。已有 Web 账号仍可使用昵称和密码登录。

抖音登录必须先取得用户授权的昵称；用户拒绝或资料获取失败时会终止登录，不再生成默认昵称。

## 发布前检查

- 将 `config.ts` 的 `API_BASE` 改为已备案 HTTPS 域名。
- 将 `project.config.json` 的 `urlCheck` 恢复为 `true`。
- 在抖音开放平台的小程序隐私协议中声明“相册（选择图片/保存图片）”和“用户资料”，覆盖 `tt.chooseMedia`、`tt.chooseImage`、`tt.saveImageToPhotosAlbum` 和 `tt.getUserProfile`。
- 隐私用途说明可写为：“用于选择用户提供的电影海报作为票根素材，以及保存用户主动生成的票根图片到相册。”
- 在抖音开发者平台添加 `https://tk.6612138.xyz` 为 request、uploadFile 合法域名。模板图片经同域 `/api/templates/:id/image` 获取，不再需要单独放行模板源站。
- 对象存储图片使用其他域名时也必须加入 downloadFile 合法域名。
- 部署包含 `/api/douyin/login` 的最新 Go 后端，并配置 `DOUYIN_APP_ID`、`DOUYIN_APP_SECRET`。
- 替换 `project.config.json` 中的 AppID 为正式小程序 AppID。
- 配置隐私政策、用户协议、相册授权说明和账号注销能力。
- 海报与成品图片必须先通过服务端图片安全检测，风险图片不得挂载到页面状态；票面文字必须先通过风险词和平台文本检测，风险内容不得进入 Canvas 预览。
- 在真机验证 Canvas 导出、相册授权拒绝、低端机内存和弱网上传。

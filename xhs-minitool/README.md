# 塔罗显化之旅 · 小红书小工具包

这是现有 Cloudflare Worker 站点的离线副本，只服务小红书小工具上传。线上站点 `worker/`、`public/`、`functions/` 保持原样。

## 构建

```bash
node xhs-minitool/build.mjs
```

产物：

- `xhs-minitool/dist/`：待压缩的静态目录，根上就是 `index.html`
- `xhs-minitool/tarot-xhs-minitool.zip`：上传用压缩包

构建脚本会从 `public/assets` 读取牌面和背景，缩小并重新压缩 JPEG。不打包背景音乐，也不打包霞鹜文楷的全套子集，界面改用系统中文字体。标题仍使用包内很小的 Cinzel / 中文标题字体。

## 和现网站点的差别

- 不请求 `/api/reading`，包内没有 API key，也没有 DeepSeek / OpenAI 地址。
- 在小红书容器里，解读走 `window.xhs.AI.createModel('deepseek-v4-flash').generateText()`。人设和 JSON 提示词与线上 Worker 相同。
- `window.xhs.AI` 不存在，或返回 `AI_NOT_ALLOWED`、`AI_QUOTA_EXCEEDED`、`AI_CONTENT_BLOCKED` 以及其他错误时，自动改用原来的牌义模板，并给出中文说明。
- 抽牌后可以继续追问。页面自己保存 `messages`，并按 40 条、12000 字符、`max_output_tokens` ≤ 2048 裁剪。支持容器 Storage（客户端 9.46+）时会写入 `tarot-xhs-thread`。
- 保存图片：容器内 `writeTempFile` 后再 `saveImageToPhotosAlbum`。没有小红书容器时，浏览器直接下载 PNG。
- 分享：容器内调用 `miniTool.share`；否则展示可长按复制的文字。

## 上传前需要你自己做的事

1. 若要使用 AI，把小工具的 appId 提交给平台加白。未加白时会收到 `AI_NOT_ALLOWED`，页面会退回牌义模板。
2. 在创服平台上传页复制**当前**改写口令，再校验这一份 zip。不要沿用旧口令。
3. 先在创服平台模拟器走完首页、抽牌、解读、追问、保存图片。
4. 再用 Android 真机和 iOS 真机扫码，验证同一份 zip。

本环境不能登录创服平台，也没有在真机上跑过。浏览器里的页面只用于确认静态流程，不能代替模拟器和真机。

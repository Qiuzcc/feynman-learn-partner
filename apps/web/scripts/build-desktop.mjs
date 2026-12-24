// 在 Windows 和 macOS 上都让 Vite 在读取配置前获得桌面构建标记。
process.env.DESKTOP_BUILD = '1'
const { build } = await import('vite')
await build()

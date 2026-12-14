// Vite 绑定在 127.0.0.1:3000，从终端直接点开该地址时 Origin 与 localhost 不同，
// 两种写法都要放行，否则浏览器会以 CORS 失败报 Fail to fetch。
const DEFAULT_CORS_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000']

export function resolveCorsOrigins(raw: string | undefined): string[] {
  const origins = (raw ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
  return origins.length > 0 ? origins : DEFAULT_CORS_ORIGINS
}

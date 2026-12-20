import { readFile } from 'node:fs/promises'
import type { OpenAPIHono } from '@hono/zod-openapi'
import type { Context } from 'hono'

export function buildDocument(app: OpenAPIHono<{}>) {
  return app.getOpenAPI31Document({
    openapi: '3.1.0',
    info: {
      title: '费曼学习伙伴 API',
      version: '1.0.0',
      description:
        '本地开发专用。写操作会改变数据，模型调用可能收费。先在同一主机的 Web 端登录，使用 GET /identity 返回的 userId 填写 X-Expected-User-Id。修改设置还需带双引号的 If-Match 版本。',
    },
    servers: [{ url: '/' }],
  })
}

const page = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>费曼学习伙伴 API</title></head><body>
<div id="reference"></div><script src="/docs/scalar.js"></script>
<script>Scalar.createApiReference('#reference',{url:'/openapi.json',withDefaultFonts:false,telemetry:false,persistAuth:false,agent:{disabled:true},showDeveloperTools:'never',hideOpenInAiLinks:true,defaultOpenAllTags:true})</script>
</body></html>`

export function mountApiDocs(app: OpenAPIHono<{}>, baseURL: string) {
  const host = new URL(baseURL).host
  let document: ReturnType<typeof buildDocument> | undefined
  function serve(
    path: string,
    render: (c: Context) => Response | Promise<Response>,
  ) {
    app.get(path, async c => {
      c.header('Cache-Control', 'no-store')
      if (
        c.req.header('host') !== host ||
        c.req.header('upgrade') ||
        new URL(c.req.url).pathname !== path
      )
        return c.body(null, 404)
      try {
        return await render(c)
      } catch {
        return c.json({ error: 'Documentation unavailable' }, 500)
      }
    })
  }
  serve('/docs', c => {
    c.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'",
    )
    return c.html(page)
  })
  serve('/docs/scalar.js', async c => {
    const code = await readFile(
      new URL(
        '../node_modules/@scalar/api-reference/dist/browser/standalone.js',
        import.meta.url,
      ),
      'utf8',
    )
    return c.body(code, 200, {
      'content-type': 'text/javascript; charset=utf-8',
    })
  })
  serve('/openapi.json', c => c.json((document ??= buildDocument(app))))
}

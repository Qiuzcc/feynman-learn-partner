import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { once } from 'node:events'
import { Mastra } from '@mastra/core/mastra'
import { registerApiRoute } from '@mastra/core/server'
import { MastraServer } from '@mastra/hono'
import { createAuth, type AuthOptions } from './auth'

export async function startServer(options: AuthOptions) {
  const app = new Hono()
  const auth = createAuth(options)
  app.use('*',cors({origin:options.origins,credentials:true}))
  const allowed = new Set(['GET /auth/get-session','GET /auth/list-sessions','POST /auth/sign-up/email','POST /auth/sign-in/email','POST /auth/sign-out','POST /auth/revoke-session','POST /auth/revoke-other-sessions','POST /auth/update-user','POST /auth/change-password'])
  app.use('*', async (c,next)=>allowed.has(`${c.req.method} ${c.req.path}`) ? next() : c.notFound())
  const apiRoutes = (['GET','POST'] as const).map(method=>registerApiRoute('/auth/*',{
    method,handler:c=>auth.handler(c.req.raw),
  }))
  const mastra = new Mastra({server:{apiRoutes},logger:false})
  await new MastraServer({app,mastra}).init()
  const server = serve({fetch:app.fetch,hostname:'127.0.0.1',port:Number(new URL(options.baseURL).port)})
  await once(server,'listening')
  return {url: options.baseURL, async close(){
    await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
  }}
}

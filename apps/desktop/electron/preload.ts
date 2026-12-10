import { contextBridge } from 'electron'

const MASTRA_URL_FLAG = '--mastra-url='

const injectedUrl = process.argv
  .find(argument => argument.startsWith(MASTRA_URL_FLAG))
  ?.slice(MASTRA_URL_FLAG.length)

if (injectedUrl !== undefined && injectedUrl.trim() !== '') {
  contextBridge.exposeInMainWorld('__DESKTOP_CONFIG__', {
    mastraUrl: injectedUrl,
  })
}

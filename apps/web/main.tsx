import { createRoot } from 'react-dom/client'

import '@fontsource-variable/geist'
import './globals.css'
import { App } from './app'

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')

// 不包 StrictMode：runtime 注册与草稿会话创建依赖 effect 只跑一次。
createRoot(container).render(<App />)

import { createRoot } from 'react-dom/client'

import '@fontsource-variable/geist'
import './globals.css'
import { App } from './app/app'

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')

// 不包 StrictMode：与生产行为对齐（StrictMode 在 prod 是 no-op）。
// 已知债务：部分 effect 非幂等，Next dev 曾默认双调用；开启前需先修。
createRoot(container).render(<App />)

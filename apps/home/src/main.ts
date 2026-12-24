import { mountDemo } from './demo'
const dispose = mountDemo(document.querySelector<HTMLElement>('#demo')!)
if (import.meta.hot) import.meta.hot.dispose(dispose)

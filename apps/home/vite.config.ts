import { defineConfig } from 'vite'
import { release, renderRelease } from './src/release.ts'
export default defineConfig({
  base: '/home/',
  envDir: false,
  plugins: [
    {
      name: 'home-release',
      transformIndexHtml(html) {
        return html.replace('<!--release-->', () => renderRelease(release))
      },
    },
  ],
})

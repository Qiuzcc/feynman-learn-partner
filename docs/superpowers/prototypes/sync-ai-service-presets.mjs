// Node 22.18+ 可直接加载仅包含可擦除类型的 TS。保留单文件 HTML，便于本地演示。
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
const agent=createRequire(new URL('../../../apps/agent/package.json',import.meta.url))
agent('tsx/cjs')
const {PROVIDER_PRESETS}=agent('./src/services/settings/provider-presets.ts')
const {AI_SERVICE_MODEL_PRESETS}=agent('./src/services/settings/ai-service-model-presets.ts')

const providers = [
  ...AI_SERVICE_MODEL_PRESETS,
  ...PROVIDER_PRESETS.filter(provider => provider.enabled && !AI_SERVICE_MODEL_PRESETS.some(p=>p.id===provider.id)),
].map(({ id, displayName, models }) => ({
  id,
  displayName,
  models: models.map(({ id, displayName, family }) => ({
    id,
    displayName,
    family,
  })),
}))

function checkIds(items, scope) {
  const seen = new Set()
  for (const { id, displayName } of items) {
    if (!id.trim() || !displayName.trim() || seen.has(id))
      throw new Error(scope + ' 有空字段或重复 ID ' + id)
    seen.add(id)
  }
}
checkIds(providers, '供应商')
for (const provider of providers)
  checkIds(provider.models, provider.displayName)

const file = new URL('./2026-12-21-quick-setup.html', import.meta.url)
const html = await readFile(file, 'utf8')
const data = JSON.stringify(providers).replaceAll('<', '\\u003c')
const block =
  /(<script type="application\/json" id="modelPresets">)[\s\S]*?(<\/script>)/
if (!block.test(html)) throw new Error('找不到模型预置数据块')
const next = html.replace(block, (_, start, end) => start + data + end)
if (next !== html) {
  if (process.argv.includes('--check'))
    throw new Error(
      '模型预置已变化，请运行 node docs/superpowers/prototypes/sync-ai-service-presets.mjs',
    )
  await writeFile(file, next)
}

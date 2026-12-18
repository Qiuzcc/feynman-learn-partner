import { it } from 'vitest'
import { checkDependencies } from './dependency-graph'

it('Web 生产源码保持单向依赖', () => {
  const violations = checkDependencies(process.cwd())
  if (violations.length) throw new Error('\n' + violations.join('\n'))
})

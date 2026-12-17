import test from 'node:test'
import { probeEntry } from '../../helpers/entry-probe'

test('源码启动配置、注册开关与重启登录', () => probeEntry('source'))

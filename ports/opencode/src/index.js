import {Plugin} from '@opencode/plugin'
import {HQ} from './rpc.js'
import {setupNative} from './native.mjs'
export default Plugin.define({
 id:'agentic-workflow-hq-opencode',
 setup:ctx=>setupNative(ctx,HQ)
})

import {Rpc} from '@opencode/plugin/rpc'
const fields={available:{type:'boolean'},cards:{type:'integer'},review:{type:'integer'},done:{type:'integer'},recording:{type:'boolean'}}
export const HQ=Rpc.define({
 id:'agentic-workflow-hq-opencode',
 methods:{status:{input:{type:'object',additionalProperties:false},output:{type:'object',properties:fields,required:Object.keys(fields),additionalProperties:false}}},
 events:{}
})

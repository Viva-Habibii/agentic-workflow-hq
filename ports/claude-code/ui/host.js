// This companion is not a Hermes or Claude RPC shim. Its only scope is its own authenticated owner window.
const fixed=value=>({get:()=>value,listen:()=>()=>{}});
export const host=Object.freeze({state:{gatewayProfile:fixed('default'),connectionId:fixed(null),focusedSessionOwner:fixed({profile:'default',connectionId:'local'})}});

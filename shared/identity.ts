import {sha256} from "@noble/hashes/sha256"
import {bytesToHex} from "@noble/hashes/utils"
/** Navigation equality is deliberately stricter than the displayed source label. */
export function canonical(raw:string){
 const u=new URL(raw)
 if(!["http:","https:","file:"].includes(u.protocol)||u.username||u.password)throw Error("Use an HTTP(S) URL without credentials.")
 if(u.protocol!=="file:" && u.pathname.endsWith("/")&&!u.pathname.endsWith("//"))u.pathname=u.pathname.slice(0,-1)||"/"
 return u.href
}
export async function routeKey(raw:string){
 const href=canonical(raw)
 return bytesToHex(sha256(href))
}
export function loopback(value:string){
 try{
 const u=new URL(value)
 if(u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname)&&!u.username&&!u.password&&u.href===u.origin+"/")return u.origin
 }catch{}
 return ""
}
type Size={width:number;height:number}
export function validateViews(doc:any, expected:Size[], key:string, source:string, requestId?:string){
 const parts=doc.variants??[{meta:doc.meta,viewport:doc.meta?.viewport}]
 if(!Array.isArray(parts)||!parts.length||parts.length!==expected.length)throw Error("Wrong viewport count. Capture the requested sizes in order.")
 const ids=new Set()
 for(const [i,part] of parts.entries()){
   const m=part?.meta, v=m?.viewport, w=expected[i]
   if(!m||m.sourceUrl!==source||m.routeKey!==key)throw Error("Wrong website or route. Open and pair the exact page including query and hash.")
   if(requestId && (m.requestId!==requestId||doc.meta?.requestId!==requestId))throw Error("Wrong capture request.")
   if(!m.captureId||ids.has(m.captureId))throw Error("Duplicate or missing viewport identity.")
   ids.add(m.captureId)
   if(!v||!(v.width>0&&v.height>0)||part.viewport?.width!==v.width||part.viewport?.height!==v.height||
     (w.width>0&&(v.width!==w.width||v.height!==w.height))||
     (requestId && (m.requested?.width!==w.width||m.requested?.height!==w.height||!["live-tab","live-iframe"].includes(m.captureType)))||m.captureType==="static")
       throw Error("Wrong viewport or approximation. Expected "+w.width+" × "+w.height+", received "+v?.width+" × "+v?.height+".")
 }
 if(doc.meta?.sourceUrl!==source||doc.meta?.routeKey!==key)throw Error("Wrong website captured.")
}

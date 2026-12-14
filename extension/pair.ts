import {sanitizeSourceUrl} from "../shared/schema"
const tabId=Number(location.hash.slice(1))
const input=document.querySelector<HTMLInputElement>("#token")!
const info=document.querySelector<HTMLElement>("[role=status]")!
const msg=(type:string,fields={})=>chrome.runtime.sendMessage({type,tabId,...fields})
async function refresh(){
 const res=await msg("pair-status")
 document.querySelector("#page")!.textContent="v"+chrome.runtime.getManifest().version+" · "+sanitizeSourceUrl(res.url||"")
 info.textContent=res.status
}
void refresh()
document.querySelector("form")!.onsubmit=async e=>{
 e.preventDefault()
 const token=input.value.trim()
 input.value=""
 info.textContent="Checking bridge and tab…"
 const res=await msg("pair-bridge",{token,bridgeUrl:document.querySelector<HTMLInputElement>("#url")!.value})
 info.textContent=res.status
}
document.querySelector("#disconnect")!.addEventListener("click",async()=>{info.textContent=(await msg("unpair-bridge")).status})

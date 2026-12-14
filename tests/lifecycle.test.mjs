import {test} from "node:test"
import assert from "node:assert/strict"
import {chromium} from "playwright"
import {args,pair} from "./toolbar.mjs"
import {startAcceptanceApp} from "../scripts/acceptance.mjs"
import {startBridge} from "../scripts/bridge.mjs"
import {setTimeout as pause} from "node:timers/promises"
async function until(fn){
 for(let i=0;i<120;i++){const result=await fn();if(result)return result;await pause(100)}
 throw Error("Timed out waiting for bridge state")
}
test("paired document survives worker termination, cancels mid-capture and invalidates on SPA navigation",async t=>{
 const app=await startAcceptanceApp()
 let bridge=await startBridge({port:0})
 t.after(async()=>{await bridge.stop();await app.stop()})
 const ctx=await chromium.launchPersistentContext("",{channel:"chromium",args,viewport:null})
 t.after(()=>ctx.close())
 const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker",{timeout:12000})
 const page=ctx.pages()[0]
 await page.goto(app.url)
 const tab=await pair(ctx,sw,page,bridge)
 const headers={"X-To-Figma-Token":bridge.token,"X-Client-Id":crypto.randomUUID()}
 const api=async (path,body)=>fetch(bridge.url+"/api/"+path,{headers,method:body?"POST":"GET",body:body?JSON.stringify(body):undefined}).then(r=>r.json())
 const browser=await ctx.browser().newBrowserCDPSession()
 const target=(await browser.send("Target.getTargets")).targetInfos.find(x=>x.type==="service_worker"&&x.url===sw.url())
 assert.ok(target)
 const url=sw.url().replace("worker.js","pair.html#"+tab)
 await browser.send("Target.closeTarget",{targetId:target.targetId})
 await until(async()=>!(await browser.send("Target.getTargets")).targetInfos.some(x=>x.targetId===target.targetId))
 const popup=await ctx.newPage()
 await popup.goto(url)
 await popup.waitForFunction(()=>document.querySelector("#page")?.textContent.includes("127.0.0.1"),null,{timeout:10000})
 await popup.close()
 await page.bringToFront()
 const port=bridge.port,token=bridge.token
 await bridge.stop()
 bridge=await startBridge({port,token})
 await until(async()=>(await api("health")).activeTabs.length)
 await page.evaluate(()=>{
 const s=document.createElement("div")
 s.id="scroll-test"
 s.style.cssText="width:180px;height:64px;overflow:auto"
 s.innerHTML='<div style="height:8000px"><img loading="lazy" src="/tide.png"></div>'
 document.body.append(s)
 s.scrollTop=126
 window.scrollTo(0,40)
 window.originalOffset=scrollY
 })
 const id=(await api("jobs",{url:app.url})).requestId
 const path="jobs/"+id
 await until(async()=>(await api(path)).status==="capturing")
 await page.waitForFunction(()=>document.querySelector("#scroll-test").scrollTop!==126,null,{timeout:7000})
 await api(path+"/cancel",{})
 await page.waitForFunction(()=>document.querySelector("#scroll-test").scrollTop===126&&scrollY===window.originalOffset,null,{timeout:2200})
 assert.equal((await api(path)).status,"cancelled")
 await page.evaluate(()=>history.pushState({},"","/settings?tab=1#two"))
 await until(async()=>!(await api("health")).extensionConnected)
 const stale=await api("jobs",{url:app.url})
 await pause(1600)
 assert.equal((await api("jobs/"+stale.requestId)).status,"pending")
})

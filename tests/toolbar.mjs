import {resolve} from "node:path"
import {readFile} from "node:fs/promises"
import assert from "node:assert/strict"
export const dir=resolve(process.env.TO_FIGMA_EXTENSION_DIR || "dist/extension")
export const args=["--enable-unsafe-extension-debugging","--disable-extensions-except="+dir,"--load-extension="+dir]
export async function activate(ctx,sw,page){
 await page.bringToFront()
 const browser=await ctx.browser().newBrowserCDPSession()
 try{
 const {targetInfos}=await browser.send("Target.getTargets",{filter:[{type:"tab"}]})
 const matches=targetInfos.filter(t=>t.url===page.url())
 assert.equal(matches.length,1)
 // The toolbar action is a user gesture injected through CDP. Under a full
 // suite run the injection can miss its window, so a missing overlay retries
 // the same gesture once and then fails loudly instead of reporting a timeout
 // that hides whether the gesture or the extension was at fault.
 const trigger=()=>browser.send("Extensions.triggerAction",{id:new URL(sw.url()).hostname,targetId:matches[0].targetId})
 const overlay=page.locator("[data-to-figma-overlay]")
 await trigger()
 try{await overlay.waitFor({state:"attached",timeout:6000})}
 catch{
 await trigger()
 try{await overlay.waitFor({state:"attached",timeout:12000})}
 catch{throw Error("The toolbar action did not inject the picker into "+page.url())}
 }
 return await sw.evaluate(async url=>{
 const tabs=await chrome.tabs.query({active:true})
 const tab=tabs.find(tab=>tab.url===url)
 if(tab?.id===undefined)throw Error("Toolbar grant failed")
 return tab.id
 },page.url())
 }finally{await browser.detach()}
}
export async function pair(ctx,sw,page,bridge){
 const id=await activate(ctx,sw,page)
 const morePoint=await sw.evaluate(async tabId=>(await chrome.scripting.executeScript({target:{tabId},func:()=>{
 const root=chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"))
 const m=root.querySelector("#more-btn").getBoundingClientRect()
 return [m.x+m.width/2,m.y+m.height/2]
 }}))[0].result,id)
 await page.mouse.click(...morePoint)
 const point=await sw.evaluate(async tabId=>(await chrome.scripting.executeScript({target:{tabId},func:()=>{
 const b=chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]")).querySelector("#bridge-btn").getBoundingClientRect()
 return [b.x+b.width/2,b.y+b.height/2]
 }}))[0].result,id)
 const opened=ctx.waitForEvent("page",{timeout:8000})
 await page.mouse.click(...point)
 const popup=await opened
 await popup.locator("#url").fill(bridge.url)
 await popup.locator("#token").fill(bridge.token)
 await popup.locator("button").first().click()
 // The worker allows up to eight seconds for its loopback request. Let it
 // report the actual result before treating the handshake as failed.
 await popup.waitForFunction(()=>document.querySelector("[role=status]").textContent.startsWith("Paired."),null,{timeout:12000}).catch(async()=>{throw Error(await popup.locator("[role=status]").textContent())})
 await popup.close()
 await page.bringToFront()
 return id
}

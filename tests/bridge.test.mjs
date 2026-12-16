import test from "node:test"
import assert from "node:assert/strict"
import {startBridge} from "../scripts/bridge.mjs"
import {routeKey,validateViews,isLocalhost,classifyUrl} from "../shared/identity.ts"
import {randomUUID} from "node:crypto"
import {setTimeout as delay} from "node:timers/promises"
const url="http://localhost:3000/dashboard"
const worker=randomUUID(),other=randomUUID(),client=randomUUID()
async function setup(t,options={}){
 const b=await startBridge({port:0,...options})
 t.after(()=>b.stop())
 async function request(path,body,who=client,status=200){
 const res=await fetch(b.url+"/api/"+path,{method:body?"POST":"GET",headers:{"X-Client-Id":who,"X-To-Figma-Token":b.token},body:JSON.stringify(body)})
 const data=await res.json()
 assert.equal(res.status,status,path+" "+(data.error||""))
 return data
 }
 const job=async(target=url)=>"jobs/"+(await request("jobs",{url:target},client,201)).requestId
 const beat=async(target=url,who=worker)=>request("extension/heartbeat",{tabs:[{tabId:4,url:target,key:await routeKey(target)}]},who)
 return {request,job,beat}
}
test("route keys keep query, path, hash and drop single trailing slash",async t=>{
 const {job,request,beat}=await setup(t)
 await job()
 for(const route of ["/settings","/dashboard?tab=2","/dashboard#/settings","/dashboard//"])assert.equal((await beat("http://localhost:3000"+route)).jobs.length,0)
 assert.equal((await beat(url+"/")).jobs.length,1)
 const privateRoute=url+"?tab=2&token=sample#details"
 await job(privateRoute)
 const hb=await beat(privateRoute)
 assert.equal(hb.jobs.length,1)
 assert.ok(!JSON.stringify([hb,await request("health")]).includes("sample"))
 assert.equal((await beat(privateRoute+"-changed")).jobs.length,0)
 // URLs with credentials are rejected (400 for invalid creds, 403 for published URLs)
 await request("jobs",{url:"https://name:password@example.org/"},client,400)
})
test("atomic claims, owner-only progression, cancellation and late submission",async t=>{
 const {request:r,job,beat}=await setup(t)
 await beat();await beat(url,other)
 const path=await job()
 const results=await Promise.allSettled([worker,other].map(w=>r(path+"/claim",{},w)))
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1)
 const owner=results[0].status==="fulfilled"?worker:other, competitor=owner===worker?other:worker
 await r(path+"/claim",{},competitor,409)
 const {claim}=await r(path+"/claim",{},owner)
 assert.equal(claim,results.find(x=>x.status==="fulfilled").value.claim)
 await r(path+"/result",{claim,error:"failed"},competitor,403)
 await r(path+"/progress",{claim,status:"processing"},owner,409)
 await r(path+"/progress",{claim,status:"capturing"},owner)
 await r(path+"/renew",{claim},owner)
 await r(path,undefined,competitor,403)
 await r(path+"/cancel",{})
 await r(path+"/result",{claim,error:"late"},owner,409)
 assert.equal((await r(path)).status,"cancelled")
})
test("unstarted claims recover and running claims expire safely",async t=>{
 const {request:r,job,beat}=await setup(t,{leaseMs:120,waitMs:1000})
 await beat();const p=await job()
 await r(p+"/claim",{},worker)
 await delay(150)
 await beat(url,other)
 const {claim}=await r(p+"/claim",{},other)
 await r(p+"/progress",{claim,status:"capturing"},other)
 await delay(160)
 await r(p+"/result",{claim,error:"late"},other,409)
 assert.equal((await r(p)).status,"expired")
})
test("each variant needs matching actual dimensions and live source",()=>{
 const v={width:390,height:844},meta={viewport:v,routeKey:"k",sourceUrl:url,captureId:"1",captureType:"live-tab"}
 const second={...meta,captureId:"2"}
 const validate=()=>validateViews({meta,variants:[{meta,viewport:v},{meta:second,viewport:v}]},[v,v],"k",url)
 validate()
 for(const patch of [{viewport:{...v,height:843}},{sourceUrl:url+"/settings"},{routeKey:"other"},{captureType:"static"}]){
 Object.assign(second,meta,{captureId:"2"},patch);assert.throws(validate)
 }
})

test("URL classification: localhost detection",()=>{
 // Localhost variations
 assert.equal(isLocalhost("http://localhost:3000"),true)
 assert.equal(isLocalhost("http://localhost:5173"),true)
 assert.equal(isLocalhost("http://127.0.0.1:8080"),true)
 // IPv6 loopback - URL.hostname returns [::1] with brackets for IPv6 addresses
 assert.equal(isLocalhost("http://[::1]:3000"),true)
 // Note: http://::1:3000 is not a valid URL format in Node.js
 // Published URLs should not be classified as localhost
 assert.equal(isLocalhost("https://youtube.com"),false)
 assert.equal(isLocalhost("https://google.com"),false)
 assert.equal(isLocalhost("https://slack.com"),false)
 assert.equal(isLocalhost("https://calendar.google.com"),false)
 assert.equal(isLocalhost("https://notion.so"),false)
 assert.equal(isLocalhost("https://example.vercel.app"),false)
 assert.equal(isLocalhost("https://example.netlify.app"),false)
 assert.equal(isLocalhost("https://custom.domain.com"),false)
 // URLs containing "localhost" in path but not hostname
 assert.equal(isLocalhost("https://example.com/localhost"),false)
 assert.equal(isLocalhost("https://localhost.example.com"),false)
 // Private network IPs are not loopback
 assert.equal(isLocalhost("http://192.168.1.100:3000"),false)
 assert.equal(isLocalhost("http://10.0.0.1:8080"),false)
})

test("URL classification: classifyUrl returns correct type",()=>{
 assert.equal(classifyUrl("http://localhost:3000"),"localhost")
 assert.equal(classifyUrl("http://127.0.0.1:5173"),"localhost")
 assert.equal(classifyUrl("https://youtube.com"),"published")
 assert.equal(classifyUrl("https://google.com"),"published")
 assert.equal(classifyUrl("https://example.vercel.app"),"published")
 assert.equal(classifyUrl("http://192.168.1.100:3000"),"published") // Private network is published
})

test("bridge rejects published URLs",async t=>{
 const b=await startBridge({port:0})
 t.after(()=>b.stop())
 async function request(path,body,who=client){
  const res=await fetch(b.url+"/api/"+path,{method:body?"POST":"GET",headers:{"X-Client-Id":who,"X-To-Figma-Token":b.token},body:JSON.stringify(body)})
  const data=await res.json()
  return {status:res.status,data}
 }
 // Try to create a job with a published URL - should fail with 403
 const result=await request("jobs",{url:"https://example.com"},client)
 assert.equal(result.status,403)
 assert.ok(result.data.error.includes("Bridge only supports localhost URLs"))
})

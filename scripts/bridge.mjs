import {spawnSync} from "node:child_process"
import {createInterface} from "node:readline"
import {createServer} from "node:http"
import {randomBytes,randomUUID,timingSafeEqual} from "node:crypto"
import {pathToFileURL} from "node:url"
import {unpack,sanitizeSourceUrl} from "../shared/schema.ts"
import {validateViews,routeKey,isLocalhost} from "../shared/identity.ts"

const MiB=1024*1024, CHUNK=256*1024
const random=()=>randomBytes(24).toString("hex")
function requireThat(ok,error,status=400){if(!ok)throw Object.assign(Error(error),{status})}
function same(a,b){return typeof a==="string"&&typeof b==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))}
async function read(req){
 let bytes=0;const chunks=[]
 for await (const c of req){bytes+=c.length;requireThat(bytes<=2*MiB,"Send smaller chunks",413);chunks.push(c)}
 let body
 try{body=JSON.parse(Buffer.concat(chunks).toString()||"{}")}catch{}
 requireThat(body&&typeof body==="object"&&!Array.isArray(body),"Invalid JSON")
 return body
}
const terminal=new Set(["cancelled","failed","completed","partial","expired"])
const isId=s=>typeof s==="string"&&/^[a-zA-Z0-9-]{16,80}$/.test(s)
export async function startBridge({port=4179,token=random(),leaseMs=15000,waitMs=60000,keepMs=120000,sessionMs=8*3600000,maxBytes=256*MiB}={}){
 const jobs=new Map(),workers=new Map()
 const deadline=Date.now()+sessionMs
 let serverPort=port,budget=120,refill=Date.now(),seen=false
 const expire=(j,status,error)=>Object.assign(j,{status,error,chunks:[],bytes:0,until:Date.now()+keepMs})
 function prune(){
 const now=Date.now()
 if(now>=deadline){workers.clear();jobs.clear()}
 for(const [id,w] of workers)if(w.until<now)workers.delete(id)
 for(const [id,j] of jobs){
   if(terminal.has(j.status)){if(j.until<=now)jobs.delete(id);continue}
   if(j.until<=now)expire(j,"expired",j.status==="pending"?"No matching tab. Open and pair the exact URL, then retry.":"Browser lease expired. Check the tab and retry.")
   else if(j.owner&&j.lease<=now){
     if(j.status==="claimed")Object.assign(j,{status:"pending",owner:null,claim:null})
     else expire(j,"expired","Capture interrupted. Check the browser before retrying.")
   }
 }
 }
 const gc=setInterval(prune,1000);gc.unref()
 const server=createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
 const origin=req.headers.origin
 const cors={"Cache-Control":"no-store",Vary:"Origin","Content-Type":"application/json","Access-Control-Allow-Headers":"X-To-Figma-Token, Content-Type, X-Client-Id","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Private-Network":"true"}
 const send=(status,data)=>res.writeHead(status,cors).end(JSON.stringify(data))
 try{
 const ext=/^chrome-extension:\/\/[a-p]{32}$/.test(origin||"")
 requireThat(["127.0.0.1:"+serverPort,"localhost:"+serverPort].includes(req.headers.host)&&(!origin||origin==="null"||origin==="https://www.figma.com"||ext),"Forbidden host or origin",403)
 if(origin)cors["Access-Control-Allow-Origin"]=origin
 if(req.method==="OPTIONS")return send(204)
 const now=Date.now()
 budget=Math.min(120,budget+(now-refill)*.06);refill=now
 requireThat(budget>=1,"Local request limit reached, retry shortly",429);budget--
 prune()
 requireThat(now<deadline,"Session expired. Restart bridge and pair again.",401)
 requireThat(same(req.headers["x-to-figma-token"],token),"Incorrect bridge token. Use the current launcher token.",401)
 const path=req.url,post=req.method==="POST",client=req.headers["x-client-id"]
 if(path==="/api/health"&&!post){
 const activeTabs=[...workers.values()].flatMap(w=>w.tabs.map(t=>({browser:w.browser,tabId:t.tabId,url:t.url})))
 return send(200,{ok:true,protocol:2,extensionConnected:workers.size>0,seen,activeTabs})
 }
 requireThat(isId(client),"Missing client identity",401)
 const b=post?await read(req):{}
 prune()
 requireThat(Date.now()<deadline,"Session expired",401)
 if(path==="/api/extension/heartbeat"&&post){
 requireThat(ext||!origin,"Use the extension to pair",403)
 requireThat(workers.has(client)||workers.size<16,"Too many workers",429)
 requireThat(Array.isArray(b.tabs)&&b.tabs.length<=32,"Invalid tab list")
 const tabs=b.tabs.map(t=>{
 requireThat(Number.isInteger(t?.tabId)&&typeof t.key==="string"&&/^[a-f0-9]{64}$/.test(t.key)&&typeof t.url==="string"&&/^https?:/.test(t.url),"Invalid page identity")
 return {tabId:t.tabId,url:sanitizeSourceUrl(t.url),key:t.key}
 })
 if(b.disconnect){workers.delete(client);return send(200,{ok:true})}
 workers.set(client,{tabs,browser:["Edge","Chrome","Chromium"].includes(b.browser)?b.browser:"Chromium",until:Date.now()+9500})
 seen=true
 return send(200,{ok:true,protocol:2,jobs:[...jobs.values()].filter(j=>j.status==="pending"&&tabs.some(t=>j.key===t.key&&t.url===j.url)).map(({requestId,key,viewports,options})=>({requestId,key,viewports,options}))})
 }
 if(path==="/api/jobs"&&post){
 requireThat(!ext,"Use the Figma plugin to request capture",403)
 requireThat(typeof b.url==="string"&&/^https?:\/\//i.test(b.url)&&b.url.length<=4096,"Enter an HTTP or HTTPS URL without credentials")
 let key,url
 try{const target=new URL(b.url);key=await routeKey(target.href);url=sanitizeSourceUrl(target.href)}catch{}
 requireThat(key&&url&&url.length<=512,"Invalid target URL or credentials")
 // Bridge only supports localhost/loopback URLs (after credentials validation)
 requireThat(isLocalhost(b.url),"Bridge only supports localhost URLs. For published websites, use guided browser capture.",403)
 const viewports=b.viewports??[{label:"Current",width:0,height:0}]
 requireThat(Array.isArray(viewports)&&viewports.length>0&&viewports.length<=12&&viewports.every(v=>v&&typeof v.label==="string"&&v.label.length<=48&&((v.width===0&&v.height===0)||[v.width,v.height].every(n=>Number.isInteger(n)&&n>=240&&n<=3840))),"Invalid viewport list")
 requireThat(jobs.size<24&&[...jobs.values()].filter(j=>!terminal.has(j.status)).length<8,"Bridge queue full. Finish or cancel a job.",429)
 const o=b.options||{}
 const options={scope:{mode:o.scope?.mode==="visible"?"visible":"full",targets:[]},includeScrollable:o.includeScrollable!==false,allowFrame:o.allowFrame===true,maxNodes:Math.min(10000,Math.max(50,Number(o.maxNodes)||2500)),maxScrollExtent:Math.min(32768,Math.max(400,Number(o.maxScrollExtent)||12000))}
 const requestId=randomUUID()
 jobs.set(requestId,{client,requestId,url,key,options,viewports:viewports.map(({label,width,height})=>({label,width,height})),until:Date.now()+waitMs,status:"pending",chunks:[],bytes:0})
 return send(201,{requestId,key,status:"pending"})
 }
 const [,id,action,index]=/^\/api\/jobs\/([\w-]+)(?:\/(\w+)(?:\/(\d+))?)?$/.exec(path)||[]
 const j=jobs.get(id)
 requireThat(j,"Job not found or bridge restarted. Retry.",404)
 const ok=()=>send(200,{status:j.status})
 if(!post||["ack","cancel"].includes(action)){
 requireThat(same(client,j.client),"Not this plugin session",403)
 if(!post&&action==="chunk"){
 requireThat(["completed","partial"].includes(j.status)&&j.chunks[index]!==undefined,"Result unavailable",409)
 return send(200,{data:j.chunks[index]})
 }
 if(!post&&!action)return send(200,{status:j.status,progressText:j.progressText,error:j.error,chunks:terminal.has(j.status)?j.chunks.length:0,failedViewports:j.failed||[],failedIndices:j.failedIndices||[],restoration:j.restoration})
 if(post&&action==="ack"){requireThat(terminal.has(j.status),"Job still running",409);jobs.delete(id);return ok()}
 if(post&&action==="cancel"){if(!terminal.has(j.status))expire(j,"cancelled","Cancelled");else if(j.chunks.length)jobs.delete(id);return ok()}
 return send(404,{error:"Unknown route"})
 }
 requireThat(!terminal.has(j.status),"Job "+j.status,409)
 if(action==="claim"){
 requireThat(workers.get(client)?.tabs.some(t=>t.key===j.key&&t.url===j.url),"Open and authorize the exact requested tab",403)
 requireThat(!j.owner||same(client,j.owner),"Already claimed",409)
 if(!j.owner)Object.assign(j,{owner:client,claim:random(),lease:Date.now()+leaseMs,until:Date.now()+300000,status:"claimed"})
 return send(200,{claim:j.claim,status:j.status})
 }
 requireThat(j.owner===client&&same(b.claim,j.claim),"Invalid claim owner",403)
 j.lease=Date.now()+leaseMs
 if(action==="renew")return ok()
 if(action==="progress"){
 requireThat(b.status===j.status||j.status==="claimed"&&b.status==="capturing"||j.status==="capturing"&&b.status==="processing","Invalid state transition",409)
 j.status=b.status;j.progressText=j.status==="capturing"?"Capturing viewport "+(Number(b.step)||1)+" of "+j.viewports.length:"Transferring layers"
 return ok()
 }
 if(action==="result"&&b.error){
 expire(j,"failed",String(b.error).slice(0,320));return ok()
 }
 requireThat(j.status==="processing","Not processing",409)
 if(action==="chunk"){
 requireThat(typeof b.data==="string"&&b.data.length>0&&b.data.length<=CHUNK&&j.chunks.length<1024,"Invalid chunk",413)
 if(b.index<j.chunks.length&&j.chunks[b.index]===b.data)return ok()
 requireThat(j.chunks.length===b.index,"Chunk out of order",409)
 const bytes=b.data.length*2
 requireThat([...jobs.values()].reduce((n,x)=>n+x.bytes,bytes)<=maxBytes,"Bridge memory limit. Use fewer viewports.",413)
 j.chunks.push(b.data);j.bytes+=bytes;return ok()
 }
 requireThat(action==="result"&&b.count===j.chunks.length&&b.count>0,"Incomplete transfer")
 const failed=b.failed??[]
 requireThat(Array.isArray(failed)&&failed.every(i=>Number.isInteger(i)&&i>=0&&i<j.viewports.length)&&new Set(failed).size===failed.length,"Invalid failed viewports")
 const expected=j.viewports.filter((_,i)=>!failed.includes(i))
 let doc
 try{doc=unpack(j.chunks.join(""));validateViews(doc,expected,j.key,j.url,id)}
 catch{requireThat(false,"Invalid design, source route, request or viewport metadata")}
 j.failedIndices=failed;
 j.failed=failed.map(i=>j.viewports[i].label)
 j.restoration=b.restoration?String(b.restoration).slice(0,200):""
 j.status=failed.length||j.restoration||doc.variants?.some(v=>v.meta?.status!=="complete")||doc.meta?.status!=="complete"?"partial":"completed"
 j.until=Date.now()+keepMs
 return ok()
 }catch(e){send(e.status||400,{error:e.status?e.message:"Invalid request"})}
 })
 server.setTimeout(20000);server.maxConnections=32
 await new Promise((ok,fail)=>server.once("error",fail).listen(port,"127.0.0.1",ok))
 serverPort=server.address().port
 return {port:serverPort,url:"http://127.0.0.1:"+serverPort,token,stop:()=>new Promise(resolve=>{clearInterval(gc);jobs.clear();workers.clear();server.close(resolve);server.closeAllConnections()})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
 const b=await startBridge({port:Number(process.argv[2]||4179)})
 console.log("To Figma · Bridge   |   Session expires in 8 hours\nBridge URL   "+b.url+"\nPairing token   "+b.token+"\nSelect and copy each value. Keep this window open. Ctrl+C stops the bridge and clears all jobs.")
 if(process.stdin.isTTY){
 console.log("Enter u to copy the URL or t to copy the token. Your OS clipboard may sync.")
 const cli=createInterface({input:process.stdin,output:process.stdout})
 cli.on("line",line=>{
 const key=line.trim()
 if(key!=="u"&&key!=="t")return
 const tool=process.platform==="darwin"?"pbcopy":process.platform==="win32"?"clip.exe":""
 const result=tool&&spawnSync(tool,[],{input:key==="u"?b.url:b.token})
 console.log(result&&result.status===0?"Copied.":"Select the value in the terminal and copy it manually.")
 })
 cli.on("close",()=>void b.stop())
 }
 }catch(e){console.error(e.code==="EADDRINUSE"?"Port busy. Close the other bridge or run node bridge.mjs 4180 and change both connection URLs.":"Bridge could not start. Check the port and Node version.");process.exitCode=1}
}

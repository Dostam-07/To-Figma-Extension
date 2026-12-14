export function bounded<T>(promise:PromiseLike<T>,signal:AbortSignal,ms=4000){
 signal.throwIfAborted()
 return new Promise<T>((resolve,reject)=>{
 const done=()=>{clearTimeout(timer);signal.removeEventListener("abort",abort)}
 const abort=()=>{done();reject(signal.reason)}
 const timer=setTimeout(()=>{done();reject(Error("Page did not settle in time"))},ms)
 signal.addEventListener("abort",abort,{once:true})
 Promise.resolve(promise).then(x=>{done();resolve(x)},e=>{done();reject(e)})
 })
}
export async function stable(win:Window,signal:AbortSignal){
 const doc=win.document
 await bounded(Promise.all([doc.fonts.ready,...Array.from(doc.images).filter(i=>i.loading!=="lazy").map(i=>i.decode().catch(()=>{}))]),signal)
 let last="",same=0
 for(let i=0;i<18;i++){
 await bounded(new Promise(r=>setTimeout(r,60)),signal)
 const key=[win.innerWidth,win.innerHeight,doc.body.scrollHeight,doc.body.scrollWidth,doc.body.childElementCount].join("/")
 same=last===key?same+1:0
 if(same>=2)return
 last=key
 }
 throw Error("Unstable layout")
}

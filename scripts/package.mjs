import {build} from "esbuild"
import {mkdir,readdir,writeFile,readFile,copyFile,rm,access} from "node:fs/promises"
import {crc32,deflateRawSync} from "node:zlib"
import {createHash} from "node:crypto"
import {execFileSync} from "node:child_process"
import {lockBuild, invalidateArchives} from "./build-lock.mjs"

function currentRevision(){
 try{return execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim()}
 catch{return "unknown"}
}

const unlockBuild = await lockBuild()
await invalidateArchives()
const folder="dist/bridge"
try {
const pkg=JSON.parse(await readFile("package.json","utf8"))
const buildInfo=JSON.parse(await readFile("dist/build-info.json","utf8"))
if(buildInfo.version!==pkg.version)throw Error(`dist/build-info.json version (${buildInfo.version}) != package.json (${pkg.version}); run npm run build first.`)
const head=currentRevision()
if(head!=="unknown"&&buildInfo.revision&&buildInfo.revision!==head)throw Error(`dist/build-info.json revision (${buildInfo.revision}) != HEAD (${head}); run npm run build first.`)
for(const required of ["dist/extension/manifest.json","dist/plugin/manifest.json","dist/plugin/ui.html","dist/plugin/main.js"])await access(required)

await rm(folder,{recursive:true,force:true})
await mkdir(folder,{recursive:true})
await build({entryPoints:["scripts/bridge.mjs"],platform:"node",format:"esm",target:"node24",bundle:true,outfile:folder+"/bridge.mjs"})
await copyFile("node_modules/@noble/hashes/LICENSE",folder+"/HASHES-LICENSE.txt")
await copyFile("node_modules/zod/LICENSE",folder+"/ZOD-LICENSE.txt")
await writeFile(folder+"/Start Bridge.cmd",[
"@echo off",'cd /d "%~dp0"','node -e "process.exit(Number(process.versions.node.split(\'.\')[0])>=24?0:1)" 2>nul',
"if errorlevel 1 ("," echo Install Node.js 24 or newer from nodejs.org and try again."," pause"," exit /b 1",")","node bridge.mjs","pause",""
].join("\r\n"))
await writeFile(folder+"/Start Bridge.command",`#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! node -e 'process.exit(parseInt(process.versions.node)>=24?0:1)' 2>/dev/null; then
 echo "Install Node.js 24 or newer from nodejs.org and try again."
 exit 1
fi
exec node bridge.mjs
`,{mode:0o755})
const sums=[]
async function archive(name,entries){
 const parts=[],headers=[]
 let offset=0
 for(const [label,file] of entries){
 const input=await readFile(file)
 const data=deflateRawSync(input)
 const filename=Buffer.from(label)
 const local=Buffer.alloc(30)
 local.writeUInt32LE(0x04034b50)
 local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(8,8);local.writeUInt16LE(33,12)
 local.writeUInt32LE(crc32(input),14)
 local.writeUInt32LE(data.length,18);local.writeUInt32LE(input.length,22);local.writeUInt16LE(filename.length,26)
 const central=Buffer.alloc(46)
 central.writeUInt32LE(0x02014b50)
 central.writeUInt16LE(0x314,4);local.copy(central,6,4)
 central.writeUInt32LE((label.endsWith(".command")?0o100755:0o100644)*65536,38)
 central.writeUInt32LE(offset,42)
 parts.push(local,filename,data);headers.push(central,filename)
 offset+=local.length+filename.length+data.length
 }
 const index=Buffer.concat(headers),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16)
 const zip=Buffer.concat([...parts,index,end])
 const filename="To-Figma-"+name+".zip"
 await writeFile("dist/"+filename,zip)
 sums.push(createHash("sha256").update(zip).digest("hex")+"  "+filename)
 console.log(filename,entries.length,zip.length)
}
const groups={
 extension:["Browser-Extension",["manifest.json","worker.js","picker.js","copy.js","copy.html","pair.js","pair.html","ZOD-LICENSE.txt","FIG-KIWI-LICENSE.txt","FFLATE-LICENSE.txt",...[16,32,48,128].map(n=>"icons/"+n+".png")]],
 plugin:["Figma-Plugin",["manifest.json","main.js","ui.html","ZOD-LICENSE.txt"]],
 bridge:["Local-Bridge",["bridge.mjs","Start Bridge.cmd","Start Bridge.command","ZOD-LICENSE.txt"]]
}
const complete=[["INSTALL.md","INSTALL.md"]]
for(const [folder,[name,files]] of Object.entries(groups)){
 const entries=[...files,"HASHES-LICENSE.txt"].map(file=>[file,"dist/"+folder+"/"+file])
 // Every archive extracts to its own folder, so "Load unpacked" points at
 // extension/ rather than at a pile of loose files in Downloads.
 await archive(name,entries.map(([key,file])=>[folder+"/"+key,file]))
 complete.push(...entries.map(([key,file])=>[folder+"/"+key,file]))
}
await archive("Complete",complete)
await writeFile("dist/SHA256SUMS.txt",sums.join("\n")+"\n")
} catch (error) {
 await rm(folder,{recursive:true,force:true})
 await invalidateArchives()
 throw error
} finally {
 await unlockBuild()
}

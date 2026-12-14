const el=id=>document.getElementById(id)
const names=["Evening tide","Echo systems","Aster lab","Daybreak","North coast","Mono radio"]
const jobs=["Approve cover artwork","Refine the launch deck","Prepare motion studies","Review campaign copy","Deliver print files","Confirm type scale","Export final assets","Revise layout options","Select product shots","Edit the case study","Review color proofs","Check image crops","Finalize press kit","Send brand guidelines"]
const people=["Maya Khan","Alex Reed","Jo Park","Dani Allen","Eli Clarke"]
const states=["In progress","In review","Done"]
const classes=["active","review","done"]
function make(tag,cls,text){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text)node.textContent=text
  return node
}
function art(n){
  const canvas=make("canvas")
  canvas.width=440;canvas.height=200
  const ctx=canvas.getContext("2d")
  const [paper,ink,accent]=[["#d7d3ff","#6b49eb","#191341"],["#ffdfbc","#fa743b","#f23730"],["#bbf0d0","#156256","#e5fb79"],["#131937","#629cf4","#e8e7f9"]][n-2]
  ctx.fillStyle=paper;ctx.fillRect(0,0,440,200)
  ctx.translate(220,100)
  if(n===2){
    for(let i=0;i<32;i++){
      ctx.rotate(Math.PI/16);ctx.fillStyle=i%2?accent:ink;ctx.beginPath();ctx.ellipse(76,0,54,15,0,0,Math.PI*2);ctx.fill()
    }
  }else if(n===3){
    for(let i=0;i<18;i++){
      ctx.beginPath();ctx.strokeStyle=i<10?ink:accent;ctx.lineWidth=9
      ctx.arc(0,108,20+i*13,Math.PI,Math.PI*2);ctx.stroke()
    }
  }else{
    for(let i=-6;i<7;i++){
      ctx.fillStyle=i%2?ink:accent
      ctx.beginPath();ctx.ellipse(i*42,Math.sin(i)*36,24,96,n===4?.62:-.45,0,Math.PI*2);ctx.fill()
    }
  }
  return canvas
}
async function init(){
 const strip=document.querySelector(".strip")
 for(const [n,name] of names.entries()){
   const card=make("article")
   card.setAttribute("aria-label",name)
   let media=n===1?make("div","cover"):make("img")
   if(!n)media.src="../tide.png"
   if(n>=2){
     const canvas=art(n)
     if(n===2)media.src=URL.createObjectURL(await new Promise(resolve=>canvas.toBlob(resolve)))
     else if(n===5){media=canvas;media.className="coverCanvas";media.style.width="220px";media.style.height="100px"}
     else media.src=canvas.toDataURL()
   }
   media.setAttribute("aria-label",name+" artwork")
   const info=make("div","caption")
   info.append(make("b","",name),make("span","",["Art direction","Digital product","Brand identity","Launch campaign","Packaging","Sound design"][n]))
   card.append(media,info);strip.append(card)
 }
 table(0)
 await Promise.all([...document.images].map(img=>img.decode()))
 await document.fonts.ready
 el("workspace").dataset.ready="true"
}
function table(which){
 const records=document.querySelector(".records")
 records.replaceChildren()
 jobs.forEach((text,i)=>{
   if(which&&i%3!==which-1)return
   const row=make("div","line")
   row.setAttribute("role","row")
   row.setAttribute("aria-label","Task "+(i+1))
   const cell=make("span","status")
   cell.append(make("b","tag "+classes[i%3],states[i%3]))
   row.append(...[text,names[i%6],people[i%5],"Dec "+(14+i)].map(t=>make("span","",t)),cell)
   records.append(row)
 })
 el("count").textContent=records.childElementCount
}
function menu(open){
 const t=el("filter")
 el("options").hidden=!open;t.setAttribute("aria-expanded",String(open))
 el("options").style.top=t.offsetTop+t.offsetHeight+5+"px"
 el("options").style.right=el("workspace").clientWidth-t.offsetLeft-t.offsetWidth+"px"
}
;["All statuses",...states].forEach((text,i)=>{
 const button=make("button",i===0?"current":"",text)
 button.onclick=()=>{table(i);menu(false);el("filter").textContent=text+" ▼";document.querySelector("#options .current").className="";button.className="current"}
 el("options").append(button)
})
el("theme").onclick=()=>{const dark=el("workspace").classList.toggle("dark");el("theme").textContent=dark?"Light mode":"Dark mode"}
el("filter").onclick=()=>menu(el("options").hidden)
el("new").onclick=()=>{menu(false);el("shade").hidden=false}
for(const id of ["cancel","template","blank"])el(id).onclick=()=>{el("shade").hidden=true}
el("next").onclick=()=>el("rail").scrollBy(236,0)
el("prev").onclick=()=>el("rail").scrollBy(-236,0)
init()

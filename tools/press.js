// a real press on "Cut from there" while another recording reports progress. usage: press.js <app dir> <port> <text> [enter]
const {spawn}=require('child_process'),fs=require('fs');const [,,A,PORT,TEXT,MODE]=process.argv;
(async()=>{const D=fs.mkdtempSync('/tmp/t/pr-');for(const d of['w','r','d'])fs.mkdirSync(D+'/'+d);
fs.writeFileSync(D+'/d/state.json',JSON.stringify({settings:{setupDone:true,watchDir:D+'/w',reviewDir:D+'/r',video:'h264',deleteWhen:'approved'},jobs:[],known:{}}));
const x=spawn('xvfb-run',['-a','/tmp/lx/electron','--no-sandbox','--remote-debugging-port='+PORT,A],{env:{...process.env,DVR_DATA:D+'/d',DVR_PATH:'/tmp/cs/Comskip:'+process.env.PATH},detached:true,stdio:'ignore'});
const wait=t=>new Promise(r=>setTimeout(r,t));
try{let pg;for(let i=0;i<60&&!pg;i++){await wait(500);try{pg=(await(await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t=>t.type==='page'&&t.url.startsWith('file'))}catch{}}
const ws=new WebSocket(pg.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let n=0;const w=new Map();ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.id)w.get(d.id)(d.result)};
const c=(method,params={})=>new Promise(r=>{w.set(++n,r);ws.send(JSON.stringify({id:n,method,params}))});
const ev=async s=>(await c('Runtime.evaluate',{expression:s,awaitPromise:true,returnByValue:true})).result.value;
const job=()=>ev("app.call('view').then(v=>{const j=v.ok.jobs.find(j=>j.name[0]==='E');return j&&{step:j.step,hold:j.hold?.kind,running:j.running,report:j.report}})");
const at=s=>ev(`(()=>{const b=${s};b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()`);
const mouse=(type,[x,y])=>c('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
await wait(1500);fs.copyFileSync('/tmp/t/F.mpg',D+'/w/E S01E01.mpg');for(let i=0;i<400&&!await ev("!!document.querySelector('#queue .card .row button.main')?.textContent.startsWith('Find the start')");i++)await wait(200);
fs.copyFileSync('/tmp/t/A.mpg',D+'/w/A S01E01.mpg');for(let i=0;i<200&&!await ev("!!document.querySelector('progress')");i++)await wait(100);
await ev("[...document.querySelectorAll('button')].find(b=>b.textContent==='Find the start…').click()");for(let i=0;i<150&&!await ev("document.querySelector('video')?.duration>0");i++)await wait(200);
const inp="document.querySelector('input[id^=sec-]')",b="[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('The show starts here'))";
if(!await ev(`!!${inp}`)){console.log("NO FIELD",await ev("document.body.innerText"));return}
let p=await at(inp);await mouse('mousePressed',p);await mouse('mouseReleased',p);await c('Input.insertText',{text:TEXT});await wait(300);console.log(A,'typed',await ev(inp+'.value'),'focused',await ev(`document.activeElement===${inp}`));
await c('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await c('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await wait(800);console.log('button says',await ev(b+'.textContent'));fs.writeFileSync('/tmp/t/n5.png',Buffer.from((await c('Page.captureScreenshot')).data,'base64'));
if(MODE==='enter'){for(const type of['keyDown','keyUp'])await c('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':undefined})}
else{if(MODE==="aside"){const q=await at("document.querySelector(\"#queue h2\")");await mouse("mousePressed",q);await mouse("mouseReleased",q);await wait(200);console.log("field still",await ev(inp+".value"))}
p=await at(b);await ev(`window.B0=${b};window.R=0;new MutationObserver(()=>{if(!B0.isConnected)R=1}).observe(document.body,{childList:true,subtree:true});0`);await mouse('mousePressed',p);let i=0;for(;i<30&&!await ev('R');i++)await wait(50);console.log('button replaced while held:',!!await ev('R'));await mouse('mouseReleased',p)}
await wait(500);let j=await job();console.log(A,'after:',JSON.stringify({step:j.step,hold:j.hold,running:j.running}),'message:',await ev("document.querySelector('#toast').hidden?'':document.querySelector('#toast').textContent"));
if(!j.hold){for(let i=0;i<250&&((j=await job()).step==='cut');i++)await wait(200);console.log('then',j.step,j.hold||'',j.report.split('\n').slice(-1)[0])}
}finally{try{process.kill(-x.pid)}catch{}await wait(500);fs.rmSync(D,{recursive:true,force:true})}})().catch(e=>{console.error('FAIL',e);process.exit(1)});

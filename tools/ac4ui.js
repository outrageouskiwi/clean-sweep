const {spawn}=require('child_process'),fs=require('fs'),http=require('http');
(async()=>{
const D='/tmp/t/ac4data';fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(D+'/w',{recursive:true});fs.mkdirSync(D+'/r',{recursive:true});fs.copyFileSync('/tmp/t/A.out.mp4',D+'/r/x.mp4');fs.linkSync('/tmp/t/E.mpg',D+'/w/none.mpg');fs.mkdirSync(D+'/work/1',{recursive:true});fs.linkSync('/tmp/t/A.mpg',D+'/work/1/cut.mpg');
const now=Math.floor(Date.now()/1000);
const gone=new Set(),posts=[];let slow=0,bad='';const srv=http.createServer(async(q,r)=>{const o='http://127.0.0.1:'+srv.address().port;
if(q.url.startsWith('/cmd')){const id=q.url.match(/id=(\w+)/)[1];posts.push(q.method+' '+id);await new Promise(f=>setTimeout(f,slow));if(q.method!=='POST'||id===bad){r.statusCode=500;return r.end()}gone.add(id);return r.end()}
if(q.url[1]==='p'){posts.push('GET '+q.url);r.write('x');return}const S=[['al','All in the Family'],['ff','Family Feud']];
if(q.url==='/recorded_files.json')return r.end(JSON.stringify(S.map(([i,t])=>({SeriesID:i,Title:t,EpisodesURL:o+'/e'+i}))));const t=S.find(x=>q.url==='/e'+x[0]);
if(t)return r.end(JSON.stringify([1,2,3].filter(n=>!gone.has(t[0]+n)).map(n=>({SeriesID:t[0],Title:t[1],EpisodeNumber:'S02E0'+n,EpisodeTitle:'Part '+n,Filename:t[0]+n+'.mpg',StartTime:now-n*86400,RecordEndTime:now-n*86400+1800,PlayURL:o+'/p'+t[0]+n,CmdURL:o+'/cmd?id='+t[0]+n}))));r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const m=(t,s,e)=>({kind:s===null?null:'show',title:t,season:s,episode:e,year:null});
const jb=(id,o)=>({id,created:1,options:{},hold:null,encodeNow:false,source:'watch',original:{path:D+'/w/none.mpg',size:fs.statSync(D+'/w/none.mpg').size,mtime:fs.statSync(D+'/w/none.mpg').mtimeMs},...o});
const h=(new Date().getHours()+5)%24,p=n=>String(n).padStart(2,'0');
fs.writeFileSync(D+'/state.json',JSON.stringify({settings:{setupDone:true,reviewDir:D+'/r',hdhr:'127.0.0.1:'+srv.address().port+'/recorded_files.html',nightStart:p(h)+':00',nightEnd:p((h+1)%24)+':00'},jobs:[
 jb('1',{name:'Family Feud S19E30 20171003 [20230408-0635].mpg',source:'hdhr',url:'http://x/1',meta:m('Family Feud',19,30),step:'cut',hold:{kind:'error',text:'The beginning of the video could not be read:\n no decoder found for: ac4'}}),
 jb('2',{name:'Family Feud S19E31.mpg',source:'hdhr',url:'http://x/2',meta:m('Family Feud',19,31),step:'encode',sound:{layout:'5.1',missing:0}}),
 jb('3',{name:'Family Feud S19E32.mpg',source:'hdhr',url:'http://x/3',meta:m('Family Feud',19,32),step:'cut',sound:{layout:'stereo',missing:0.04},hold:{kind:'sound',text:'About 4% of the sound in this recording could not be read. Those moments are silent.'}})]}));
const x=spawn('xvfb-run',['-a','/tmp/lx/electron','--no-sandbox','--remote-debugging-port=9777',process.env.CS_APP||'/tmp/app'],{env:{...process.env,DVR_DATA:D,DVR_PATH:'/tmp/cs/Comskip:'+process.env.PATH},detached:true,stdio:['ignore','ignore',fs.openSync('/tmp/t/ac4ui.err','w')]});
const quit=()=>{try{process.kill(-x.pid)}catch{}srv.close()};
try{
let pg;for(let i=0;i<40&&!pg;i++){await new Promise(r=>setTimeout(r,500));try{pg=(await(await fetch('http://127.0.0.1:9777/json')).json()).find(t=>t.type==='page'&&t.url.startsWith('file'))}catch{}}
const ws=new WebSocket(pg.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let n=0;const w=new Map();const errs=[];
ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.id)w.get(d.id)(d.result);else if(/exception|entryAdded/i.test(d.method))errs.push(JSON.stringify(d.params).slice(0,400))};
const c=(method,params={})=>new Promise(r=>{w.set(++n,r);ws.send(JSON.stringify({id:n,method,params}))});
const ev=async s=>{const r=await c('Runtime.evaluate',{expression:s,awaitPromise:true,returnByValue:true});return r.exceptionDetails?'ERR '+r.exceptionDetails.exception?.description:r.result.value};
const wait=t=>new Promise(r=>setTimeout(r,t));const shot=async f=>fs.writeFileSync('/tmp/t/'+f,Buffer.from((await c('Page.captureScreenshot')).data,'base64'));
const click=t=>ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&b.textContent===${JSON.stringify(t)});b[0]?.click();return b.length})()`);
await c('Runtime.enable');await c('Log.enable');await c('Emulation.setDeviceMetricsOverride',{width:1000,height:900,deviceScaleFactor:1,mobile:false});await wait(1500);const assert=require('assert');
// real presses and keys, so a redraw in the middle would show
const press=async t=>{const p=await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.textContent===${JSON.stringify(t)});if(!b)return null;b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);assert(p,'no button '+t);for(const type of ['mousePressed','mouseReleased']){await c('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});await wait(60)}};
const key=async s=>{await ev("document.querySelector('#bulk-count').focus()");await c('Input.insertText',{text:s});await wait(80)};const txt=()=>ev("document.querySelector('#hdhr').innerText"),red=()=>ev("(()=>{const b=document.querySelector('.danger');return b?b.textContent+'|'+b.disabled:''})()");
await c('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});await wait(300);console.log(await ev("document.querySelector('#queue').innerText"));await shot('a1.png');for(let i=0;i<40&&!await ev("document.querySelector('.card')?.innerText");i++)await wait(500);const q=await ev("document.querySelector('#queue').innerText");assert.match(q,/This version can/);assert.match(q,/Dolby AC-4 converted to AC-3, 5\.1/);assert.match(q,/Continue with the gaps/);
const tab=async(t,f)=>{await click(t);await wait(900);await ev("document.activeElement?.blur()");const el=await ev(`(()=>{const e=[...document.querySelectorAll('.card')].find(c=>c.offsetParent&&c.innerText.includes(${JSON.stringify(f)}));e?.scrollIntoView();return e?.innerText})()`);console.log(el);assert(el);await shot(t+'.png')};
await tab('Settings','exception to Passthrough');await tab('About','FFmpeg with AC-4');
assert.equal(errs.length,0);console.log('AC4 UI PASSED');console.log('left',await ev("app.call('view').then(v=>v.ok.jobs.length)"),errs);}catch(e){console.error('FAIL',e);process.exitCode=1}finally{quit()}})();

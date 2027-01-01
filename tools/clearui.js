const {spawn}=require('child_process'),fs=require('fs'),http=require('http');
(async()=>{
const D='/tmp/t/cleardata';fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(D+'/w',{recursive:true});fs.mkdirSync(D+'/r',{recursive:true});fs.copyFileSync('/tmp/t/A.out.mp4',D+'/r/x.mp4');fs.linkSync('/tmp/t/E.mpg',D+'/w/none.mpg');fs.mkdirSync(D+'/work/1',{recursive:true});fs.linkSync('/tmp/t/A.mpg',D+'/work/1/cut.mpg');
const now=Math.floor(Date.now()/1000);
const gone=new Set(),posts=[];let slow=0,bad='';const srv=http.createServer(async(q,r)=>{const o='http://127.0.0.1:'+srv.address().port;
if(q.url.startsWith('/cmd')){const id=q.url.match(/id=(\w+)/)[1];posts.push(q.method+' '+id);await new Promise(f=>setTimeout(f,slow));if(q.method!=='POST'||id===bad){r.statusCode=500;return r.end()}gone.add(id);return r.end()}
if(q.url[1]==='p'){r.setHeader('content-length',1e8);const t=setInterval(()=>r.write(Buffer.alloc(2e5)),100);q.on('close',()=>clearInterval(t));return}const S=[['al','All in the Family'],['ff','Family Feud']];
if(q.url==='/recorded_files.json')return r.end(JSON.stringify(S.map(([i,t])=>({SeriesID:i,Title:t,EpisodesURL:o+'/e'+i}))));const t=S.find(x=>q.url==='/e'+x[0]);
if(t)return r.end(JSON.stringify([1,2,3].filter(n=>!gone.has(t[0]+n)).map(n=>({SeriesID:t[0],Title:t[1],EpisodeNumber:'S02E0'+n,EpisodeTitle:'Part '+n,Filename:t[0]+n+'.mpg',StartTime:now-n*86400,RecordEndTime:now-n*86400+1800,PlayURL:o+'/p'+t[0]+n,CmdURL:o+'/cmd?id='+t[0]+n}))));r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const m=(t,s,e)=>({kind:s===null?null:'show',title:t,season:s,episode:e,year:null});
const jb=(id,o)=>({id,created:1,options:{},hold:null,encodeNow:false,source:'watch',original:{path:D+'/w/none.mpg',size:fs.statSync(D+'/w/none.mpg').size,mtime:fs.statSync(D+'/w/none.mpg').mtimeMs},...o});
const h=(new Date().getHours()+5)%24,p=n=>String(n).padStart(2,'0');
fs.writeFileSync(D+'/state.json',JSON.stringify({settings:{setupDone:true,reviewDir:D+'/r',hdhr:'127.0.0.1:'+srv.address().port+'/recorded_files.html',nightStart:p(h)+':00',nightEnd:p((h+1)%24)+':00'},jobs:[
 ...Array.from({length:700},(_,i)=>jb('f'+i,{name:'Family Feud S'+(1+(i/100|0))+'E'+(i%100)+'.mpg',source:'hdhr',url:'http://127.0.0.1:'+srv.address().port+'/p'+i,seconds:100,meta:m('Family Feud',1+(i/100|0),i%100),step:'download'})),...[1,2,3].map(n=>jb('c'+n,{name:'Columbo S02E0'+n+'.mpg',source:'hdhr',url:'http://127.0.0.1:'+srv.address().port+'/pc'+n,meta:m('Columbo',2,n),step:'download'})),jb('r',{name:'Cheers.mpg',meta:m('Cheers',1,1),step:'review',review:{root:D+'/r',video:D+'/r/x.mp4',srt:null,size:1e6}})]}));
const x=spawn('xvfb-run',['-a','/tmp/lx/electron','--no-sandbox','--remote-debugging-port=9666',process.env.CS_APP||'/tmp/app'],{env:{...process.env,DVR_DATA:D,DVR_PATH:'/tmp/cs/Comskip:'+process.env.PATH},detached:true,stdio:['ignore','ignore',fs.openSync('/tmp/t/clearui.err','w')]});
const quit=()=>{try{process.kill(-x.pid)}catch{}srv.close()};
try{
let pg;for(let i=0;i<40&&!pg;i++){await new Promise(r=>setTimeout(r,500));try{pg=(await(await fetch('http://127.0.0.1:9666/json')).json()).find(t=>t.type==='page'&&t.url.startsWith('file'))}catch{}}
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
const q=()=>ev("document.querySelector('#queue').innerText"),tick=(t,n=0)=>ev(`[...document.querySelectorAll('.bulk label')].filter(l=>l.textContent.startsWith('${t}'))[${n}].querySelector('input').click()`);
console.log('downloading',await ev("app.call('view').then(v=>v.ok.jobs.filter(j=>j.running).map(j=>j.name+' '+j.progress).join())"),'draw ms',await ev("(()=>{const t=performance.now();draw();return performance.now()-t})()"));
await c('Page.bringToFront');await shot('c1.png');await press('Remove several…');await wait(300);console.log(await q());await shot('c2.png');await tick('Family Feud');await wait(600);assert.match(await q(),/Remove 700 recordings/);
await press('Choose episodes');await wait(200);await tick('S01E05');await wait(200);assert.match(await q(),/699 checked/);assert.match(await q(),/Remove 699 recordings/);await shot('c3.png');
await press('Remove 699 recordings');await wait(900);console.log(await q(),'|',await ev("document.querySelector('#toast').textContent"));await shot('c4.png');assert.equal(await ev("app.call('view').then(v=>v.ok.jobs.map(j=>j.id).join())"),'f5,c1,c2,c3,r');assert(fs.existsSync(D+'/r/x.mp4'));
console.log('errors',errs,posts);assert(!errs.length&&!posts.length);console.log('CLEAR WINDOW PASSED');
}catch(e){console.error('FAIL',e);process.exitCode=1}finally{quit()}})();

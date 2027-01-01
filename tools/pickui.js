const {spawn}=require('child_process'),fs=require('fs'),http=require('http');
(async()=>{
const D='/tmp/t/pickdata';fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(D+'/w',{recursive:true});fs.mkdirSync(D+'/r',{recursive:true});fs.copyFileSync('/tmp/t/A.out.mp4',D+'/r/x.mp4');fs.linkSync('/tmp/t/E.mpg',D+'/w/none.mpg');fs.mkdirSync(D+'/work/1',{recursive:true});fs.linkSync('/tmp/t/A.mpg',D+'/work/1/cut.mpg');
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
 ...['al2','ff2'].map(n=>jb('k'+n,{url:'http://127.0.0.1:'+srv.address().port+'/p'+n,source:'hdhr',name:n,meta:m(n,2,2),step:'done',stored:D+'/r/x.mp4'}))]}));
const x=spawn('xvfb-run',['-a','/tmp/lx/electron','--no-sandbox','--remote-debugging-port=9555',process.env.CS_APP||'/tmp/app'],{env:{...process.env,DVR_DATA:D,DVR_PATH:'/tmp/cs/Comskip:'+process.env.PATH},detached:true,stdio:['ignore','ignore',fs.openSync('/tmp/t/pickui.err','w')]});
const quit=()=>{try{process.kill(-x.pid)}catch{}srv.close()};
try{
let pg;for(let i=0;i<40&&!pg;i++){await new Promise(r=>setTimeout(r,500));try{pg=(await(await fetch('http://127.0.0.1:9555/json')).json()).find(t=>t.type==='page'&&t.url.startsWith('file'))}catch{}}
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
const go=t=>ev(`[...document.querySelectorAll('button.show')].find(b=>b.textContent.includes('${t}')).click()`),tick=n=>ev(`[...document.querySelectorAll('#hdhr .rec')].find(b=>b.innerText.includes('Part ${n}')).querySelector('input').click()`);
const jobs=()=>ev("app.call('view').then(v=>v.ok.jobs.filter(j=>j.step!=='done').map(j=>j.name).sort().join())");
await press('Import');await wait(1000);await go('Feud');await wait(100);await tick(1);await wait(100);await go('All in');await wait(100);await tick(1);await wait(100);await shot('f1.png');console.log('on screen',await ev("document.querySelector('.bar').innerText.replace(/\\n+/g,' | ')+' :: '+document.querySelector('#hdhr h2').textContent"));
await press('Import');const main=()=>ev("(()=>{const b=[...document.querySelectorAll('#hdhr button.main')].find(b=>b.offsetParent);const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
const pm=async()=>{const p=await main();for(const type of ['mousePressed','mouseReleased']){await c('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});await wait(50)}};
await pm();await wait(900);if(process.env.CS_APP){console.log('OLD VERSION imported:',await jobs(),posts);return}
assert.equal(await jobs(),'');console.log(await txt());await shot('f2.png');await ev("[...document.querySelectorAll('.bulk .rec')].find(x=>x.textContent.includes('Feud')).querySelector('input').click()");await wait(100);await press('Import 1 recording');await wait(900);assert.equal(await jobs(),'al1.mpg');
// one show only: no extra question
await press('Import');await wait(900);await go('All in');await wait(100);await tick(3);await wait(100);await pm();await wait(700);assert.equal(await jobs(),'al1.mpg,al3.mpg');
// deleting: finished ones picked in another show are named and start unchecked, and Delete… acts on its own row
await press('Import');await wait(900);await go('Feud');await wait(100);await tick(2);await wait(50);await go('All in');await wait(100);await tick(2);await wait(100);await press('Delete selected…');await wait(800);console.log(await txt());await shot('f3.png');assert.equal(await red(),'Delete 1 recording for good|true');await press('Cancel');await wait(100);
posts.length=0;await ev("[...[...document.querySelectorAll('#hdhr .rec')].find(b=>b.innerText.includes('Part 2')).querySelectorAll('button')][0].click()");await wait(800);assert.match(await ev("document.querySelector('.ask').innerText"),/All in the Family · S02E02/);await press('Delete from the HDHomeRun');await wait(1000);assert.deepEqual(posts.filter(x=>/POST/.test(x)),['POST al2']);assert(!gone.has('ff2'));
console.log('errors',errs);assert(!errs.length);console.log('PICK WINDOW PASSED');
}catch(e){console.error('FAIL',e);process.exitCode=1}finally{quit()}})();

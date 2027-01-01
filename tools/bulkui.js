const {spawn}=require('child_process'),fs=require('fs'),http=require('http');
(async()=>{
const D='/tmp/t/bulkdata';fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(D+'/w',{recursive:true});fs.mkdirSync(D+'/r',{recursive:true});fs.copyFileSync('/tmp/t/A.out.mp4',D+'/r/x.mp4');fs.linkSync('/tmp/t/E.mpg',D+'/w/none.mpg');fs.mkdirSync(D+'/work/1',{recursive:true});fs.linkSync('/tmp/t/A.mpg',D+'/work/1/cut.mpg');
const now=Math.floor(Date.now()/1000);
const gone=new Set(),posts=[];let slow=0,bad='';const srv=http.createServer(async(q,r)=>{const o='http://127.0.0.1:'+srv.address().port;
if(q.url.startsWith('/cmd')){const id=q.url.match(/id=(\w+)/)[1];posts.push(q.method+' '+id);await new Promise(f=>setTimeout(f,slow));if(q.method!=='POST'||id===bad){r.statusCode=500;return r.end()}gone.add(id);return r.end()}
if(q.url==='/recorded_files.json')return r.end(JSON.stringify([{SeriesID:'1',Title:'Columbo',EpisodesURL:o+'/e'}]));
if(q.url==='/e')return r.end(JSON.stringify([1,2,3,4,5,6,7,8].filter(n=>!gone.has('c'+n)).map(n=>({SeriesID:'1',Title:'Columbo',EpisodeNumber:'S02E0'+n,EpisodeTitle:'Part '+n,Filename:'c'+n,ChannelName:'KRON',StartTime:now-n*86400,RecordStartTime:now-n*86400-30,RecordEndTime:now-n*86400+3600,PlayURL:o+'/p'+n,CmdURL:o+'/cmd?id=c'+n}))));r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const m=(t,s,e)=>({kind:s===null?null:'show',title:t,season:s,episode:e,year:null});
const jb=(id,o)=>({id,created:1,options:{},hold:null,encodeNow:false,source:'watch',original:{path:D+'/w/none.mpg',size:fs.statSync(D+'/w/none.mpg').size,mtime:fs.statSync(D+'/w/none.mpg').mtimeMs},...o});
const h=(new Date().getHours()+5)%24,p=n=>String(n).padStart(2,'0');
fs.writeFileSync(D+'/state.json',JSON.stringify({settings:{setupDone:true,watchDir:D+'/w',reviewDir:D+'/r',hdhr:'127.0.0.1:'+srv.address().port+'/recorded_files.html',nightStart:p(h)+':00',nightEnd:p((h+1)%24)+':00'},jobs:[
 ...[1,2,3,4,5].map(n=>jb('k'+n,{url:'http://127.0.0.1:'+srv.address().port+'/p'+n,source:'hdhr',name:'Columbo S02E0'+n,meta:m('Columbo',2,n),step:'done',stored:D+'/r/x.mp4'}))]}));
const x=spawn('xvfb-run',['-a','/tmp/lx/electron','--no-sandbox','--remote-debugging-port=9444','/tmp/app'],{env:{...process.env,DVR_DATA:D,DVR_PATH:'/tmp/cs/Comskip:'+process.env.PATH},detached:true,stdio:['ignore','ignore',fs.openSync('/tmp/t/bulkui.err','w')]});
const quit=()=>{try{process.kill(-x.pid)}catch{}srv.close()};
try{
let pg;for(let i=0;i<40&&!pg;i++){await new Promise(r=>setTimeout(r,500));try{pg=(await(await fetch('http://127.0.0.1:9444/json')).json()).find(t=>t.type==='page'&&t.url.startsWith('file'))}catch{}}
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
await press('Import');await wait(1200);await ev("document.querySelector('button.show').click()");await wait(200);assert(!(await txt()).includes('Delete selected'));await press('Select all');await wait(200);await shot('b1.png');
await press('Delete selected…');await wait(900);console.log(await txt());await shot('b2.png');assert.equal(await red(),'Delete 5 recordings for good|true');
await key('8');assert.match(await red(),/true$/);await ev("document.querySelector('#bulk-count').value=''");await key('5');assert.match(await red(),/false$/);
await ev("[...document.querySelectorAll('.bulk label')].find(l=>/all 3 of these too/.test(l.textContent)).querySelector('input').click()");await wait(150);assert.equal(await red(),'Delete 8 recordings for good|true');assert.match(await txt(),/Careful: 3 of them have no finished video/);await key('8');assert.match(await red(),/false$/);
await c('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});await ev("document.querySelector('main').scrollTop=9999");await wait(200);await shot('b3.png');
await press('Cancel');await wait(200);assert.equal(posts.length,0);assert(!(await txt()).includes('for good'));
// leave c7 out, delete 7 with the sixth failing
await press('Delete selected…');await wait(900);for(const n of [6,8]){await ev(`[...document.querySelectorAll('.bulk .rec')].find(x=>x.textContent.includes('Part ${n}')).querySelector('input').click()`);await wait(80)}await wait(200);console.log('mixed',await red());
slow=500;bad='c6';await key('7');await press('Delete 7 recordings for good');await wait(1300);console.log(await txt());await shot('b4.png');await wait(3500);console.log(await txt(),posts);await shot('b5.png');assert(!posts.includes('POST c7'));
await press('Done');await wait(500);console.log(await txt());bad='';posts.length=0;
await press('Delete selected…');await wait(900);const q=await txt();console.log(q);
await ev("[...document.querySelectorAll('.bulk label.check')].find(l=>/too$/.test(l.textContent)).querySelector('input').click()");await wait(150);const left=(await red()).match(/\d+/)[0];await key(left);await press(`Delete ${left} recordings for good`);await wait(300);await press('Stop');await wait(1500);console.log(await txt(),posts);assert.equal(posts.length,1);await shot('b6.png');
console.log('errors',errs);assert(!errs.length);console.log('BULK WINDOW PASSED');
}catch(e){console.error('FAIL',e);process.exitCode=1}finally{quit()}})();

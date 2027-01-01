const {spawn}=require('child_process'),fs=require('fs'),http=require('http');
(async()=>{
const D='/tmp/t/uidata';fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(D+'/w',{recursive:true});fs.mkdirSync(D+'/r',{recursive:true});fs.copyFileSync('/tmp/t/A.out.mp4',D+'/r/x.mp4');fs.linkSync('/tmp/t/E.mpg',D+'/w/none.mpg');fs.mkdirSync(D+'/work/1',{recursive:true});fs.linkSync('/tmp/t/A.mpg',D+'/work/1/cut.mpg');
const now=Math.floor(Date.now()/1000);
const gone=new Set(),posts=[];const srv=http.createServer((q,r)=>{const o='http://127.0.0.1:'+srv.address().port;if(q.url.startsWith('/cmd')){posts.push(q.method+' '+q.url);if(q.method!=='POST'){r.statusCode=400;return r.end()}gone.add(q.url.match(/id=(\w+)/)[1]);return r.end()}if(q.url==='/recorded_files.json')return r.end(JSON.stringify([{SeriesID:'1',Title:'Alfred Hitchcock Presents',EpisodesURL:o+'/e'},{SeriesID:'MV7',Title:'Rear Window',Category:'movie',EpisodesURL:o+'/g9?RearWindow'},{SeriesID:'2',Title:'The Beverly Hillbillies',EpisodesURL:o+'/f'},...'Columbo,Cheers,Dragnet,Mannix'.split(',').map((t,i)=>({SeriesID:'x'+i,Title:t,EpisodesURL:o+'/g'+i+'?'+t}))]));if(q.url==='/f')return r.end(JSON.stringify([10,2,9].filter(n=>!gone.has('b'+n)).map(n=>({CmdURL:o+'/cmd?id=b'+n,Title:'The Beverly Hillbillies',EpisodeNumber:'S01E'+String(n).padStart(2,'0'),EpisodeTitle:'Part '+n,StartTime:now-n*9e4,RecordStartTime:now-n*9e4,RecordEndTime:now-n*9e4+1800,PlayURL:o+'/f'+n})).concat([{Title:'The Beverly Hillbillies',StartTime:now-60,RecordStartTime:now-60,RecordEndTime:now+900,PlayURL:o+'/p9'}])));if(q.url.startsWith('/g'))return r.end(JSON.stringify([{Title:q.url.split('?')[1],PlayURL:o+q.url}]));if(q.url==='/e')return r.end(JSON.stringify([{Title:'Alfred Hitchcock Presents',EpisodeNumber:'S06E11',EpisodeTitle:'<b>Five-Forty-Eight</b>',ChannelName:'KMEE',Category:'series',StartTime:now-90000,RecordStartTime:now-90000,RecordEndTime:now-88140,PlayURL:o+'/p1'},{Title:'Live Show',StartTime:now-60,RecordStartTime:now-60,RecordEndTime:now+900,PlayURL:o+'/p2'}]));r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const m=(t,s,e)=>({kind:s===null?null:'show',title:t,season:s,episode:e,year:null});
const jb=(id,o)=>({id,created:1,options:{},hold:null,encodeNow:false,source:'watch',original:{path:D+'/w/none.mpg',size:fs.statSync(D+'/w/none.mpg').size,mtime:fs.statSync(D+'/w/none.mpg').mtimeMs},...o});
const h=(new Date().getHours()+5)%24,p=n=>String(n).padStart(2,'0');
fs.writeFileSync(D+'/state.json',JSON.stringify({settings:{setupDone:true,watchDir:D+'/w',reviewDir:D+'/r',hdhr:'127.0.0.1:'+srv.address().port+'/recorded_files.html',nightStart:p(h)+':00',nightEnd:p((h+1)%24)+':00'},jobs:[
 jb('1',{name:'Alfred Hitchcock Presents S06E12 [20250927-0835].mpg',meta:m('Alfred Hitchcock Presents',6,12),step:'cut',cut:D+'/work/1/cut.mpg',report:'Commercials found:\n  0:06:43.30 to 0:08:45.67  (122 s)',hold:{kind:'start',breaks:[53.2,20.6],text:'Comskip cut nothing from the start, so the end of the prior program may still be there.'}}),
 jb('2',{url:'http://x/1',source:'hdhr',name:'Alfred Hitchcock Presents S06E10 [20250925-0835].mpg',meta:m('Alfred Hitchcock Presents',6,10),step:'review',review:{root:D+'/r',video:D+'/r/x.mp4',srt:D+'/r/x.srt',size:412e6}}),
 jb('3',{name:'Masters 20250413 [20250413-1800].mpg',meta:m('Masters',null,null),step:'review',review:{root:D+'/r',video:D+'/r/x.mp4',srt:null,size:812e6}}),
 jb('4',{name:'Columbo S02E01 [20250925-0835].mpg',meta:m('Columbo',2,1),step:'encode'})]}));
const x=spawn('xvfb-run',['-a','/tmp/lx/electron','--no-sandbox','--remote-debugging-port=9333','/tmp/app'],{env:{...process.env,DVR_DATA:D,DVR_PATH:'/tmp/cs/Comskip:'+process.env.PATH},detached:true,stdio:['ignore','ignore',fs.openSync('/tmp/t/ui.err','w')]});
const quit=()=>{try{process.kill(-x.pid)}catch{}srv.close()};
try{
let pg;for(let i=0;i<40&&!pg;i++){await new Promise(r=>setTimeout(r,500));try{pg=(await(await fetch('http://127.0.0.1:9333/json')).json()).find(t=>t.type==='page'&&t.url.startsWith('file'))}catch{}}
const ws=new WebSocket(pg.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let n=0;const w=new Map();const errs=[];
ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.id)w.get(d.id)(d.result);else if(/exception|entryAdded/i.test(d.method))errs.push(JSON.stringify(d.params).slice(0,400))};
const c=(method,params={})=>new Promise(r=>{w.set(++n,r);ws.send(JSON.stringify({id:n,method,params}))});
const ev=async s=>{const r=await c('Runtime.evaluate',{expression:s,awaitPromise:true,returnByValue:true});return r.exceptionDetails?'ERR '+r.exceptionDetails.exception?.description:r.result.value};
const wait=t=>new Promise(r=>setTimeout(r,t));const shot=async f=>fs.writeFileSync('/tmp/t/'+f,Buffer.from((await c('Page.captureScreenshot')).data,'base64'));
const click=t=>ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&b.textContent===${JSON.stringify(t)});b[0]?.click();return b.length})()`);
await c('Runtime.enable');await c('Log.enable');await wait(1500);await shot('s1.png');
console.log('delete',await click('Delete result'));await wait(200);console.log('confirm shown',await ev("document.body.innerText.includes('Permanently delete')"),await click('Cancel'));
const loaded=async()=>{for(let i=0;i<60&&!await ev("document.querySelector('video')?.duration>0");i++)await wait(300)};const inp="document.querySelector('input[id^=sec-]')";const text=()=>ev("document.querySelector('.panel').innerText");
await c('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});await wait(200);await shot('n1.png');console.log('open',await click('Find the start…'));await loaded();await wait(900);
console.log('player',await ev("(()=>{const v=document.querySelector('video');return JSON.stringify({d:v.duration,t:v.currentTime,w:v.videoWidth})})()"));await shot('n2.png');
await click('Original');await wait(100);console.log('switching:',await ev("document.querySelector('.banner').textContent"));await loaded();await click('0:53');await wait(500);await click('+1 s');await wait(600);console.log('at',await ev("document.querySelector('video').currentTime"));await shot('n3.png');console.log(await text());
await ev(inp+".value='1:05'");await click('Go');await wait(500);console.log('typed',await ev("document.querySelector('video').currentTime"),await ev("document.querySelector('.big').textContent"));await ev(inp+".value='9:10'");await click('Go');await wait(300);console.log('past',await ev("document.querySelector('.big').textContent"),(await text()).includes('past the part'));
await click('✓ Original');await click('First cut');await loaded();console.log('field cleared',JSON.stringify(await ev(inp+".value")));
await click('Cancel');await wait(300);console.log('closed',await ev("!document.querySelector('video')"),fs.readdirSync(D+'/clips').length);

await click('Wrong start…');await loaded();await wait(700);console.log('redo',await ev("document.querySelector('.banner').textContent"),(await text()).includes('deleted and made again'));await shot('n4.png');await click('Cancel');await wait(200);await c('Emulation.setEmulatedMedia',{features:[]});await click('Edit name');await wait(200);await click('Cancel');
await click('Import');await wait(1000);
const showBtn=t=>ev(`[...document.querySelectorAll('button.show')].find(b=>b.textContent.includes('${t}')).click()`);
console.log('shows',await ev("[...document.querySelectorAll('button.show')].map(b=>b.textContent).join('|')"));
await showBtn('Alfred');await ev("document.querySelector('#hdhr input[type=checkbox]').click()");await showBtn('Beverly');await wait(100);
console.log('episodes',await ev("[...document.querySelectorAll('#hdhr .rec')].map(b=>b.innerText.split('\\n')[0]).join('|')"));
await click('Select all');await wait(200);await shot('s3.png');console.log('sel',await ev("document.querySelector('#hdhr .bar').innerText"));
await ev("(()=>{const i=document.querySelector('#search');i.value='col';i.dispatchEvent(new Event('input'))})()");console.log('filtered',await ev("[...document.querySelectorAll('button.show')].map(b=>b.textContent).join('|')"));
await click('Settings');await wait(1200);
const pickSel=(i,v)=>ev(`(()=>{const s=document.querySelectorAll('#settings select')[${i}];s.value='${v}';s.dispatchEvent(new Event('change'))})()`);
await pickSel(0,'h265');await wait(300);await pickSel(1,'flac');await wait(300);console.log('enc',await ev("app.call('view').then(v=>v.ok.settings.video+' '+v.ok.settings.audio)"));
await ev("document.querySelectorAll('#settings select')[0].scrollIntoView({block:'center'})");await shot('s4.png');
await click('Comskip settings…');await wait(300);await shot('s5.png');
await ev("(()=>{const i=document.querySelector('#cs-max_commercialbreak');i.value='420';i.dispatchEvent(new Event('input'));document.querySelectorAll('#comskip input[type=checkbox]')[1].click()})()");
await click('Save');await wait(400);console.log('comskip',JSON.stringify(await ev("app.call('view').then(v=>v.ok.comskip)")),await ev("document.querySelector('#toast').textContent+'|'+document.querySelector('#cs-max_commercialbreak').value"));
await ev("(()=>{const i=document.querySelector('#cs-padding');i.value='abc';i.dispatchEvent(new Event('input'))})()");await click('Save');await wait(300);console.log('bad',await ev("document.querySelector('#toast').textContent"));
await click('Reset all');await wait(100);await click('Yes, reset all');await wait(400);console.log('reset',JSON.stringify(await ev("app.call('view').then(v=>v.ok.comskip)")));

await click('Import');await wait(900);const names=()=>ev("[...document.querySelectorAll('button.show')].map(b=>b.textContent).join('|')");
await ev("(()=>{const i=document.querySelector('#search');i.value='';i.dispatchEvent(new Event('input'))})()");
await click('Movies');console.log('movies',await names());await click('TV shows');console.log('tv',await names());await showBtn('Beverly');await wait(100);
await ev("document.querySelector('label.check input').click()");await wait(500);console.log('auto',JSON.stringify(await ev("app.call('view').then(v=>v.ok.auto)")));
await ev("document.querySelector('#hdhr .rec input').click()");await click('Download original');await wait(200);console.log('orig',await ev("document.querySelector('#toast').textContent"));await shot('s3.png');

await click('Import');await wait(300);await click('Clear');await showBtn('Beverly');await wait(100);const nb=await ev("document.querySelectorAll('#hdhr .rec').length");await click('Delete…');await wait(700);console.log('ask',posts.length,await ev("document.querySelector('.ask').innerText"));await shot('p4.png');
await click('Cancel');await wait(100);console.log('cancelled',posts.length,await ev("!document.querySelector('.ask')"));await click('Delete…');await wait(700);await click('Delete from the HDHomeRun');await wait(1500);console.log('deleted',posts,nb,await ev("document.querySelectorAll('#hdhr .rec').length"),await ev("document.querySelector('#toast').textContent"));
await click('Automate');await wait(600);console.log('add',await click('Add a show'));await wait(900);await ev("(()=>{const i=document.querySelector('#auto-find');i.focus();i.value='co';i.dispatchEvent(new Event('input'))})()");await wait(200);await ev("document.querySelector('.pick button').click()");await wait(400);await ev("(()=>{const s=document.querySelector('#automate .rec select');s.value='download';s.dispatchEvent(new Event('change'))})()");await wait(400);console.log('auto',JSON.stringify(await ev("app.call('view').then(v=>v.ok.auto)")));await shot('p3.png');await click('Done');await wait(200);await shot('s6.png');console.log('cli',await ev("document.querySelectorAll('.code pre')[0].textContent"));console.log(await ev("document.querySelectorAll('.code pre')[2].textContent"));console.log('hist',await ev("document.querySelector('#automate .card:last-child').innerText"));
await ev("document.querySelector('main').scrollTop=620");await wait(200);await shot('s7.png');
await click('About');await wait(300);await shot('s8.png');
await click('Settings');await wait(200);await ev("[...document.querySelectorAll('#settings select')].find(s=>s.value==='mp4').value='mkv'");await ev("[...document.querySelectorAll('#settings select')].find(s=>s.value==='mkv').dispatchEvent(new Event('change'))");await wait(300);console.log('fmt',await ev("app.call('view').then(v=>v.ok.settings.format)"));
await click('Run setup again');await wait(2500);await shot('s9.png');
for(let i=0;i<4;i++){await click('Next');await wait(300);console.log('wiz',await ev("document.querySelector('#setup h1').textContent"));if(i===2)await shot('s10.png')}
await click('Finish');await wait(600);console.log('after',await ev("document.querySelector('nav').hidden"),await ev("document.querySelector('nav .on').textContent"));
console.log('errors',errs);
}finally{quit()}})();

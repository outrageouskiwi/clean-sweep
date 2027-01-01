// 700 episodes queued by accident: reopen the app part way through a download and take the show off the list, without touching the HDHomeRun or anything else
const A=process.env.CS_APP||'/tmp/app';const {Engine}=require(A+'/lib/engine');const fs=require('fs'),http=require('http'),assert=require('assert');
(async()=>{const R=fs.mkdtempSync('/tmp/t/cl-'),now=Date.now()/1000|0,wait=t=>new Promise(r=>setTimeout(r,t)),hits=[];fs.mkdirSync(R+'/d');fs.mkdirSync(R+'/orig');fs.mkdirSync(R+'/w');
const srv=http.createServer((q,r)=>{const o='http://127.0.0.1:'+srv.address().port;if(q.method!=='GET'||q.url.startsWith('/cmd'))hits.push(q.url);const list=(s,t,n)=>Array.from({length:n},(_,i)=>({SeriesID:s,Title:t,EpisodeNumber:`S${1+(i/100|0)}E${1+i%100}`,Filename:`${t} ${i}.mpg`,StartTime:now-9999*(i+1),RecordEndTime:now-9999*i-5000,PlayURL:`${o}/p${s}${i}`,CmdURL:`${o}/cmd?id=${s}${i}`}));
 if(q.url==='/recorded_files.json')return r.end(JSON.stringify([{SeriesID:'f',Title:'Family Feud',EpisodesURL:o+'/ef'},{SeriesID:'c',Title:'Columbo',EpisodesURL:o+'/ec'}]));if(q.url==='/ef')return r.end(JSON.stringify(list('f','Family Feud',700)));if(q.url==='/ec')return r.end(JSON.stringify(list('c','Columbo',4)));if(q.url[1]==='p'){r.setHeader('content-length',1e8);r.write(Buffer.alloc(3e6));return}r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
fs.writeFileSync(R+'/d/state.json',JSON.stringify({settings:{setupDone:true,downloadDir:R+'/orig',hdhr:'127.0.0.1:'+srv.address().port},auto:{f:{title:'Family Feud',mode:'process'}},fetched:{}}));
const make=async()=>{const e=new Engine({dataDir:R+'/d',scriptsDir:A+'/scripts',tickMs:1e6,pollMs:1e9});return e};
let e=await make();let t=Date.now();await e.start();for(let i=0;i<100&&e.state.jobs.length<700;i++)await wait(100);assert.equal(e.state.jobs.length,700);console.log('700 queued in',Date.now()-t,'ms');
const rs=(await e.listHdhr()).recordings,col=rs.filter(r=>r.show==='c');e.importHdhr([col[0].id]);e.importHdhr([col[1].id],{original:true});await wait(500);
const first=e.state.jobs.find(j=>e.live.has(j.id)),part=e.dir(first)+'/'+first.name+'.partial';assert(fs.statSync(part).size>0);await e.stop();await wait(300);
// what else is on the list: waiting for review, filed, gone from the HDHomeRun, and cut already
const s=JSON.parse(fs.readFileSync(R+'/d/state.json'));const j=s.jobs;fs.writeFileSync(R+'/v.mp4','v');Object.assign(j[5],{step:'review',review:{root:R,video:R+'/v.mp4',srt:null,size:1}});Object.assign(j[6],{step:'done',stored:R+'/v.mp4'});Object.assign(j[7],{step:'encode',offHdhr:true,hold:{kind:'error',text:'x'}});Object.assign(j[8],{step:'cut',hold:{kind:'start',text:'',breaks:[]}});
const local=x=>{const d=(x.work||R+'/d/work')+'/'+x.id;fs.mkdirSync(d,{recursive:true});fs.writeFileSync(d+'/'+x.name,'x');return d};const d7=local(j[7]),d8=local(j[8]);fs.writeFileSync(R+'/d/state.json',JSON.stringify(s));
e=await make();await e.start();for(let i=0;i<50&&!e.live.size;i++)await wait(50);assert(e.live.size,'downloading again after reopening');await wait(300);
const feud=e.view().jobs.filter(x=>x.meta.title==='Family Feud'),can=feud.filter(x=>x.removable);assert.equal(can.length,697);t=Date.now();
const n=await e.dropMany(feud.map(x=>x.id));console.log('removed',n,'in',Date.now()-t,'ms');assert.equal(n,697);assert(!fs.existsSync(part)&&!fs.existsSync(d8));assert(fs.existsSync(R+'/v.mp4')&&fs.existsSync(d7));
assert.deepEqual(e.state.jobs.map(x=>x.meta.title+' '+x.step).sort(),['Columbo download','Columbo download','Family Feud done','Family Feud encode','Family Feud review']);assert.deepEqual(hits,[]);await wait(500);
assert([...e.live.keys()].some(id=>e.job(id).meta.title==='Columbo'),'the next one starts by itself');
// Always import leaves them alone, and they can still be picked by hand
await e.poll(true);assert.equal(e.state.jobs.length,5);e.importHdhr([can[3].rec]);assert.equal(e.state.jobs.length,6);
// a half-saved original goes too
const o=e.state.jobs.find(x=>x.saveTo);await e.dropMany(e.state.jobs.filter(x=>x!==o).map(x=>x.id));await wait(600);const op=R+'/orig/'+o.name+'.partial';assert(fs.existsSync(op));await e.dropMany([o.id]);assert(!fs.existsSync(op));
await e.stop();await wait(300);const end=JSON.parse(fs.readFileSync(R+'/d/state.json')).jobs;assert.equal(end.length,3);assert(!end.some(x=>x.dropping));srv.closeAllConnections();srv.close();fs.rmSync(R,{recursive:true,force:true});console.log('CLEAR PASSED')})().catch(x=>{console.error('FAIL',x);process.exit(1)});

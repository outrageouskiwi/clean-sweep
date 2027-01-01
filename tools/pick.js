// uncertain start, picking, typing, trimming the first cut, videos finished by older versions, per-show Always import
const {Engine}=require('/tmp/app/lib/engine');const fs=require('fs'),http=require('http'),path=require('path'),assert=require('assert'),cp=require('child_process');
(async()=>{const R=fs.mkdtempSync('/tmp/t/pk-');for(const d of['w','r','o','lib','d'])fs.mkdirSync(R+'/'+d);let hits={},extra=false,down=false;
const srv=http.createServer((q,r)=>{const o='http://127.0.0.1:'+srv.address().port,J=x=>r.end(JSON.stringify(x));hits[q.url]=(hits[q.url]||0)+1;
 if(q.url==='/recorded_files.json')return J([{SeriesID:'F',Title:'F',EpisodesURL:o+'/ef'},{SeriesID:'H',Title:'H',EpisodesURL:o+'/eh'}]);
 const ep=(s,n,lead)=>({SeriesID:s,Title:s,EpisodeNumber:'S01E0'+n,Filename:s+' S01E0'+n+'.mpg',StartTime:1000*n+lead,RecordStartTime:1000*n,PlayURL:o+'/p'+s+n});
 if(q.url==='/ef')return J([ep('F',1,60),...(extra?[ep('F',2,60)]:[])]);if(q.url==='/eh')return J([ep('H',1,30),...(extra?[ep('H',2,30)]:[])]);
 if(q.url[1]==='p'&&!down)return fs.createReadStream(q.url[2]+'.mpg').on('error',()=>{}).pipe(r);r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
fs.writeFileSync(R+'/d/state.json',JSON.stringify({auto:{H:'H'},settings:{mode:'download',setupDone:true,watchDir:R+'/w',reviewDir:R+'/r',libraryShows:R+'/lib',video:'h264',deleteWhen:'done',minFreeGB:1,hdhr:'127.0.0.1:'+srv.address().port},jobs:[]}));
let e;const mk=async()=>{e=new Engine({dataDir:R+'/d',scriptsDir:'/tmp/app/scripts',toolPath:'/tmp/cs/Comskip:'+process.env.PATH,settleMs:500,tickMs:200});e.nextPoll=Infinity;await e.start()};await mk();
const until=async(w,f)=>{for(let i=0;i<3000;i++){if(f())return;await new Promise(r=>setTimeout(r,100))}throw Error(w+JSON.stringify(e.state.jobs,null,1))};
const J=n=>e.state.jobs.find(j=>j.name===n+' S01E01.mpg'),idle=j=>!e.live.has(j.id),len=f=>+cp.execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${f}"`),near=(a,b,t=.7)=>assert(Math.abs(a-b)<t,a+' vs '+b);
const review=async n=>{await until(n+' review',()=>{const j=J(n);if(j.step==='encode'&&idle(j)&&!j.encodeNow)e.encodeNow(j.id);return j.step==='review'&&idle(j)})};
assert.deepEqual(e.state.auto,{H:{title:'H',mode:'download'}});
const l=await e.listHdhr();e.importHdhr(l.recordings.map(r=>r.id));await until('both',()=>J('F').hold&&idle(J('F'))&&(J('H').hold||['encode','review'].includes(J('H').step)));
console.log('F',J('F').hold,'\nH',J('H').report.split('\n')[0]);assert.equal(J('F').hold.kind,'start');assert(J('F').hold.breaks.length>1);assert(!J('H').hold);assert.match(J('H').report,/Start found:[^\n]*0:00:30/);
const f=J('F');let v=e.view().jobs.find(j=>j.id===f.id);assert(v.hasCut&&v.hasOriginal);await e.playable(f.id,'cut');await e.playable(f.id,'original');
const c=await e.clip(f.id,'original');near(len(c.file),180,1.5);console.log('marks',JSON.stringify(c.marks));assert(c.marks.some(m=>m.quiet&&Math.abs(m.at-67)<.3));await e.closeClip();assert(!fs.existsSync(c.file));
const cut0=len(f.cut);e.decide(f.id,'start','0:53','copy');await until('trim',()=>f.step!=='cut'&&idle(f)||f.hold);assert(!f.hold,JSON.stringify(f.hold));near(cut0-len(f.cut),53);await review('F');
v=e.view().jobs.find(j=>j.id===f.id);assert(v.hasCut&&!v.hasOriginal);const v1=len(f.review.video);near(v1,len(f.cut),.5);assert.equal(fs.readdirSync(e.dir(f)).length,1);assert.equal(hits['/pF1'],1);
const c2=await e.clip(f.id,'copy');assert(len(c2.file)>100);
await e.redo(f.id,'14','copy');await review('F');near(v1-len(f.review.video),14);assert.equal(hits['/pF1'],1);assert(fs.existsSync(f.review.srt));console.log('trimmed twice, no new download:',f.report.split('\n').slice(-2));
await e.redo(f.id,'99:00','copy');await until('past end',()=>idle(f)&&f.hold);assert.equal(f.hold.kind,'preview');console.log(f.hold.text.split('\n')[0]);e.decide(f.id,'accept');await review('F');
// first cut took too much: the original is played and fetched from the HDHomeRun
const c3=await e.clip(f.id,'original');near(len(c3.file),180,1.5);const n=hits['/pF1'];
down=true;await assert.rejects(e.redo(f.id,'67','original'),/nothing was changed/);assert(f.step==='review'&&fs.existsSync(f.review.video));down=false;
await e.redo(f.id,'67','original');await review('F');assert(hits['/pF1']>n);assert.match(f.report,/before 0:01:07/);const good=len(f.review.video);
// as an older version left it: no first cut, no original. A time in the finished video is turned into one in the original
const h=J('H');await review('H');for(const j of[h])await fs.promises.rm(e.dir(j),{recursive:true});h.cut=null;const hv=len(h.review.video),was=/begins ([\d.]+)/.exec(h.report)[1];await e.redo(h.id,'10','copy');near(h.options.start,+was+10,.1);await review('H');near(hv-len(h.review.video),10,1.1);
e.approve(f.id);await until('done',()=>f.step==='done'&&idle(f));assert(!fs.existsSync(e.dir(f)));near(len(f.stored),good,.01);
// per show
await e.setAuto('F','process');for(const x of(await e.listHdhr()).recordings)e.state.fetched[x.id]=1;extra=true;await e.poll(true);assert.match(e.pollProblem,/Choose a folder/);assert(e.state.jobs.some(j=>j.name.startsWith('F S01E02')&&!j.saveTo));
await e.setSettings({downloadDir:R+'/o'});await e.poll(true);await until('orig',()=>fs.existsSync(R+'/o/H S01E02.mpg')&&!e.pollProblem);assert(!e.state.jobs.some(j=>j.name.startsWith('H S01E02')&&!j.saveTo));
await e.setAuto('H','process');assert.equal(e.state.auto.H.mode,'process');
e.stop();srv.close();await new Promise(r=>setTimeout(r,500));fs.rmSync(R,{recursive:true,force:true});console.log('PICK PASSED')})().catch(x=>{console.error('FAIL',x);process.exit(1)});

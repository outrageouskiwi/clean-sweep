const {Engine,safeCopy}=require('/tmp/app/lib/engine');const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert'),cp=require('child_process');
const R=fs.mkdtempSync('/tmp/t/run-');const d=n=>{const p=path.join(R,n);fs.mkdirSync(p,{recursive:true});return p};
const watch=d('Watch Folder'),review=d('Review'),nas=d('nas/TV'),data=d('data');
const now=Math.floor(Date.now()/1000);const hits=[];
const srv=http.createServer((q,r)=>{hits.push(q.method+' '+q.url);const o=`http://127.0.0.1:${srv.address().port}`;
 const send=x=>r.end(JSON.stringify(x));
 if(q.url==='/discover.json')return send({StorageURL:o+'/recorded_files.json'});
 if(q.url==='/recorded_files.json')return send([{Title:'Alfred Hitchcock Presents',EpisodesURL:o+'/recorded_files.json?SeriesID=1'},{Title:'Bad',EpisodesURL:o+'/nope'}]);
 if(q.url.includes('SeriesID=1'))return send([{Title:'Alfred Hitchcock Presents',EpisodeNumber:'S06E10',EpisodeTitle:'T',Category:'series',Filename:'Alfred Hitchcock Presents S06E10 [20250925-0835].mpg',PlayURL:o+'/recorded/play?id=a',CmdURL:o+'/recorded/cmd?id=a',StartTime:now-9999,RecordStartTime:now-9999,RecordEndTime:now-9999+645},{Title:'Live',PlayURL:o+'/recorded/play?id=b',RecordEndTime:now+999}]);
 if(q.url==='/recorded/play?id=a'){r.setHeader('content-length',fs.statSync('/tmp/t/A.mpg').size);return fs.createReadStream('/tmp/t/A.mpg').pipe(r)}
 r.statusCode=404;r.end()});
const until=async(what,f,ms=400000)=>{const t=Date.now();for(;;){const v=f();if(v)return v;if(Date.now()-t>ms)throw Error('timeout '+what+JSON.stringify(e.state.jobs,null,1));await new Promise(r=>setTimeout(r,100))}};
const log=(...a)=>console.log(((Date.now()-T)/1000).toFixed(0)+'s',...a);const T=Date.now();
let e;const mk=()=>new Engine({dataDir:data,scriptsDir:'/tmp/app/scripts',toolPath:'/tmp/cs/Comskip:'+process.env.PATH,settleMs:1500,tickMs:300});
const J=n=>e.state.jobs.find(j=>j.name.startsWith(n));
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 fs.copyFileSync('C.mpg',path.join(watch,'Old Show S01E01.mpg'));fs.writeFileSync(path.join(watch,'notes.txt'),'x');
 e=mk();await e.start();const h=(new Date().getHours()+5)%24,p2=n=>String(n).padStart(2,'0');
 await e.setSettings({watchDir:watch,reviewDir:review,libraryShows:nas,video:'h264',audio:'mp3',deleteWhen:'done',hdhr:`127.0.0.1:${srv.address().port}/recorded_files.html`,nightStart:p2(h)+':00',nightEnd:p2((h+1)%24)+':00'});
 assert.equal(e.view().existing,1);
 const l=await e.listHdhr();assert.equal(l.recordings.length,2);assert.equal(l.problems.length,1);
 e.importHdhr(l.recordings.map(r=>r.id));assert.equal(e.state.jobs.length,1);
 // B arrives slowly
 const b=fs.readFileSync('B.mpg'),bp=path.join(watch,'Second Show S02E03 [20260101-2000].mpg');
 for(let i=0;i<4;i++){fs.appendFileSync(bp,b.subarray(i*b.length/4,(i+1)*b.length/4));assert(!J('Second'));await new Promise(r=>setTimeout(r,900))}
 fs.copyFileSync('C.mpg',path.join(watch,'Odd: Name 20260102 [20260102-2000].mpg'));
 await until('B hold',()=>J('Second')?.hold);assert.equal(J('Second').hold.kind,'start');log('B set aside:',J('Second').hold.text);
 await until('C hold',()=>J('Odd')?.hold);assert.equal(J('Odd').hold.kind,'nocut');e.decide(J('Odd').id,'accept');
 await until('C cc',()=>J('Odd').hold?.kind==='nocaptions');e.decide(J('Odd').id,'accept');log('C reached encode');
 const a=J('Alfred');await until('A encode',()=>a.step==='encode');await new Promise(r=>setTimeout(r,1000));assert(!e.live.has(a.id),'encoded in daytime');log('A waits for night; report',a.report.split('\n')[0]);
 // Comskip settings, then cut again
 assert.throws(()=>e.setComskip({output_edl:1}),/no setting/);assert.throws(()=>e.setComskip({padding:'x'}),/number/);await assert.rejects(e.setSettings({video:'vc1'}));
 const before=a.report;e.setComskip({remove_after:'7',max_volume:'500'});assert.deepEqual(e.state.comskip,{remove_after:7});e.recut(a.id);await until('recut',()=>a.step==='encode'&&!e.live.has(a.id));assert.notEqual(a.report,before);log('recut:',before.split('\n')[2],'->',a.report.split('\n')[2]);e.setComskip({});e.recut(a.id);await until('recut2',()=>a.step==='encode'&&!e.live.has(a.id));assert.equal(a.report,before);
 // on demand, C first
 e.encodeNow(J('Odd').id);await until('C review',()=>J('Odd').step==='review'&&!e.live.size);const c=J('Odd');
 assert(!fs.existsSync(c.original.path));assert.equal(c.review.srt,null);assert.throws(()=>e.approve(c.id));
 await e.setMeta(c.id,{kind:'show',title:'Odd Name',season:'1',episode:'2',year:'1999'});assert(fs.existsSync(path.join(review,'Odd Name (1999)/Season 01/Odd Name (1999) S01E02.mp4')));assert.equal(fs.readdirSync(review).length,1);log('C renamed',c.review.video);
 // NAS name conflict, then NAS missing
 const cf=path.join(nas,'Odd Name (1999)/Season 01/Odd Name (1999) S01E02.mp4');fs.mkdirSync(path.dirname(cf),{recursive:true});fs.writeFileSync(cf,'other');
 e.approve(c.id);await until('conflict',()=>c.hold);assert.match(c.hold.text,/different file/);assert.equal(fs.readFileSync(cf,'utf8'),'other');assert(fs.existsSync(c.review.video));fs.unlinkSync(cf);
 e.decide(c.id,'retry');fs.renameSync(nas,nas+'-gone');e.approve(c.id);await until('nas',()=>c.hold);assert.match(c.hold.text,/reached/);assert(!fs.existsSync(nas));fs.renameSync(nas+'-gone',nas);
 e.decide(c.id,'retry');e.approve(c.id);await until('C done',()=>c.step==='done');assert(fs.existsSync(cf));assert.equal(fs.readdirSync(review).length,0);log('C on NAS');
 // drop B while encoding: tool stopped, watch file kept
 e.decide(J('Second').id,'accept');await until('B enc',()=>J('Second').step==='encode');e.encodeNow(J('Second').id);await until('B run',()=>e.live.get(J('Second').id)?.progress>0);const bid=J('Second').id;await e.drop(bid);
 await new Promise(r=>setTimeout(r,500));assert(fs.existsSync(bp));assert(!fs.existsSync(path.join(data,'work',bid)));assert.equal(cp.spawnSync('pgrep',['-f',bid]).stdout.toString(),'');log('B dropped, original kept');
 // quit mid-encode and restart
 e.encodeNow(null);await until('A run',()=>e.live.get(a.id)?.progress>0.02);e.stop();await new Promise(r=>setTimeout(r,800));assert.equal(cp.spawnSync('pgrep',['-f',a.id]).stdout.toString(),'');
 e=mk();await e.start();const a2=J('Alfred');log('restarted, step',a2.step,'tmp pieces cleared');
 await until('A review',()=>a2.step==='review'&&!e.live.size);assert.equal(e.state.jobs.length,2);log('A encoded');
 console.log(cp.execSync(`ffprobe -v error -show_entries stream=codec_name,codec_type -of csv=p=0 "${a2.review.video}"`).toString());
 console.log(fs.readFileSync(a2.review.srt,'utf8').slice(0,400));
 fs.copyFileSync(a2.review.video,'/tmp/t/A.out.mp4');fs.copyFileSync(a2.review.srt,'/tmp/t/A.out.srt');
 assert.equal(a2.review.video,path.join(review,'Alfred Hitchcock Presents/Season 06/Alfred Hitchcock Presents S06E10.mp4'));
 e.approve(a2.id);await until('A done',()=>a2.step==='done');
 console.log(cp.execSync(`cd "${R}" && find . -type f | sort`).toString());assert.deepEqual(fs.readdirSync(path.join(data,'work')),[]);
 assert(!hits.some(x=>/cmd|^(?!GET)/.test(x)),'only GETs, never cmd');e.stop();srv.close();log('ALL PASSED');
})().catch(x=>{console.error('FAIL',x);e?.stop();process.exit(1)});

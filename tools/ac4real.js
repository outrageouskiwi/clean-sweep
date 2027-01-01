// A real recording with AC-4 sound through the whole app, without cutting: node ac4real.js REAL.mpg APP [FOLDER WITH FFMPEG]. Needs DVR_AC4. Use a short piece, since it encodes.
const fs=require('fs'),http=require('http'),assert=require('assert'),path=require('path'),cp=require('child_process');const [REC,APP='/tmp/app',TOOLS]=process.argv.slice(2),{Engine}=require(APP+'/lib/engine');
const probe=f=>cp.execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,channels','-of','csv=p=0',f],{env:{...process.env,...(TOOLS?{PATH:TOOLS}:{})},encoding:'utf8'}).replace(/\s+/g,' ').trim();
(async()=>{const R=fs.mkdtempSync('/tmp/t/a4r-'),d=n=>{fs.mkdirSync(R+'/'+n);return R+'/'+n},wait=t=>new Promise(r=>setTimeout(r,t)),now=Date.now()/1000|0;
const srv=http.createServer((q,r)=>{const o='http://127.0.0.1:'+srv.address().port;if(q.url==='/recorded_files.json')return r.end(JSON.stringify([{SeriesID:'f',Title:'Family Feud',EpisodeNumber:'S19E07',Filename:'f.mpg',StartTime:now-9999,RecordStartTime:now-9999,RecordEndTime:now-9999+10,PlayURL:o+'/p'}]));
 if(q.url==='/p'){r.setHeader('content-length',fs.statSync(REC).size);return fs.createReadStream(REC).on('error',()=>{}).pipe(r)}r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const e=new Engine({dataDir:d('data'),scriptsDir:APP+'/scripts',toolPath:TOOLS||process.env.PATH,tickMs:300});await e.start();
await e.setSettings({reviewDir:d('review'),libraryShows:d('tv'),hdhr:'127.0.0.1:'+srv.address().port,cutCommercials:false,video:'h264',audio:'copy',deleteWhen:'done',nightStart:'00:00',nightEnd:'00:00',minFreeGB:0});
e.importHdhr([(await e.listHdhr()).recordings[0].id]);const j=e.state.jobs[0];
const until=async(s)=>{for(let i=0;i<6000;i++){if(j.hold?.kind==='nocaptions')e.decide(j.id,'accept');else if(j.hold)throw Error(JSON.stringify(j.hold));if(j.step===s&&!e.live.size)return;await wait(100)}throw Error('timeout '+j.step)};
await until('review');console.log(j.sound,probe(j.review.video),fs.readdirSync(e.dir(j)));assert.match(probe(j.review.video),/h264 ac3,6/);assert.equal(j.cleaned,true);
j.options={};const c=await e.clip(j.id,'original');console.log('player from the HDHomeRun address:',probe(c.file),fs.readdirSync(path.dirname(c.file)).length);assert.equal(fs.readdirSync(path.dirname(c.file)).length,1);await e.closeClip();
e.approve(j.id);await until('done');console.log(j.stored);e.stop();srv.close();await wait(300);fs.rmSync(R,{recursive:true,force:true});console.log('AC4 REAL PASSED')})().catch(x=>{console.error('FAIL',x);process.exit(1)});

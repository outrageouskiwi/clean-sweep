// preview, delete after approval, work folder on another drive, low space, .mkv
const {Engine}=require('/tmp/app/lib/engine');const fs=require('fs'),path=require('path'),assert=require('assert'),cp=require('child_process');
(async()=>{const R=fs.mkdtempSync('/tmp/t/ex-'),K=fs.mkdtempSync('/dev/shm/work-');for(const d of['w','r','lib'])fs.mkdirSync(R+'/'+d);
const e=new Engine({dataDir:R+'/d',scriptsDir:'/tmp/app/scripts',toolPath:'/tmp/cs/Comskip:'+process.env.PATH,settleMs:500,tickMs:200});await e.start();
const files=d=>cp.execSync(`cd "${d}" && find . -type f | sort`).toString().trim().split('\n').filter(Boolean);
const until=async(w,f)=>{for(let i=0;i<1500;i++){if(f())return;await new Promise(r=>setTimeout(r,100))}throw Error(w+JSON.stringify(e.state.jobs))};
await e.setSettings({watchDir:R+'/w',reviewDir:R+'/r',libraryShows:R+'/lib',workDir:K,video:'h264',audio:'copy',format:'mkv',checkCuts:true,minFreeGB:1e6});
assert.equal(e.state.settings.deleteWhen,'approved');
const src=R+'/w/Alfred S01E01.mpg';fs.copyFileSync('A.mpg',src);await until('job',()=>e.state.jobs[0]);const j=e.state.jobs[0];
await new Promise(r=>setTimeout(r,2500));assert.equal(j.step,'cut');assert(!e.live.size);assert.match(e.lowSpace,/Paused/);console.log(e.lowSpace);
await e.setSettings({minFreeGB:1});await until('preview',()=>j.hold);assert.equal(j.hold.kind,'preview');console.log('preview hold, work drive:',files(K));assert(files(K).length);
e.decide(j.id,'accept');await until('enc',()=>['encode','deliver','review'].includes(j.step));if(j.step==='encode')e.encodeNow(j.id);await until('review',()=>j.step==='review'&&!e.live.size);
assert(!j.hold);assert(fs.existsSync(src),'original kept until approved');assert(j.review.video.endsWith('.mkv'));console.log('in review:',files(R+'/r'),'work left:',files(K));
e.approve(j.id);await until('done',()=>j.step==='done'&&!e.live.size);assert(!fs.existsSync(src));assert.equal(files(K).length,0);console.log('library:',files(R+'/lib'),'\nreview:',files(R+'/r'));assert.equal(files(R+'/lib').length,2);
console.log(cp.execSync(`ffprobe -v error -show_entries stream=codec_name,codec_type -of csv=p=0 "${j.stored}"`).toString());
e.stop();fs.rmSync(R,{recursive:true});fs.rmSync(K,{recursive:true});console.log('EXTRA PASSED')})().catch(x=>{console.error('FAIL',x);process.exit(1)});

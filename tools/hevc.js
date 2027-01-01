// An HEVC recording whose picture is kept, and captions that look wrong: node hevc.js HEVC.ts [APP]. The recording needs captions; E.mpg and the rest are not used.
const fs=require('fs'),assert=require('assert'),cp=require('child_process');const [REC,APP='/tmp/app']=process.argv.slice(2),{Engine}=require(APP+'/lib/engine');
const codec=f=>cp.execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name','-of','csv=p=0',f],{encoding:'utf8'}).replace(/\s+/g,' ').trim();
(async()=>{const R=fs.mkdtempSync('/tmp/t/hv-'),wait=t=>new Promise(r=>setTimeout(r,t));for(const d of['d','r','s'])fs.mkdirSync(R+'/'+d);
for(const f of fs.readdirSync(APP+'/scripts'))if(f.endsWith('.py'))fs.copyFileSync(APP+'/scripts/'+f,R+'/s/'+f);
const mk=async()=>{const e=new Engine({dataDir:R+'/d',scriptsDir:R+'/s',toolPath:process.env.PATH,tickMs:200});await e.start();return e};const e=await mk(),h=(new Date().getHours()+5)%24,p=n=>String(n).padStart(2,'0');
await e.setSettings({reviewDir:R+'/r',cutCommercials:false,minFreeGB:0,nightStart:p(h)+':00',nightEnd:p((h+1)%24)+':00'});assert.equal(e.state.settings.keepHevc,true);
const add=async n=>{const f=R+'/'+n;fs.copyFileSync(REC,f);await e.addFile(f,true);return e.state.jobs.at(-1)},until=async(w,f)=>{for(let i=0;i<1500;i++){if(f())return;await wait(100)}throw Error(w+JSON.stringify(e.state.jobs,null,1))},idle=j=>!e.live.has(j.id);
const a=await add('A S01E01.ts');await until('kept',()=>a.step==='review'&&idle(a));assert.match(codec(a.review.video),/^hevc/);assert(a.review.srt);console.log('kept in daytime:',codec(a.review.video));
await e.setSettings({keepHevc:false});const b=await add('B S01E01.ts');await until('waits',()=>b.step==='encode'&&idle(b));await wait(600);assert.equal(b.step,'encode');assert(!e.view().jobs[1].keepsPicture);console.log('setting off: waits for the night');e.drop(b.id);
await e.setSettings({keepHevc:true});const s=R+'/s/captions.py';fs.writeFileSync(s,fs.readFileSync(s,'utf8').replace('"-data_field", "first"','"-data_field", "second"').replace('or "@@" in words','or True'));
const c=await add('C S01E01.ts');await until('odd',()=>c.hold&&idle(c));assert.equal(c.hold.kind,'oddcaptions');console.log(c.hold.text);e.decide(c.id,'nosrt');await until('no srt',()=>c.step==='review'&&idle(c));assert.equal(c.review.srt,null);
const d=await add('D S01E01.ts');await until('odd2',()=>d.hold&&idle(d));e.decide(d.id,'accept');await until('kept srt',()=>d.step==='review'&&idle(d));assert(d.review.srt);
e.stop();await wait(300);fs.rmSync(R,{recursive:true,force:true});console.log('HEVC PASSED')})().catch(x=>{console.error('FAIL',x);process.exit(1)});

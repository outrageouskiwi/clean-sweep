// the start-of-recording cases, plus redo
const {Engine}=require('/tmp/app/lib/engine');const fs=require('fs'),http=require('http'),assert=require('assert'),cp=require('child_process');
(async()=>{const R=fs.mkdtempSync('/tmp/t/st-');for(const d of['w','r'])fs.mkdirSync(R+'/'+d);
const srv=http.createServer((q,r)=>{const o='http://127.0.0.1:'+srv.address().port;if(q.url==='/recorded_files.json')return r.end(JSON.stringify([{Title:'E',PlayURL:o+'/p',EpisodeNumber:'S01E01',Filename:'E S01E01.mpg'}]));if(q.url==='/p')return fs.createReadStream('E.mpg').pipe(r);r.statusCode=404;r.end()});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const e=new Engine({dataDir:R+'/d',scriptsDir:'/tmp/app/scripts',toolPath:'/tmp/cs/Comskip:'+process.env.PATH,settleMs:500,tickMs:200});await e.start();
await e.setSettings({watchDir:R+'/w',reviewDir:R+'/r',video:'h264',deleteWhen:'done',hdhr:'127.0.0.1:'+srv.address().port});
const until=async(w,f)=>{for(let i=0;i<3000;i++){if(f())return;await new Promise(r=>setTimeout(r,100))}throw Error(w+JSON.stringify(e.state.jobs))};
fs.copyFileSync('D.mpg',R+'/w/D S01E01.mpg');fs.copyFileSync('A.mpg',R+'/w/A S01E01.mpg');const l=await e.listHdhr();e.importHdhr([l.recordings[0].id]);
const J=n=>e.state.jobs.find(j=>j.name[0]===n);await until('all',()=>['A','D','E'].every(n=>J(n)&&!e.live.has(J(n).id)&&(J(n).hold||['encode','review'].includes(J(n).step))));
console.log(['A','D','E'].map(n=>n+' '+J(n).report));console.log('A',J('A').hold,'\nD',J('D').hold,'\nE',J('E').hold);for(const n of['A','D','E'])assert(!J(n).hold);for(const n of['D','E'])assert.match(J(n).report,/Start found:[^\n]*0:00:53/);assert(!/Start found/.test(J('A').report));e.encodeNow(J('E').id);await until('rev',()=>J('E').step==='review'&&!e.live.has(J('E').id));const len=f=>+cp.execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${f}"`);const a=len(J('E').review.video);
await e.redo(J('E').id,63);e.encodeNow(J('E').id);await until('rev2',()=>{if(J('E').step==='encode')e.encodeNow(J('E').id);return J('E').step==='review'&&!e.live.has(J('E').id)});const b=len(J('E').review.video);console.log('length',a,'->',b);assert(a-b>8.9&&a-b<=10.6);
e.stop();srv.close();fs.rmSync(R,{recursive:true});console.log('START PASSED')})().catch(x=>{console.error('FAIL',x);process.exit(1)});

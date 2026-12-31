# command line, set and forget, .ts, originals, migration
cd /tmp/t; R=$(mktemp -d /tmp/t/cli-XXXX); mkdir -p $R/{w,r,lib,mov,orig,work,data}
export DVR_DATA=$R/data DVR_PATH=/tmp/cs/Comskip:$PATH CLEANSWEEP_RUNTIME=/tmp/lx/electron; C=/tmp/app/bin/cleansweep
node -e '
const http=require("http"),fs=require("fs");const now=Math.floor(Date.now()/1000);let extra=false;
const s=http.createServer((q,r)=>{const o="http://127.0.0.1:"+s.address().port,J=x=>r.end(JSON.stringify(x));
if(q.url==="/extra"){extra=true;return r.end()}
if(q.url==="/recorded_files.json")return J([{SeriesID:"C1",Title:"Night Show",Category:"series",EpisodesURL:o+"/e1"},{SeriesID:"MV9",Title:"Big Film",Category:"movie",EpisodesURL:o+"/e2"}]);
if(q.url==="/e1")return J([1,2,...(extra?[3]:[])].map(n=>({SeriesID:"C1",Title:"Night Show",EpisodeNumber:"S01E0"+n,Filename:"Night Show S01E0"+n+" [20260101-200"+n+"].mpg",StartTime:n,RecordEndTime:now-100,PlayURL:o+"/p"+n})));
if(q.url==="/e2")return J([{SeriesID:"MV9",Title:"Big Film",Category:"movie",OriginalAirdate:0,Filename:"Big Film.mpg",StartTime:9,PlayURL:o+"/p9"}]);
if(q.url[1]==="p")return fs.createReadStream(q.url==="/p3"?"A.mpg":"C.mpg").pipe(r);r.statusCode=404;r.end()});
s.listen(0,"127.0.0.1",()=>fs.writeFileSync(process.argv[1],String(s.address().port)))' $R/port & W=$!
sleep 1; P=$(cat $R/port); trap "kill $W; kill \$RUN 2>/dev/null" EXIT; set -e
# settings saved by 1.1.0
echo "{\"settings\":{\"watchDir\":\"$R/w\",\"reviewDir\":\"$R/r\",\"nasShows\":\"$R/lib\",\"nasMovies\":\"\",\"hdhr\":\"http://127.0.0.1:$P/recorded_files.html\",\"video\":\"h264\",\"audio\":\"copy\"},\"jobs\":[],\"known\":{}}" > $R/data/state.json
$C run > $R/run.log & RUN=$!; sleep 1.5
$C settings --json | grep -E 'libraryShows|deleteWhen|setupDone|nas' ; ! $C run 2>&1 | grep already
for kv in "libraryMovies $R/mov" "downloadDir $R/orig" "workDir $R/work" "autoApprove true" "minFreeGB 1"; do $C set $kv; done
! $C set bogus 1; ! $C set video vc1; ! $C set workDir $R/w
$C recordings; echo "- movies:"; $C recordings --movies; M=$($C recordings --movies | cut -d' ' -f1)
$C import $M --original; $C auto add "night show"; $C auto; sleep 2; $C status
test -f "$R/orig/Big Film.mpg" && cmp C.mpg "$R/orig/Big Film.mpg" && echo original identical
! $C import $M --original; sleep 1; ! ($C status | grep -v already)  || true
curl -s 127.0.0.1:$P/extra; $C check; sleep 1; $C status; kill -INT $RUN; wait $RUN || true; RUN=
test ! -e $R/data/control.sock; echo "stopped cleanly"
# unattended: one good .ts from the watch folder, the import, and one that looks off
cp E.mpg "$R/w/Odd One S01E05.mpg"; ffmpeg -v error -i A.mpg -c:v libx264 -preset ultrafast -a53cc 1 -c:a aac -f mpegts "$R/w/Modern S02E02.ts"
set +e; time $C run --once > $R/once.log; echo "exit $?"; cat $R/once.log; (cd $R; find . -type f | grep -v node | sort); $C history 30 | cut -c1-150
ffprobe -v error -show_entries stream=codec_name -of csv=p=0 "$R/lib/Modern/Season 02/Modern S02E02.mp4" | tr '\n' ' '; head -4 "$R/lib/Modern/Season 02/Modern S02E02.en.srt"

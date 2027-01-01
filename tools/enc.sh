cd /tmp/t; rm -rf enc; mkdir enc; ffmpeg -v error -y -t 6 -i A.mpg -map 0 -c copy -f mpegts enc/s.mpg
ffmpeg -v error -y -f lavfi -i testsrc2=s=320x240:r=30:d=5 -f lavfi -i "anoisesrc=d=5:r=48000,pan=5.1(side)|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0" -c:v mpeg2video -c:a ac3 -f mpegts enc/six.mpg
t(){ cp enc/$1.mpg enc/$1-$2-$3.mpg; python3 /tmp/app/scripts/encode.py --video $2 --audio $3 enc/$1-$2-$3.mpg >enc/o-$1-$2-$3 2>&1 || cat enc/o-$1-$2-$3 | tail -4
echo "$1 $2 $3 => $(ffprobe -v error -show_entries stream=codec_name,codec_tag_string,channels,pix_fmt -of csv=p=0 enc/$1-$2-$3.mp4 | tr '\n' ' ') cc=$(ffprobe -v error -select_streams v -show_frames enc/$1-$2-$3.mp4 | grep -c 'Closed Capt')"; }
for v in av1 h265 h264; do t s $v copy; done; for a in aac mp3 flac; do t s h264 $a; t six h264 $a; done; t six h265 copy; python3 /tmp/app/scripts/encode.py enc/s.mpg | tail -4; python3 /tmp/app/scripts/encode.py --video vc1 enc/six.mpg

import subprocess,sys,struct
# name, segments [(kind,secs)], captions
out,segs,cc=sys.argv[1],[x.split(':') for x in sys.argv[2].split(',')],sys.argv[3]=='cc'
W,H,R=320,240,30
parts=[];n=0;fl='';
for i,(k,s) in enumerate(segs):
    s=float(s)
    if k=='b': v=f"color=black:s={W}x{H}:r={R}:d={s}";a=f"anullsrc=r=48000:cl=stereo,atrim=duration={s}"
    elif k=='a': v=f"mandelbrot=s={W}x{H}:r={R}:start_scale={3-i%3},trim=duration={s},hue=h={i*70}";a=f"sine=f={300+i*90}:r=48000:d={s},volume=8dB"
    else: v=f"testsrc2=s={W}x{H}:r={R}:d={s},hue=s=0.5,drawbox=x=260:y=10:w=30:h=40:c=white:t=fill";a=f"anoisesrc=r=48000:a=0.1:d={s}"
    fl+=f"{v},setpts=PTS-STARTPTS,format=yuv420p,setsar=1[v{i}];{a},aformat=channel_layouts=stereo:sample_rates=48000,asetpts=PTS-STARTPTS[a{i}];"
fl+=''.join(f"[v{i}][a{i}]" for i in range(len(segs)))+f"concat=n={len(segs)}:v=1:a=1[v][a]"
subprocess.run(["ffmpeg","-v","error","-y","-filter_complex",fl,"-map","[v]","-c:v","mpeg2video","-b:v","2500k","-g","15","-bf","0",out+".m2v","-map","[a]","-c:a","ac3","-b:a","192k",out+".ac3"],check=True)
d=open(out+".m2v","rb").read()
if cc:
    def par(b): return b|0x80 if bin(b).count('1')%2==0 else b
    q=[]; frames=sum(float(s) for k,s in segs)*R
    def cmd(a,b): q.extend([(a,b),(a,b)])
    sched={}; t=2.0;k=0
    while t<frames/R-4:
        txt=f"LINE {k} AT {int(t)} SECONDS"; s=[(0x14,0x20),(0x14,0x20),(0x14,0x2e),(0x14,0x2e),(0x14,0x70),(0x14,0x70)]
        b=txt.encode()+(b'\0' if len(txt)%2 else b''); s+=[(b[i],b[i+1]) for i in range(0,len(b),2)]+[(0x14,0x2f)]*2
        for i,x in enumerate(s): sched[int(t*R)+i]=x
        for i in range(2): sched[int((t+3)*R)+i]=(0x14,0x2c)
        t+=5;k+=1
    res=bytearray();pos=0;f=0
    while True:
        i=d.find(b'\0\0\1\0',pos)
        if i<0: res+=d[pos:];break
        # insert user data before first slice of this picture
        j=d.find(b'\0\0\1\1',i); res+=d[pos:j]
        a,b=sched.get(f,(0,0))
        res+=b'\0\0\1\xb2GA94\x03'+bytes([0x41,0xff,0xfc,par(a),par(b)])+b'\xff'
        pos=j;f+=1
    d=bytes(res); open(out+".m2v","wb").write(d)
subprocess.run(["ffmpeg","-v","error","-y","-fflags","+genpts","-r",str(R),"-i",out+".m2v","-i",out+".ac3","-c","copy","-f","mpegts",out],check=True)

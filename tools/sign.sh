set -e
for a in arm64 x64; do (
 A="/tmp/pk/out/Clean Sweep-darwin-$a/Clean Sweep.app"
 /tmp/build/rc/bin/rcodesign sign "$A" > /tmp/pk/sign-$a.log 2>&1 || { tail -5 /tmp/pk/sign-$a.log; exit 1; }
 cd "$(dirname "$A")";  zip -qry -6 "/tmp/pk/Clean Sweep for Mac ($([ $a = arm64 ] && echo Apple silicon || echo Intel)).zip" "Clean Sweep.app" ) & done; wait

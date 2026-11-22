#!/bin/zsh
cd "$(dirname $0)"
S=${1:-../../../dist/Koppy.user.js}; OUT=${2:-cand}
for w in wikipedia commons bing amazon; do node sites.js "$S" $w > $TMPDIR/k29-$OUT-$w.json 2>&1; done
echo done > $TMPDIR/k29-$OUT-done

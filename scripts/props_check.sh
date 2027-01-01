#!/bin/sh
# Props through a save (needs a GPU): the viewer with STRATA_PROPS=1 and a
# store cuts scene 130's tree and quits while the cut parts still fall. A
# second run of the same store, which cuts nothing, must find the tree cut and
# the parts falling on, and each must come to rest and stand as a settled
# shape. A third must find them all standing: the shapes' memory is a section
# of the region's file (docs/2026-11-19-shapes-design.md, section 9, and
# docs/2026-12-31-props-solid-design.md, sections 6 and 7).
cd "$(dirname "$0")/.." || exit 1
. scripts/env.sh
OUT="${TMPDIR:-/tmp}/strata-props.$$"; mkdir -p "$OUT"
trap 'rm -rf "$OUT"' EXIT
(cd viewer && forge build --release > "$OUT/build.log" 2>&1) || { echo "FAIL: viewer build"; tail -20 "$OUT/build.log"; exit 1; }
run() { # log, extra environment...
  log="$1"; shift
  (cd viewer && env MARCH_PIN_MAIN=1 STRATA_HIDDEN=1 STRATA_OFFSCREEN=1 STRATA_PIXELS=1 STRATA_AUDIO=0 STRATA_SIZE=640x400 STRATA_RADIUS=4 STRATA_LEVELS=0 \
     STRATA_PROPS=1 STRATA_SCENE=130 STRATA_FRAMES=100 STRATA_SHOT="$OUT/shot.ppm" STRATA_STORE="$OUT/store" "$@" .march/build/release/strata_viewer > "$log" 2>&1) || { echo "FAIL: viewer run"; tail -20 "$log"; exit 1; }
}
run "$OUT/one.log" STRATA_CUT_AT=60 STRATA_CUT_DROP=110 STRATA_CUT_SIDE=50
run "$OUT/two.log" STRATA_FRAMES=700
run "$OUT/three.log"
grep '^shapes:' "$OUT/one.log" "$OUT/two.log" "$OUT/three.log" | sed "s|$OUT/||g"
grep -q '^shapes: .* 1 remembered' "$OUT/one.log" || { echo "FAIL: the first run cut no prop"; exit 1; }
n() { sed -n "s/^shapes:.* \([0-9]*\) $2.*/\1/p" "$OUT/$1.log"; } # log, word: the number before the word
loose=$(n one loose)
[ "${loose:-0}" -gt 0 ] || { echo "FAIL: nothing was falling when the first run quit"; exit 1; }
for r in two three; do
  [ "$(n $r loose)" = 0 ] || { echo "FAIL: run $r ends with $(n $r loose) parts not at rest"; exit 1; }
  [ "$(n $r remembered)" = $((1 + loose)) ] || { echo "FAIL: run $r remembers $(n $r remembered), not the cut prop and $loose fallen parts"; exit 1; }
  [ "$(n $r standing)" = $(($(n one standing) + loose)) ] || { echo "FAIL: run $r has $(n $r standing) shapes standing, not the $(n one standing) of the first run and $loose fallen parts"; exit 1; }
done
grep -q 'writes failed 0, files set aside 0' "$OUT/two.log" && grep -q 'writes failed 0, files set aside 0' "$OUT/three.log" || { echo "FAIL: a write failed or a file was set aside"; exit 1; }
echo "props_check: PASS"

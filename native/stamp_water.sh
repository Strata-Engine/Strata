#!/bin/sh
# forge decides whether to recompile a C source from its text alone, not from
# the headers it includes (GAPS S14). strata_noise.c includes strata_water.h,
# so it carries its hash; run this after editing it.
# `native/stamp_water.sh --check` fails when the stamp is stale.
cd "$(dirname "$0")" || exit 1
h=$( (shasum -a 256 2>/dev/null || sha256sum) < strata_water.h | cut -c1-16)
if [ "$1" = "--check" ]; then
  grep -q "#define STRATA_WATER_STAMP \"$h\"" strata_noise.c && exit 0
  echo "stale: native/strata_noise.c's STRATA_WATER_STAMP does not match strata_water.h; run native/stamp_water.sh"; exit 1
fi
sed "s/^#define STRATA_WATER_STAMP .*/#define STRATA_WATER_STAMP \"$h\"/" strata_noise.c > strata_noise.tmp && cat strata_noise.tmp > strata_noise.c && rm strata_noise.tmp
echo "stamp $h"

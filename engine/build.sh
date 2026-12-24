#!/usr/bin/env bash
# Rebuilds public/engine/{fairy.js,fairy.wasm}. Needs git and emscripten 4 (em++ on PATH).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="${WORK:-$(mktemp -d)}"
commit=4779441312a5ddfbee5e340ce46a6b95d23cd421
if [ ! -d "$work/fsf" ]; then
  git clone https://github.com/fairy-stockfish/Fairy-Stockfish "$work/fsf"
  git -C "$work/fsf" checkout -q "$commit"
  git -C "$work/fsf" apply "$here/single-thread.patch"
fi
cd "$work/fsf/src"
out="$here/../public/engine"; mkdir -p "$out"
em++ -std=c++17 -O3 -flto -DNDEBUG -DNNUE_EMBEDDING_OFF -DUSE_POPCNT -DIS_64BIT -I. \
  -msimd128 -fno-exceptions \
  "$here/entry.cpp" benchmark.cpp bitbase.cpp bitboard.cpp endgame.cpp evaluate.cpp material.cpp misc.cpp \
  movegen.cpp movepick.cpp pawns.cpp position.cpp psqt.cpp search.cpp thread.cpp timeman.cpp tt.cpp uci.cpp \
  ucioption.cpp tune.cpp syzygy/tbprobe.cpp nnue/evaluate_nnue.cpp nnue/features/half_ka_v2.cpp \
  nnue/features/half_ka_v2_variants.cpp partner.cpp parser.cpp piece.cpp variant.cpp xboard.cpp \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sINITIAL_MEMORY=64MB -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=4MB \
  -sFILESYSTEM=0 -sEXPORTED_RUNTIME_METHODS=ccall -sEXPORTED_FUNCTIONS=_engine_init,_engine_search \
  -o "$out/fairy.js"
ls -la "$out"

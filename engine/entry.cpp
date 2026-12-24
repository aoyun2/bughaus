// Silviant's entry point to Fairy-Stockfish: one synchronous, single-threaded search per call.
// It replaces main.cpp and the UCI loop, so no threads, SharedArrayBuffer or special HTTP headers are needed.
#include <emscripten/emscripten.h>

#include <algorithm>
#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>

#include "bitboard.h"
#include "endgame.h"
#include "piece.h"
#include "position.h"
#include "psqt.h"
#include "search.h"
#include "syzygy/tbprobe.h"
#include "thread.h"
#include "tt.h"
#include "uci.h"
#include "variant.h"
#include "evaluate.h"

using namespace Stockfish;

static std::string answer;

extern "C" {

EMSCRIPTEN_KEEPALIVE void engine_init(int hashMb) {
    static char  name[] = "silviant";
    static char* argv[] = {name};
    std::cout.setstate(std::ios::failbit);  // results are returned, not printed
    pieceMap.init();
    variants.init();
    CommandLine::init(1, argv);
    UCI::init(Options);
    Options["Use NNUE"]    = std::string("false");
    Options["Hash"]        = std::to_string(hashMb);
    Options["UCI_Variant"] = std::string("bughouse");
    Tune::init();
    PSQT::init(variants.find("bughouse")->second);
    Bitboards::init();
    Position::init();
    Bitbases::init();
    Endgames::init();
    Threads.set(1);
    Search::clear();
}

/// Searches `fen` for `nodes` nodes and returns one line per candidate: "<cp|mate> <score> <depth> <pv...>".
/// `fresh` empties the hash and histories first, which makes the result depend on the arguments alone.
EMSCRIPTEN_KEEPALIVE const char* engine_search(const char* fen, int chess960, int nodes, int lines, int fresh) {
    if (fresh)
    {
        Search::clear();
        // These caches hold values that also depend on earlier positions, so they go too.
        Threads.main()->pawnsTable    = Pawns::Table();
        Threads.main()->materialTable = Material::Table();
    }
    Options["MultiPV"] = std::to_string(lines);

    Position     pos;
    StateListPtr states(new std::deque<StateInfo>(1));
    pos.set(variants.find("bughouse")->second, fen, chess960, &states->back(), Threads.main());

    Search::LimitsType limits;
    limits.startTime = now();
    limits.nodes     = nodes;
    Threads.start_thinking(pos, states, limits, false);
    Threads.main()->wait_for_search_finished();

    std::ostringstream out;
    const auto&        roots = Threads.main()->rootMoves;
    const size_t       count = std::min<size_t>(lines, roots.size());
    for (size_t i = 0; i < count; ++i)
    {
        const auto& root = roots[i];
        Value       v    = root.score != -VALUE_INFINITE ? root.score : root.previousScore;
        if (v == -VALUE_INFINITE || root.pv.empty() || root.pv[0] == MOVE_NONE)
            continue;
        if (abs(v) < VALUE_MATE_IN_MAX_PLY)
            out << "cp " << v * 100 / PawnValueEg;
        else
            out << "mate " << (v > 0 ? VALUE_MATE - v + 1 : -VALUE_MATE - v) / 2;
        out << ' ' << Threads.main()->completedDepth;
        for (Move m : root.pv)
            out << ' ' << UCI::move(pos, m);
        out << '\n';
    }
    answer = out.str();
    return answer.c_str();
}
}

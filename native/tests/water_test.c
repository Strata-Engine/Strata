/* The pressure search on worlds of its own: a U-tunnel levels, chunks are
 * asked for as they are met, the moves lower the water's heights, a search
 * stops at its limit, a sea fills to its level and no higher, a cell the step
 * has changed takes no part, a chunk that is not loaded is told of once. */
#include <stdio.h>
#include "strata_water.h"

static int fails;
#define CHECK(c, what) do { if (!(c)) { printf("FAIL: %s\n", what); fails++; } } while (0)

/* 64 x 96 x 32 cells from (-32, -32, 0): 2 x 3 x 1 chunks; everything outside is rock, or not loaded */
#define NX 64
#define NY 96
#define NZ 32
static uint8_t world[NY][NZ][NX];
static int outside = WP_WALL;
static uint8_t *at(int x, int y, int z) { return &world[y + 32][z][x + 32]; }
static void fill(int x0, int y0, int z0, int x1, int y1, int z1, int c) {
    for (int y = y0; y <= y1; y++) for (int z = z0; z <= z1; z++) for (int x = x0; x <= x1; x++) *at(x, y, z) = (uint8_t)c;
}
static int asked;
/* run to the end, handing over the chunks it asks for */
static int run(wp_step *w) {
    static uint8_t ix[WP_VOL], table[256];
    for (int i = 0; i < 256; i++) table[i] = (uint8_t)i;
    for (;;) {
        int r = wp_run(w);
        if (r != 1) return r;
        asked++;
        int cx = w->need[0], cy = w->need[1], cz = w->need[2];
        if (cx < -1 || cx > 0 || cy < -1 || cy > 1 || cz != 0) { if (!wp_give(w, cx, cy, cz, outside == WP_ABSENT ? -1 : outside, NULL, NULL, NULL)) return -1; continue; }
        for (int i = 0; i < WP_VOL; i++) ix[i] = *at(32 * cx + i % 32, 32 * cy + i / 1024, i / 32 % 32);
        if (!wp_give(w, cx, cy, cz, 256, ix, table, NULL)) return -1;
    }
}
static int64_t sum(int heights) {
    int64_t t = 0;
    for (int y = -32; y < 64; y++) for (int z = 0; z < NZ; z++) for (int x = -32; x < 32; x++) {
        int c = *at(x, y, z), l = c >= 16 && c < 32 ? c & 15 : 0;
        t += heights ? (int64_t)8 * (y + 32) * l + l * (l - 1) / 2 : l;
    }
    return t;
}
static void apply(wp_step *w) {
    for (int i = 0; i < w->n_moves; i++) {
        const int64_t *m = w->moves + 5 * i;
        uint8_t *c = at((int)m[0], (int)m[1], (int)m[2]);
        if (m[4]) { CHECK(*c == 0, "only an empty cell becomes sea"); *c = WP_SEA; continue; }
        int l = (*c ? *c & 15 : 0) + (int)m[3];
        CHECK((*c == 0 || *c >= 16) && l >= 0 && l <= 8, "a level stays in its cell");
        *c = (uint8_t)(l ? 16 + l : 0);
    }
}
static int height(int x, int z) {
    int t = 0;
    for (int y = -32; y < 64; y++) { int c = *at(x, y, z); if (c >= 16) t += c & 15; }
    return t;
}
/* steps from (x, y, z) until nothing moves */
static int settle(int x, int y, int z, int cells, int sea_top) {
    for (int n = 0; n < 2000; n++) {
        wp_step *w = wp_open(cells, sea_top);
        int64_t before = sum(0), high = sum(1);
        wp_begin(w, 1, x, y, z);
        CHECK(run(w) == 0, "the search ends");
        int moves = w->n_moves, sea = w->level > -WP_NONE;
        apply(w);
        CHECK(w->visited <= cells, "no more cells than asked");
        wp_close(w);
        if (!sea) { CHECK(sum(0) == before, "the amount is kept"); CHECK(moves == 0 || sum(1) < high, "every move lowers the water"); }
        if (!moves) return n;
    }
    return -1;
}

int main(void) {
    /* a U across the chunk borders on x and y, one side full */
    memset(world, WP_WALL, sizeof world);
    fill(-20, -20, 4, -18, 40, 6, 0); fill(18, -20, 4, 20, 40, 6, 0); fill(-20, -20, 4, 20, -18, 6, 0);
    fill(-20, -20, 4, -18, 40, 6, 24); fill(-17, -20, 4, 20, -18, 6, 24);
    int n = settle(0, -19, 5, 2048, 1000000);
    CHECK(n > 0, "it comes to rest");
    CHECK(asked > 0, "it asks for chunks");
    int lo = 1000000, hi = 0;
    for (int x = 0; x < 3; x++) for (int z = 4; z < 7; z++) for (int s = 0; s < 2; s++) { int h = height(s ? 18 + x : x - 20, z); if (h < lo) lo = h; if (h > hi) hi = h; }
    CHECK(hi - lo <= 1, "both sides at one level");

    /* a cell the step has changed takes no part, and the head is told of */
    memset(world, WP_WALL, sizeof world);
    fill(0, 0, 0, 0, 9, 0, 24); fill(1, 0, 0, 2, 0, 0, 24); fill(2, 1, 0, 2, 9, 0, 0);
    wp_step *w = wp_open(64, 1000000);
    wp_take(w, 0, 9, 0);
    wp_begin(w, 1, 1, 0, 0);
    CHECK(run(w) == 0 && w->n_moves == 0 && w->blocked == 1, "a source already used is left alone, and looked for again");
    CHECK(wp_visited(w, 0, 5, 0) == 1 && wp_visited(w, 2, 3, 0) == 0, "full cells are visited, and no others");
    wp_begin(w, 2, 1, 0, 0);
    CHECK(run(w) == 0 && w->n_moves == 0 && w->blocked == 0, "another family's cells are walls");
    wp_close(w);
    CHECK(settle(1, 0, 0, 5, 1000000) >= 0, "a short search comes to rest");

    /* a tunnel from the sea: the sea on the left up to y = 9, a shaft on the right */
    memset(world, WP_WALL, sizeof world);
    fill(-20, 0, 0, -5, 9, 15, WP_SEA); fill(-20, 10, 0, -5, 20, 15, 0);
    fill(-4, 0, 3, 10, 0, 3, WP_SEA); fill(10, 1, 3, 10, 20, 3, 0);
    CHECK(settle(10, 0, 3, 2048, 9) >= 0, "it comes to rest");
    CHECK(*at(10, 9, 3) == WP_SEA && *at(10, 10, 3) == 0, "the shaft is sea to the sea's level and no higher");
    fill(10, 1, 3, 10, 20, 3, 0); *at(10, 1, 3) = 24; *at(10, 2, 3) = 19;
    int top = 2;
    CHECK(settle(10, 1, 3, 2048, 9) >= 0, "water over it comes to rest");
    while (*at(10, top + 1, 3) >= 16) top++;
    CHECK(top == 9 && *at(10, 9, 3) == 24, "water in the shaft is pushed to the sea's level");
    /* a sink beside the shaft's foot */
    fill(10, 1, 3, 10, 20, 3, 0); *at(11, 1, 3) = WP_SINK;
    CHECK(settle(10, 0, 3, 2048, 9) == 0, "a sea does not rise beside a sink");

    /* chunks that are not loaded */
    outside = WP_ABSENT;
    memset(world, WP_WALL, sizeof world);
    fill(28, 0, 5, 31, 3, 8, 24);
    w = wp_open(2048, 1000000);
    wp_begin(w, 1, 29, 1, 6);
    CHECK(run(w) == 0 && w->n_moves == 0 && w->n_edges == 1 && w->edges[0][0] == 31, "one cell is kept for the chunk that is missing");
    wp_close(w);
    if (!fails) printf("water_test: ok\n");
    return fails != 0;
}

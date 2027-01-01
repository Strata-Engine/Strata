/* strata_water.h -- pressure in connected water: the search Strata.Fluid runs
 * after a step's other rules, and the moves it finds. Included by
 * strata_noise.c, which every program that uses Strata lists.
 *
 * One handle serves one fluid step on one thread; there is no other state,
 * so steps may run on any worker. The world is not read from here: when a
 * search meets a chunk it has not been given it stops, says which, and goes
 * on from the same cell once `wp_x_give` has handed that chunk over.
 *
 * A cell is a class, one byte: 0 empty; 9 a sink; 10 a sea; 11 anything else
 * (a wall); 16 * f + l the flowing family f holding l eighths, f from 1.
 *
 * A cell at height y holding l eighths has its surface at 8y + l. A search
 * visits full cells (8 eighths of its family, or sea) through six faces, the
 * highest first and in the order met among equals. A source is a surface of
 * the body, an outlet a cell with room above or beside a full one. The lowest
 * outlet takes half the head from the highest source, and so on up and down,
 * while the head is two eighths or more: every move takes water from a height
 * and puts it at a lower one, and no cell both gives and takes.
 */
#ifndef STRATA_WATER_H
#define STRATA_WATER_H
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define WP_VOL 32768
#define WP_NONE 100000000
enum { WP_EMPTY = 0, WP_FULL = 8, WP_SINK = 9, WP_SEA = 10, WP_WALL = 11, WP_ABSENT = 12 };

/* What a search needs of a chunk: its cells' classes, and for each cell the
 * number of the search that last queued it, noted it as an outlet and as a
 * source, and whether any search visited it. NULL cells: not loaded. */
typedef struct { int cx, cy, cz; uint8_t *cells; } wp_chunk;
typedef struct { int x, y, z, next; } wp_node;
/* an outlet or a source: its surface, its place, what it holds; claim: an empty cell over a sea cell; drains: 1 beside a sink, 0 not, -1 not looked at */
typedef struct { int s, x, y, z, l, claim, drains, taken, moved; } wp_brim;
typedef struct { wp_brim *v; int n, cap; } wp_brims;

typedef struct {
    int max_cells, sea_top;
    wp_chunk *chunks; int n_chunks, cap_chunks;      /* open addressing on the chunk's place; cells == wp_free: an empty slot */
    wp_chunk last;                                     /* the chunk looked at last */
    int64_t *taken; int n_taken, cap_taken;          /* places of cells the step has changed, plus one; 0: an empty slot */
    /* the search under way */
    int no, family, y0, top, visited, phase, level, low, need[3];
    wp_node *nodes; int n_nodes, cap_nodes;
    int *first, *final;                              /* per height from y0: the first and last queued node plus one */
    wp_brims sources, outlets;
    int edges[8][3]; int n_edges;
    int64_t *moves; int n_moves, cap_moves;          /* 5 each: x, y, z, eighths, 1 to become sea */
    int blocked, broken;
} wp_step;

static uint8_t wp_free_mark;
#define WP_FREE (&wp_free_mark)

static int wp_grow(void **p, int *cap, int want, size_t each) {
    if (want <= *cap) return 1;
    int c = *cap ? *cap : 64;
    while (c < want) c *= 2;
    void *q = realloc(*p, (size_t)c * each);
    if (!q) return 0;
    *p = q; *cap = c;
    return 1;
}

/* ---- chunks ---- */
static unsigned wp_hash3(int x, int y, int z) {
    uint32_t h = (uint32_t)x * 73856093u ^ (uint32_t)y * 19349663u ^ (uint32_t)z * 83492791u;
    return h ^ h >> 15;
}
static wp_chunk *wp_slot(wp_step *w, int cx, int cy, int cz) {
    unsigned i = wp_hash3(cx, cy, cz) & (unsigned)(w->cap_chunks - 1);
    for (;; i = (i + 1) & (unsigned)(w->cap_chunks - 1)) {
        wp_chunk *c = &w->chunks[i];
        if (c->cells == WP_FREE || (c->cx == cx && c->cy == cy && c->cz == cz)) return c;
    }
}
static int wp_chunks_room(wp_step *w) {
    if (w->n_chunks * 2 < w->cap_chunks) return 1;
    wp_chunk *old = w->chunks;
    int n = w->cap_chunks;
    wp_chunk *v = malloc((size_t)n * 2 * sizeof *v);
    if (!v) return 0;
    for (int i = 0; i < n * 2; i++) v[i].cells = WP_FREE;
    w->chunks = v; w->cap_chunks = n * 2;
    for (int i = 0; i < n; i++) if (old[i].cells != WP_FREE) *wp_slot(w, old[i].cx, old[i].cy, old[i].cz) = old[i];
    free(old);
    return 1;
}
/* the chunk holding a cell; 0 and the need noted when it has not been given */
static int wp_at(wp_step *w, int x, int y, int z) {
    int cx = x >> 5, cy = y >> 5, cz = z >> 5;
    if (w->last.cells != WP_FREE && w->last.cx == cx && w->last.cy == cy && w->last.cz == cz) return 1;
    wp_chunk *c = wp_slot(w, cx, cy, cz);
    if (c->cells == WP_FREE) { w->need[0] = cx; w->need[1] = cy; w->need[2] = cz; return 0; }
    w->last = *c;
    return 1;
}
static int wp_index(int x, int y, int z) { return (x & 31) + 32 * ((z & 31) + 32 * (y & 31)); }

/* What the cell is to the search's family: 0..8 its level, or a class from WP_SINK up. Its chunk has been given. */
static int wp_look(wp_step *w, int x, int y, int z) {
    wp_at(w, x, y, z);
    if (!w->last.cells) return WP_ABSENT;
    int c = w->last.cells[wp_index(x, y, z)];
    if (c >= 16) return c >> 4 == w->family ? (c & 15) : WP_WALL;
    if (c == WP_SEA && y > w->sea_top) return WP_SINK;      /* above the seas' top a sea block swallows */
    return c;
}
/* the search's number for a cell in one of the marks (1 queued, 2 outlet, 3 source, 4 visited); its chunk is loaded */
static uint8_t *wp_mark(wp_step *w, int which, int x, int y, int z) {
    wp_at(w, x, y, z);
    return w->last.cells + which * WP_VOL + wp_index(x, y, z);
}

/* ---- cells the step has changed ---- */
static int64_t wp_place(int x, int y, int z) {
    return ((((int64_t)x + 524288) << 40) | (((int64_t)y + 524288) << 20) | ((int64_t)z + 524288)) + 1;
}
static int64_t *wp_taken_slot(wp_step *w, int64_t p) {
    uint64_t h = (uint64_t)p * 0x9E3779B97F4A7C15ull;
    int i = (int)(h >> 40) & (w->cap_taken - 1);
    while (w->taken[i] && w->taken[i] != p) i = (i + 1) & (w->cap_taken - 1);
    return &w->taken[i];
}
static int wp_take(wp_step *w, int x, int y, int z) {
    if (w->n_taken * 2 >= w->cap_taken) {
        int64_t *old = w->taken;
        int n = w->cap_taken;
        int64_t *v = calloc((size_t)n * 2, sizeof *v);
        if (!v) return 0;
        w->taken = v; w->cap_taken = n * 2;
        for (int i = 0; i < n; i++) if (old[i]) *wp_taken_slot(w, old[i]) = old[i];
        free(old);
    }
    int64_t *s = wp_taken_slot(w, wp_place(x, y, z));
    if (!*s) { *s = wp_place(x, y, z); w->n_taken++; }
    return 1;
}
static int wp_is_taken(wp_step *w, int x, int y, int z) { return *wp_taken_slot(w, wp_place(x, y, z)) != 0; }

/* ---- the search ---- */
static void wp_queue(wp_step *w, int x, int y, int z) {
    uint8_t *m = wp_mark(w, 1, x, y, z);
    if (*m == w->no) return;
    if (!wp_grow((void **)&w->nodes, &w->cap_nodes, w->n_nodes + 1, sizeof *w->nodes)) { w->broken = 1; return; }
    *m = (uint8_t)w->no;
    int i = w->n_nodes++, b = y - w->y0;
    w->nodes[i] = (wp_node){ x, y, z, 0 };
    if (w->final[b]) w->nodes[w->final[b] - 1].next = i + 1; else w->first[b] = i + 1;
    w->final[b] = i + 1;
    if (b > w->top) w->top = b;
}
static void wp_note(wp_step *w, int which, int x, int y, int z, int l, int claim) {
    wp_brims *b = which == 2 ? &w->outlets : &w->sources;
    uint8_t *m = wp_mark(w, which, x, y, z);
    if (*m == w->no) return;
    if (!wp_grow((void **)&b->v, &b->cap, b->n + 1, sizeof *b->v)) { w->broken = 1; return; }
    *m = (uint8_t)w->no;
    b->v[b->n++] = (wp_brim){ 8 * y + l, x, y, z, l, claim, -1, wp_is_taken(w, x, y, z), 0 };
    if (which == 2) { int s = claim ? 8 * y + 7 : 8 * y + l; if (s < w->low) w->low = s; }
}
/* the full cell (x, y, z) touches the chunk holding (tx, ty, tz), which is not loaded: kept once a chunk, for at most 8 */
static void wp_edge(wp_step *w, int x, int y, int z, int tx, int ty, int tz) {
    if (w->n_edges >= 8) return;
    for (int i = 0; i < w->n_edges; i++) {
        const int *e = w->edges[i];
        static const int d[6][3] = { { -1, 0, 0 }, { 1, 0, 0 }, { 0, -1, 0 }, { 0, 1, 0 }, { 0, 0, -1 }, { 0, 0, 1 } };
        for (int k = 0; k < 6; k++)
            if ((e[0] + d[k][0]) >> 5 == tx >> 5 && (e[1] + d[k][1]) >> 5 == ty >> 5 && (e[2] + d[k][2]) >> 5 == tz >> 5) return;
    }
    int *e = w->edges[w->n_edges++];
    e[0] = x; e[1] = y; e[2] = z;
}
/* are the chunks of a cell's six neighbours known? */
static int wp_around(wp_step *w, int x, int y, int z) {
    int lx = x & 31, ly = y & 31, lz = z & 31;
    if (lx == 0 && !wp_at(w, x - 1, y, z)) return 0;
    if (lx == 31 && !wp_at(w, x + 1, y, z)) return 0;
    if (ly == 0 && !wp_at(w, x, y - 1, z)) return 0;
    if (ly == 31 && !wp_at(w, x, y + 1, z)) return 0;
    if (lz == 0 && !wp_at(w, x, y, z - 1)) return 0;
    if (lz == 31 && !wp_at(w, x, y, z + 1)) return 0;
    return wp_at(w, x, y, z);
}
static void wp_visit(wp_step *w, int x, int y, int z) {
    static const int side[4][2] = { { -1, 0 }, { 1, 0 }, { 0, -1 }, { 0, 1 } };
    int sea = wp_look(w, x, y, z) == WP_SEA;
    int up = wp_look(w, x, y + 1, z);
    if (up == WP_FULL || up == WP_SEA) wp_queue(w, x, y + 1, z);
    else {
        if (up == WP_ABSENT) wp_edge(w, x, y, z, x, y + 1, z);
        if (up < WP_FULL) wp_note(w, 2, x, y + 1, z, up, sea && up == 0);
        if (sea) { if (8 * y + 8 > w->level) w->level = 8 * y + 8; }
        else if (up > 0 && up < WP_FULL) wp_note(w, 3, x, y + 1, z, up, 0);
        else wp_note(w, 3, x, y, z, 8, 0);
    }
    /* once an outlet below the sea's level is known there is no more to learn from the sea, and it may be wide */
    int onward = !sea || w->level <= w->low;
    for (int i = 0; i < 4; i++) {
        int tx = x + side[i][0], tz = z + side[i][1], c = wp_look(w, tx, y, tz);
        if (c == WP_FULL || (c == WP_SEA && onward)) wp_queue(w, tx, y, tz);
        else if (c == WP_ABSENT) wp_edge(w, x, y, z, tx, y, tz);
        else if (c < WP_FULL && !sea) wp_note(w, 2, tx, y, tz, c, 0);      /* beside a sea the sea's own rule serves it */
    }
    int under = wp_look(w, x, y - 1, z);
    if (under == WP_FULL || (under == WP_SEA && onward)) wp_queue(w, x, y - 1, z);
    else if (under == WP_ABSENT) wp_edge(w, x, y, z, x, y - 1, z);
}

/* ---- the moves ---- */
static int wp_order(const wp_brim *a, const wp_brim *b) {
    if (a->y != b->y) return a->y < b->y ? -1 : 1;
    if (a->z != b->z) return a->z < b->z ? -1 : 1;
    return a->x < b->x ? -1 : a->x > b->x;
}
static int wp_lowest(const void *p, const void *q) {
    const wp_brim *a = p, *b = q;
    return a->s != b->s ? (a->s < b->s ? -1 : 1) : wp_order(a, b);
}
static int wp_highest(const void *p, const void *q) {
    const wp_brim *a = p, *b = q;
    return a->s != b->s ? (a->s > b->s ? -1 : 1) : wp_order(a, b);
}
/* Is a cell a sink's: beside one, or over at most eight empty cells down to one that is? -1: a chunk is needed to say. */
static int wp_drains(wp_step *w, int x, int y, int z) {
    for (int n = 0; ; n++) {
        if (!wp_around(w, x, y, z)) return -1;
        int under = wp_look(w, x, y - 1, z);
        if (under == WP_SINK || wp_look(w, x - 1, y, z) == WP_SINK || wp_look(w, x + 1, y, z) == WP_SINK
            || wp_look(w, x, y, z - 1) == WP_SINK || wp_look(w, x, y, z + 1) == WP_SINK) return 1;
        if (n >= 8 || under != WP_EMPTY) return 0;
        y--;
    }
}
static void wp_move(wp_step *w, const wp_brim *a) {
    if (!a->moved) return;
    if (!wp_grow((void **)&w->moves, &w->cap_moves, 5 * (w->n_moves + 1), sizeof *w->moves)) { w->broken = 1; return; }
    int64_t *m = w->moves + 5 * w->n_moves++;
    m[0] = a->x; m[1] = a->y; m[2] = a->z; m[3] = a->moved; m[4] = a->claim;
}
/* The lowest outlet from the highest source. A source that runs out hands the
 * outlet on to the next, an outlet that is full hands the source on, and a
 * pair that has halved its head is done. [moved] is what a cell has gained so
 * far, so a surface is s + moved. 1 done, 0 a chunk is needed first (it is
 * then run again from the start). */
static int wp_match(wp_step *w) {
    int s = 0;
    for (int i = 0; i < w->outlets.n; i++) w->outlets.v[i].moved = 0;
    for (int i = 0; i < w->sources.n; i++) w->sources.v[i].moved = 0;
    for (int i = 0; i < w->outlets.n; i++) {
        wp_brim *o = &w->outlets.v[i];
        if (o->taken) continue;
        if (o->claim) {
            if (o->s + 8 > w->level) continue;
            if (o->drains < 0 && (o->drains = wp_drains(w, o->x, o->y, o->z)) < 0) return 0;
            if (!o->drains) o->moved = 8;
            continue;
        }
        for (; s < w->sources.n; s++) {
            wp_brim *from = &w->sources.v[s];
            int head = from->s + from->moved - o->s - o->moved, m = head / 2;
            if (from->taken) continue;
            if (head < 2 || from->s + from->moved < w->level) break;
            if (m > from->l + from->moved) m = from->l + from->moved;
            if (m > 8 - o->l - o->moved) m = 8 - o->l - o->moved;
            from->moved -= m; o->moved += m;
            if (o->l + o->moved == 8) break;
            if (from->l + from->moved > 0) { s++; break; }
        }
        if (s < w->sources.n && w->sources.v[s].l + w->sources.v[s].moved == 0) s++;
        if (w->level > o->s + o->moved && o->l + o->moved < 8) {
            if (o->drains < 0 && (o->drains = wp_drains(w, o->x, o->y, o->z)) < 0) return 0;
            int m = w->level - o->s - o->moved;
            if (m > 8 - o->l - o->moved) m = 8 - o->l - o->moved;
            if (!o->drains) o->moved += m;
        } else if (!o->moved && w->level <= o->s) break;      /* every outlet left is at least as high */
    }
    w->n_moves = 0;
    for (int i = 0; i < w->sources.n; i++) wp_move(w, &w->sources.v[i]);
    for (int i = 0; i < w->outlets.n; i++) wp_move(w, &w->outlets.v[i]);
    w->blocked = 0;
    if (w->n_moves == 0) {
        /* no move, with a head whose cells the step had already changed: worth another look next step */
        int high = -WP_NONE, low = WP_NONE, any = 0;
        for (int i = 0; i < w->sources.n; i++) { if (w->sources.v[i].s > high) high = w->sources.v[i].s; any |= w->sources.v[i].taken; }
        for (int i = 0; i < w->outlets.n; i++) { any |= w->outlets.v[i].taken; if (!w->outlets.v[i].claim && w->outlets.v[i].s < low) low = w->outlets.v[i].s; }
        w->blocked = any && low < WP_NONE && (high - low >= 2 || w->level - low >= 1);
    }
    for (int i = 0; i < w->n_moves; i++) if (!wp_take(w, (int)w->moves[5 * i], (int)w->moves[5 * i + 1], (int)w->moves[5 * i + 2])) w->broken = 1;
    return 1;
}

/* ---- the handle ---- */
static void wp_close(wp_step *w) {
    if (!w) return;
    if (w->chunks) for (int i = 0; i < w->cap_chunks; i++) if (w->chunks[i].cells != WP_FREE) free(w->chunks[i].cells);
    free(w->chunks); free(w->taken); free(w->nodes); free(w->first); free(w->final);
    free(w->sources.v); free(w->outlets.v); free(w->moves); free(w);
}
static wp_step *wp_open(int max_cells, int sea_top) {
    wp_step *w = calloc(1, sizeof *w);
    if (!w) return NULL;
    w->max_cells = max_cells < 1 ? 1 : max_cells > 1000000 ? 1000000 : max_cells;
    w->sea_top = sea_top;
    w->cap_chunks = 64; w->cap_taken = 1024;
    w->chunks = malloc(64 * sizeof *w->chunks);
    w->taken = calloc(1024, sizeof *w->taken);
    /* no cell visited is further than max_cells from the first, and none queued is more than one beyond */
    w->first = calloc((size_t)w->max_cells * 2 + 3, sizeof *w->first);
    w->final = calloc((size_t)w->max_cells * 2 + 3, sizeof *w->final);
    if (w->chunks) for (int i = 0; i < 64; i++) w->chunks[i].cells = WP_FREE;
    w->last.cells = WP_FREE;
    if (!w->chunks || !w->taken || !w->first || !w->final) { wp_close(w); return NULL; }
    return w;
}
/* Hand over a chunk: [cls] below 0 not loaded, 0..255 one class throughout, 256 the class table[ix[i]] of each cell. Cells set in [marks] (4096 bytes, one bit a cell) are walls. */
static int wp_give(wp_step *w, int cx, int cy, int cz, int cls, const uint8_t *ix, const uint8_t *table, const uint8_t *marks) {
    if (!wp_chunks_room(w)) return 0;
    wp_chunk *c = wp_slot(w, cx, cy, cz);
    if (c->cells != WP_FREE) return 1;
    uint8_t *cells = NULL;
    if (cls >= 0) {
        if (!(cells = calloc(5, WP_VOL))) return 0;
        if (cls < 256) memset(cells, cls, WP_VOL);
        else for (int i = 0; i < WP_VOL; i++) cells[i] = table[ix[i]];
        if (marks) for (int i = 0; i < WP_VOL; i++) if (marks[i >> 3] >> (i & 7) & 1) cells[i] = WP_WALL;
    }
    *c = (wp_chunk){ cx, cy, cz, cells };
    w->n_chunks++;
    w->last.cells = WP_FREE;
    return 1;
}
/* Begin a search for family [family] at the full cell (x, y, z). At most 255 a handle. */
static int wp_begin(wp_step *w, int family, int x, int y, int z) {
    if (w->no >= 255) return 0;
    w->no++;
    w->family = family; w->y0 = y - w->max_cells - 1; w->top = w->max_cells + 1;
    w->visited = w->phase = w->n_nodes = w->sources.n = w->outlets.n = w->n_edges = w->n_moves = w->blocked = 0;
    w->level = -WP_NONE; w->low = WP_NONE;
    memset(w->first, 0, ((size_t)w->max_cells * 2 + 3) * sizeof *w->first);
    memset(w->final, 0, ((size_t)w->max_cells * 2 + 3) * sizeof *w->final);
    w->need[0] = x; w->need[1] = y; w->need[2] = z;      /* the first cell, queued once its chunk is known */
    return 1;
}
/* Go on with the search: 1 a chunk is needed (`need`), 0 done, -1 out of memory. */
static int wp_run(wp_step *w) {
    if (w->phase == 0) {
        int x = w->need[0], y = w->need[1], z = w->need[2];
        w->phase = 1;
        if (!wp_grow((void **)&w->nodes, &w->cap_nodes, 1, sizeof *w->nodes)) return -1;
        w->nodes[0] = (wp_node){ x, y, z, 0 };
        w->n_nodes = 1; w->first[w->top] = w->final[w->top] = 1;
    }
    while (w->phase == 1) {
        while (w->top >= 0 && !w->first[w->top]) w->top--;
        if (w->top < 0 || w->visited >= w->max_cells) { w->phase = 2; break; }
        int b = w->top;
        wp_node n = w->nodes[w->first[b] - 1];
        if (!wp_around(w, n.x, n.y, n.z)) return 1;      /* nothing has changed yet: the visit begins again */
        w->first[b] = n.next;
        if (!n.next) w->final[b] = 0;
        if (!w->last.cells) continue;
        *wp_mark(w, 1, n.x, n.y, n.z) = (uint8_t)w->no;
        *wp_mark(w, 4, n.x, n.y, n.z) = 1;
        w->visited++;
        wp_visit(w, n.x, n.y, n.z);
        if (w->broken) return -1;
    }
    if (w->phase == 2) {
        if (w->outlets.n > 1) qsort(w->outlets.v, (size_t)w->outlets.n, sizeof *w->outlets.v, wp_lowest);
        if (w->sources.n > 1) qsort(w->sources.v, (size_t)w->sources.n, sizeof *w->sources.v, wp_highest);
        w->phase = 3;
    }
    if (w->phase == 3) { if (!wp_match(w)) return 1; w->phase = 4; }
    return w->broken ? -1 : 0;
}
static int wp_visited(wp_step *w, int x, int y, int z) {
    if (!wp_at(w, x, y, z) || !w->last.cells) return 0;
    return *wp_mark(w, 4, x, y, z);
}

/* ---- what March calls: a handle is a pointer in an Int, 0 none; an array its heap object, its length at +16 and its data at +32 ---- */
#define WP(h) ((wp_step *)(intptr_t)(h))
int64_t wp_x_open(int64_t cells, int64_t sea_top) { return (int64_t)(intptr_t)wp_open((int)(cells > 1000000 ? 1000000 : cells), (int)sea_top); }
int64_t wp_x_close(int64_t h) { wp_close(WP(h)); return 1; }
int64_t wp_x_take(int64_t h, int64_t x, int64_t y, int64_t z) { return wp_take(WP(h), (int)x, (int)y, (int)z); }
int64_t wp_x_begin(int64_t h, int64_t family, int64_t x, int64_t y, int64_t z) { return wp_begin(WP(h), (int)family, (int)x, (int)y, (int)z); }
int64_t wp_x_run(int64_t h) { return wp_run(WP(h)); }
int64_t wp_x_need(int64_t h, int64_t which) { return which < 0 || which > 2 ? 0 : WP(h)->need[which]; }
int64_t wp_x_give(int64_t h, int64_t cx, int64_t cy, int64_t cz, int64_t cls, void *ix, void *table, void *marks) {
    if (cls >= 256 && (*(int64_t *)((char *)ix + 16) < WP_VOL || *(int64_t *)((char *)table + 16) < 256)) return 0;
    return wp_give(WP(h), (int)cx, (int)cy, (int)cz, (int)cls, (uint8_t *)ix + 32, (uint8_t *)table + 32,
                   *(int64_t *)((char *)marks + 16) >= WP_VOL / 8 ? (uint8_t *)marks + 32 : NULL);
}
int64_t wp_x_visited(int64_t h, int64_t x, int64_t y, int64_t z) { return wp_visited(WP(h), (int)x, (int)y, (int)z); }
/* How the search ended: 0 how many cells it moved water in or out of, 1 whether a head was left for next step, 2 how many cells touch chunks that are not loaded, 3 cells visited. */
int64_t wp_x_found(int64_t h, int64_t which) {
    const wp_step *w = WP(h);
    return which == 0 ? w->n_moves : which == 1 ? w->blocked : which == 2 ? w->n_edges : w->visited;
}
/* field [f] of moved cell [i] (x, y, z, eighths gained, 1 when it becomes sea), of edge cell [i] (x, y, z) */
int64_t wp_x_moved(int64_t h, int64_t i, int64_t f) { return i < 0 || i >= WP(h)->n_moves || f < 0 || f > 4 ? 0 : WP(h)->moves[5 * i + f]; }
int64_t wp_x_edge(int64_t h, int64_t i, int64_t f) { return i < 0 || i >= WP(h)->n_edges || f < 0 || f > 2 ? 0 : WP(h)->edges[i][f]; }
#endif

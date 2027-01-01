/* The far map: how high the ground stands, for light in the far field.
 *
 * For each level of chunks (0, the near field's, to the coarsest) a square of
 * columns, each with the height of its highest solid voxel, in voxels of that
 * level, and that voxel's light class. A column's place is its coordinate
 * modulo the square's size, so the square follows the stream without moving
 * anything. Each column of chunks says which it is and which chunks of it are
 * held, so a reader never takes an old column for a new one.
 *
 * This side keeps what every chunk held gives, since the chunks over and under
 * one another come and go one at a time; sf_build makes a chunk column's part
 * of the map from them, with its half-size copies (each cell the highest of
 * the four under it). strata_vk.c copies the parts that changed to the GPU;
 * shaders/far_walk.glsl walks rays over them.
 * docs/2026-12-31-far-field-light-design.md */
#ifndef STRATA_FAR_H
#define STRATA_FAR_H
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define SF_LEVELS 9        /* chunk levels 0..8 */
#define SF_COPIES 6        /* the heights and their half-size copies: 32 columns a chunk, 16, ... 1 */
#define SF_TOPS 1365       /* a chunk column's heights in all copies, one after another */
#define SF_ZERO 32768      /* a stored height is the top plus this; 0 is no solid voxel */

/* What one chunk gives: for each of its 32 x 32 columns how high its solid voxels reach, 1..32 (0: none), and the class of the highest. */
typedef struct { uint8_t top[1024], cls[1024]; } SfTops;
/* one chunk held: [all] 32 or 0 when every column is alike and [tops] is NULL */
typedef struct { int32_t cy; uint8_t all, all_cls; SfTops *tops; } SfChunk;
typedef struct { int32_t cx, cz, n, cap; SfChunk *held; uint32_t sum; uint8_t dirty; } SfCol;
typedef struct { int n, levels; SfCol *cols; uint32_t *dirty; uint32_t ndirty; } SfMap;
/* which chunks of a column are held: cy from lo up to, not with, hi */
typedef struct { int32_t cx, cz, lo, hi; } SfOwner;

static inline int sf_wrap(int v, int n) { int m = v % n; return m < 0 ? m + n : m; }

/* Read a chunk's light classes: 32768 bytes by its flat index, or NULL and
 * the one class of every voxel. [solid] says which classes stop the sun.
 * Returns 32 or 0 for a chunk all of whose columns are alike, with its class
 * in all_cls, else -1 with out filled in. */
static int sf_digest(const uint8_t *bytes, int uniform, const uint8_t *solid, SfTops *out, uint8_t *all_cls) {
    *all_cls = 0;
    if (!bytes) {
        if (uniform <= 0 || uniform > 255 || !solid[uniform]) return 0;
        *all_cls = (uint8_t)uniform;
        return 32;
    }
    /* The columns with nothing solid yet, from the top row down. A row of air
     * (class 0 all along, which is never solid) is passed over eight at a time. */
    uint16_t open[1024];
    int left = 1024;
    memset(out, 0, sizeof *out);
    for (int i = 0; i < 1024; i++) open[i] = (uint16_t)i;
    for (int y = 31; y >= 0 && left > 0; y--) {
        const uint8_t *row = bytes + y * 1024;
        uint64_t any = 0;
        for (int i = 0; i < 1024; i += 8) { uint64_t w; memcpy(&w, row + i, 8); any |= w; }
        if (!any) continue;
        int kept = 0;
        for (int k = 0; k < left; k++) {
            int i = open[k];
            if (solid[row[i]]) { out->top[i] = (uint8_t)(y + 1); out->cls[i] = row[i]; }
            else open[kept++] = (uint16_t)i;
        }
        left = kept;
    }
    return left == 1024 ? 0 : -1;
}

static void sf_close(SfMap *m) {
    if (m->cols) for (int i = 0; i < m->n * m->n * m->levels; i++) {
        for (int k = 0; k < m->cols[i].n; k++) free(m->cols[i].held[k].tops);
        free(m->cols[i].held);
    }
    free(m->cols); free(m->dirty);
    memset(m, 0, sizeof *m);
}
/* A map of [levels] levels, [n] chunks a side. */
static int sf_open(SfMap *m, int n, int levels) {
    memset(m, 0, sizeof *m);
    if (n < 1 || levels < 1 || levels > SF_LEVELS) return 0;
    size_t cols = (size_t)n * (size_t)n * (size_t)levels;
    m->cols = calloc(cols, sizeof *m->cols);
    m->dirty = malloc(cols * sizeof *m->dirty);
    if (!m->cols || !m->dirty) { sf_close(m); return 0; }
    m->n = n; m->levels = levels;
    return 1;
}
static void sf_touch(SfMap *m, uint32_t at) {
    if (!m->cols[at].dirty) { m->cols[at].dirty = 1; m->dirty[m->ndirty++] = at; }
}
static uint32_t sf_at(const SfMap *m, int level, int cx, int cz) {
    return (uint32_t)(sf_wrap(cx, m->n) + m->n * (sf_wrap(cz, m->n) + m->n * level));
}

/* The chunk (cx, cy, cz) of [level] is held, with what sf_digest found; [tops]
 * is taken over (NULL for a chunk whose columns are alike). A column of chunks
 * that takes another's place forgets it: the newest wins, as in the light
 * volume. Returns 0, taking nothing, when there is no memory. */
static int sf_put(SfMap *m, int level, int cx, int cy, int cz, int all, uint8_t all_cls, SfTops *tops) {
    if (level < 0 || level >= m->levels) return 0;
    uint32_t at = sf_at(m, level, cx, cz);
    SfCol *c = &m->cols[at];
    if (c->n && (c->cx != cx || c->cz != cz)) {
        for (int k = 0; k < c->n; k++) free(c->held[k].tops);
        c->n = 0;
    }
    int k = 0;
    while (k < c->n && c->held[k].cy != cy) k++;
    if (k == c->n) {
        if (c->n == c->cap) {
            int cap = c->cap ? c->cap * 2 : 4;
            SfChunk *grown = realloc(c->held, (size_t)cap * sizeof *grown);
            if (!grown) return 0;
            c->held = grown; c->cap = cap;
        }
        c->n++;
    } else free(c->held[k].tops);
    c->cx = cx; c->cz = cz;
    c->held[k] = (SfChunk){ cy, (uint8_t)(tops ? 0 : (all > 0 ? 32 : 0)), all_cls, tops };
    sf_touch(m, at);
    return 1;
}
/* The chunk is held no more, if its column is still this one's. */
static void sf_drop(SfMap *m, int level, int cx, int cy, int cz) {
    if (level < 0 || level >= m->levels) return;
    uint32_t at = sf_at(m, level, cx, cz);
    SfCol *c = &m->cols[at];
    if (c->cx != cx || c->cz != cz) return;
    for (int k = 0; k < c->n; k++) if (c->held[k].cy == cy) {
        free(c->held[k].tops);
        c->held[k] = c->held[--c->n];
        sf_touch(m, at);
        return;
    }
}

/* Make column [at]'s part of the map: its heights, copy after copy, its
 * classes and its owner. Returns 0 when all of it is as it was last made. */
static int sf_build(SfMap *m, uint32_t at, uint16_t *tops, uint8_t *cls, SfOwner *own) {
    SfCol *c = &m->cols[at];
    memset(tops, 0, SF_TOPS * sizeof *tops);
    memset(cls, 0, 1024);
    *own = c->n ? (SfOwner){ c->cx, c->cz, 0, 0 } : (SfOwner){ 0, 0, 0, 0 };
    for (int k = 0; k < c->n; k++) {
        const SfChunk *h = &c->held[k];
        if (own->hi == own->lo) { own->lo = h->cy; own->hi = h->cy + 1; }
        if (h->cy < own->lo) own->lo = h->cy;
        if (h->cy + 1 > own->hi) own->hi = h->cy + 1;
        int base = h->cy * 32 + SF_ZERO;
        if (!h->tops && !h->all) continue;
        for (int i = 0; i < 1024; i++) {
            int t = h->tops ? h->tops->top[i] : 32;
            if (!t) continue;
            t += base;
            if (t < 1) t = 1;
            if (t > 65535) t = 65535;
            if (t > tops[i]) { tops[i] = (uint16_t)t; cls[i] = h->tops ? h->tops->cls[i] : h->all_cls; }
        }
    }
    const uint16_t *from = tops;
    uint16_t *to = tops + 1024;
    for (int side = 16; side >= 1; side >>= 1) {
        for (int z = 0; z < side; z++) for (int x = 0; x < side; x++) {
            const uint16_t *q = from + 2 * x + 4 * side * z;
            uint16_t a = q[0] > q[1] ? q[0] : q[1], b = q[2 * side] > q[2 * side + 1] ? q[2 * side] : q[2 * side + 1];
            to[x + side * z] = a > b ? a : b;
        }
        from = to; to += side * side;
    }
    uint32_t sum = 2166136261u;
    for (int i = 0; i < 1024; i++) sum = (sum ^ (tops[i] | (uint32_t)cls[i] << 16)) * 16777619u;
    sum = (sum ^ (uint32_t)own->cx) * 16777619u; sum = (sum ^ (uint32_t)own->cz) * 16777619u;
    sum = (sum ^ (uint32_t)own->lo) * 16777619u; sum = (sum ^ (uint32_t)own->hi) * 16777619u;
    if (!sum) sum = 1;
    int changed = sum != c->sum;
    c->sum = sum;
    return changed;
}
#endif

/* strata_far.h and shaders/far_walk.glsl, the shaders' own walk compiled as C:
 * along 10 000 rays over a rough land of five levels the walk through the
 * half-size copies finds what a plain walk of the same heights finds, column
 * by column; a map that has been far away and come back is the same map; what
 * was over a cell before is never taken for what is there now. */
#include <stdio.h>
#include <math.h>
#include <stdbool.h>
#include "../strata_far.h"

/* what far_walk.glsl asks of C */
#define FLT(i) ((float)(i))
#define INT(f) ((int)(f))
#define floor(v) floorf(v)
#define min(a, b) ((a) < (b) ? (a) : (b))
#define max(a, b) ((a) > (b) ? (a) : (b))
#define clamp(v, a, b) ((v) < (a) ? (a) : (v) > (b) ? (b) : (v))
#define FAR_NONE (-1000000)
typedef struct { int lo, hi; } FarCol;
typedef struct FarHit FarHit;

/* the map as the GPU holds it: every chunk column's part, copied out when it changed */
#define N 13
#define LEVELS 5
static SfMap map;
static uint16_t gtops[N * N * LEVELS][SF_TOPS]; static uint8_t gcls[N * N * LEVELS][1024]; static SfOwner gown[N * N * LEVELS];
static long built, copied;
static void flush(void) {
    static uint16_t t[SF_TOPS]; static uint8_t c[1024]; SfOwner o;
    for (uint32_t i = 0; i < map.ndirty; i++) {
        uint32_t at = map.dirty[i];
        map.cols[at].dirty = 0; built++;
        if (!sf_build(&map, at, t, c, &o)) continue;
        memcpy(gtops[at], t, sizeof t); memcpy(gcls[at], c, sizeof c); gown[at] = o; copied++;
    }
    map.ndirty = 0;
}
static FarCol far_col(int l, int cx, int cz) {
    SfOwner o = gown[sf_at(&map, l, cx, cz)];
    if (o.cx != cx || o.cz != cz) return (FarCol){ 0, 0 };
    return (FarCol){ o.lo, o.hi };
}
static int far_top(int l, int m, int x, int z) {
    static const int first[6] = { 0, 1024, 1280, 1344, 1360, 1364 };
    int side = 32 >> m;
    int v = gtops[sf_at(&map, l, x >> (5 - m), z >> (5 - m))][first[m] + (x & (side - 1)) + side * (z & (side - 1))];
    return v ? v - SF_ZERO : FAR_NONE;
}
#include "../shaders/far_walk.glsl"

/* the land: hills, and a plateau with cliffs; its top (world voxels) over world column (x, z) */
static double land(double x, double z) {
    double h = 60 * sin(x / 170) * cos(z / 210) + 22 * sin(x / 37 + z / 53) + 6 * sin(x / 9) * sin(z / 11) + 90 * exp(-((x - 700) * (x - 700) + (z + 300) * (z + 300)) / 90000);
    if (sin(x / 260) + sin(z / 310) > 1.1) h += 70;
    return h;
}
static uint8_t solid[256];
static int ground_cy(int l, int cx, int cz) { double s = 1 << l; return (int)floor(land((cx * 32 + 16) * s, (cz * 32 + 16) * s) / s / 32); }
/* a chunk of the land: stone to the top, snow on it where it is high */
static void load(int l, int cx, int cy, int cz) {
    static uint8_t b[32768];
    double s = 1 << l;
    int any = 0;
    for (int z = 0; z < 32; z++) for (int x = 0; x < 32; x++) {
        int top = (int)floor(land((cx * 32 + x + 0.5) * s, (cz * 32 + z + 0.5) * s) / s) - cy * 32;
        for (int y = 0; y < 32; y++) { b[x + 32 * (z + 32 * y)] = y < top ? (y == top - 1 && (y + cy * 32) * s > 40 ? 2 : 1) : (y < 8 && x == 3 ? 5 : 0); any |= y < top; }
    }
    SfTops *t = malloc(sizeof *t); uint8_t ac;
    int all = sf_digest(b, -1, solid, t, &ac);
    if (all >= 0) { free(t); t = NULL; }
    if (!any && all != 0) { puts("FAIL: an air chunk"); exit(1); }
    sf_put(&map, l, cx, cy, cz, all, ac, t);
}
static void box(int l, int fx, int fz, int r, int on) {
    for (int z = -r; z <= r; z++) for (int x = -r; x <= r; x++) {
        int cx = (fx >> l) + x, cz = (fz >> l) + z, g = ground_cy(l, cx, cz);
        /* three chunks about the ground, in no special order */
        for (int k = 0; k < 3; k++) { int cy = g + (k * 2) % 3 - 1; if (on) load(l, cx, cy, cz); else sf_drop(&map, l, cx, cy, cz); }
    }
}

/* the plain walk: every column in turn, in doubles, by the same rules */
static FarHit plain(const double *o, const double *d, double tmax, int level, double slack) {
    FarHit h = { (float)tmax, -1, 0, 0, 0, 0 };
    int l = level; double t = 0, vs = 1 << l;
    int x = (int)floor(o[0] / vs), z = (int)floor(o[2] / vs), face = 0, enter = 1, cx = 0, cz = 0;
    for (;;) {
        double y = o[1] + d[1] * t;
        if (enter || cx != x >> 5 || cz != z >> 5) {
            cx = x >> 5; cz = z >> 5; enter = 0;
            FarCol c = far_col(l, cx, cz);
            if (c.hi <= c.lo || y >= c.hi * 32 * vs || y < c.lo * 32 * vs) {
                if (l + 1 >= LEVELS) return h;
                l++; vs *= 2; x >>= 1; z >>= 1; if (slack < 1) slack = 1;
                enter = 1;
                continue;
            }
        }
        double top = (far_top(l, 0, x, z) - slack) * vs;
        double tx = d[0] > 0 ? ((x + 1) * vs - o[0]) / d[0] : (x * vs - o[0]) / d[0];
        double tz = d[2] > 0 ? ((z + 1) * vs - o[2]) / d[2] : (z * vs - o[2]) / d[2];
        double tn = tx < tz ? tx : tz, yn = o[1] + d[1] * tn;
        if (y < top || yn < top) {
            if (y >= top) { t = (top - o[1]) / d[1]; face = 0; }
            if (t > tmax) return h;
            h.t = (float)t; h.level = l; h.x = x; h.z = z; h.face = face;
            return h;
        }
        if (tn >= tmax) return h;
        t = tn; h.steps++;
        if (tx < tz) { x += d[0] > 0 ? 1 : -1; face = d[0] > 0 ? 3 : 2; } else { z += d[2] > 0 ? 1 : -1; face = d[2] > 0 ? 5 : 4; }
    }
}
static uint32_t rs = 2463534242u;
static double rnd(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return rs / 4294967296.0; }

/* rays of one kind: sun rays from the ground at 2 to 40 degrees, or mirror rays from over the ground to all sides, up and down */
static int rays(const char *what, int up, int want) {
    long hits = 0, wrong = 0, out = 0, steps = 0, plain_steps = 0, lost = 0; double worst = 0;
    for (int i = 0; i < want; i++) {
        int l = (int)(rnd() * LEVELS); double s = 1 << l, a = rnd() * 6.2831853, e = up ? (2 + 38 * rnd()) / 57.29578 : (rnd() - 0.6) * 0.5;
        double r = 150 * s * sqrt(rnd()), b = rnd() * 6.2831853, o[3] = { r * cos(b) + 40, 0, r * sin(b) + 40 };
        int x = (int)floor(o[0] / s), z = (int)floor(o[2] / s);
        o[1] = (far_top(l, 0, x, z) + 1 + (up ? 0 : 20 * rnd())) * s;
        double d[3] = { cos(a) * cos(e), sin(e), sin(a) * cos(e) };
        FarHit p = plain(o, d, 100000, l, 0);
        FarHit h = far_walk((float)o[0], (float)o[1], (float)o[2], (float)d[0], (float)d[1], (float)d[2], 100000, l, LEVELS, 0, FAR_STEPS);
        steps += h.steps > FAR_STEPS ? FAR_STEPS : h.steps; plain_steps += p.steps;
        if (h.steps > FAR_STEPS) { out++; if (p.level >= 0) lost++; continue; }
        FarHit q = far_walk((float)o[0], (float)o[1], (float)o[2], (float)d[0], (float)d[1], (float)d[2], 100000, l, LEVELS, 0, 100000);
        if (q.level != h.level || q.t != h.t) wrong++;
        if (p.level >= 0) hits++;
        double apart = p.level < 0 && h.level < 0 ? 0 : p.level < 0 || h.level < 0 ? 1e9 : fabs(p.t - h.t) / (1 << (p.level > h.level ? p.level : h.level));
        /* a ray that grazes a column's edge may take either side of it: rounding, not a fault of the walk. Shift it by 0.002 voxel and look again. */
        if (apart > 1.0) {
            double o2[3] = { o[0], o[1] + 0.002 * s, o[2] }, o3[3] = { o[0], o[1] - 0.002 * s, o[2] };
            FarHit u = plain(o2, d, 100000, l, 0), v = plain(o3, d, 100000, l, 0);
            if ((u.level == h.level && (h.level < 0 || fabs(u.t - h.t) <= s)) || (v.level == h.level && (h.level < 0 || fabs(v.t - h.t) <= s))) apart = 0;
        }
        if (apart > 1.0) wrong++; else if (apart > worst) worst = apart;
    }
    printf("%s: %d rays, %ld hit, %ld wrong (worst %.3f voxel apart), %.1f steps a ray against %.1f columns; %ld ran out of %d steps, %ld of them past a hit\n",
           what, want, hits, wrong, worst, (double)steps / want, (double)plain_steps / want, out, FAR_STEPS, lost);
    return wrong != 0 || hits < want / 20 || lost > want / 100;
}

int main(void) {
    int bad = 0;
    solid[1] = solid[2] = 1;             /* 5 is water: not a top */
    if (!sf_open(&map, N, LEVELS)) return 1;
    for (int l = 0; l < LEVELS; l++) box(l, 0, 0, 5, 1);
    flush();
    /* tops and classes against the land itself */
    for (int l = 0; l < LEVELS; l++) for (int z = -100; z < 100; z += 3) for (int x = -100; x < 100; x++) {
        double s = 1 << l; int want = (int)floor(land((x + 0.5) * s, (z + 0.5) * s) / s), got = far_top(l, 0, x, z);
        FarCol c = far_col(l, x >> 5, z >> 5);
        if (want > c.hi * 32) want = c.hi * 32;
        if (want <= c.lo * 32) continue;
        int cls = gcls[sf_at(&map, l, x >> 5, z >> 5)][(x & 31) + 32 * (z & 31)];
        if (got != want || cls != (want == (int)floor(land((x + 0.5) * s, (z + 0.5) * s) / s) && (want - 1) * s > 40 ? 2 : 1)) { if (bad < 5) printf("FAIL: level %d column %d, %d: top %d class %d, the land's is %d\n", l, x, z, got, cls, want); bad++; }
    }
    /* each half-size copy holds the highest of what is under it */
    for (int l = 0; l < LEVELS; l++) for (int m = 1; m < 6; m++) for (int z = -(160 >> m); z < 160 >> m; z++) for (int x = -(160 >> m); x < 160 >> m; x++) {
        int a = FAR_NONE; for (int k = 0; k < 4; k++) a = max(a, far_top(l, m - 1, 2 * x + (k & 1), 2 * z + (k >> 1)));
        if (a != far_top(l, m, x, z)) { if (bad < 5) puts("FAIL: a half-size copy"); bad++; }
    }
    bad += rays("sun rays", 1, 10000);
    bad += rays("mirror rays", 0, 10000);

    /* 200 chunks away and back, a step at a time; and at once, the new chunks in before the old have gone */
    static uint16_t was[N * N * LEVELS][SF_TOPS]; static SfOwner own[N * N * LEVELS];
    memcpy(was, gtops, sizeof was); memcpy(own, gown, sizeof own);
    for (int step = 0; step < 2; step++) {
        int far_off = 200 + step * 7;
        for (int l = 0; l < LEVELS; l++) { box(l, far_off, -far_off, 5, 1); flush(); box(l, 0, 0, 5, 0); flush(); }
        if (memcmp(was, gtops, sizeof was) == 0) { puts("FAIL: the map did not follow"); bad++; }
        FarCol c = far_col(0, 0, 0);
        if (c.hi > c.lo) { puts("FAIL: a column that went is still found"); bad++; }
        for (int l = 0; l < LEVELS; l++) { box(l, 0, 0, 5, 1); box(l, far_off, -far_off, 5, 0); }
        flush();
        if (memcmp(was, gtops, sizeof was) || memcmp(own, gown, sizeof own)) { puts("FAIL: there and back is another map"); bad++; }
    }
    /* the same chunks again change nothing; an edit does, and only its column */
    built = copied = 0;
    box(1, 0, 0, 5, 1); flush();
    if (built == 0 || copied != 0) { printf("FAIL: %ld columns copied again for nothing\n", copied); bad++; }
    sf_put(&map, 1, 0, ground_cy(1, 0, 0), 0, 0, 0, NULL); flush();
    if (copied != 1) { puts("FAIL: an edit"); bad++; }
    sf_close(&map);
    puts(bad ? "far_test: FAIL" : "far_test: ok");
    return bad != 0;
}

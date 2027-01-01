/* strata_order.h: along random rays through random octrees of chunks, the
 * chunk met later is always drawn first, for one to five levels in view; and
 * plain centre distance is not enough once there are two. */
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include "strata_order.h"

typedef struct { int32_t o[3]; int level; } Leaf;
static Leaf leaf[200000]; static int nleaf;
static uint32_t rs = 12345;
static double rnd(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return rs / 4294967296.0; }

static void split(int x, int y, int z, int level, double p) {
    if (level == 0 || rnd() > p) { leaf[nleaf++] = (Leaf){ { x, y, z }, level }; return; }
    int h = 16 << level;
    for (int i = 0; i < 8; i++) split(x + (i & 1) * h, y + (i >> 1 & 1) * h, z + (i >> 2 & 1) * h, level - 1, p);
}
static int enter(const double o[3], const double d[3], const Leaf *l, double *t) {
    double t0 = 0, t1 = 1e18, s = 32 << l->level;
    for (int a = 0; a < 3; a++) {
        double u = (l->o[a] - o[a]) / d[a], v = (l->o[a] + s - o[a]) / d[a];
        if (u > v) { double w = u; u = v; v = w; }
        if (u > t0) t0 = u;
        if (v < t1) t1 = v;
    }
    *t = t0;
    return t1 - t0 > 0.01;
}
int main(void) {
    int bad = 0;
    for (int top = 0; top <= 4; top++) {
        long pairs = 0, wrong = 0, plain = 0;
        for (int w = 0; w < 10; w++) {
            nleaf = 0;
            int side = 32 << top;
            for (int i = 0; i < 27; i++) split((i % 3 - 1) * side, (i / 3 % 3 - 1) * side, (i / 9 - 1) * side, top, 0.45);
            double eye[3]; float fe[3];
            for (int a = 0; a < 3; a++) { eye[a] = (rnd() * 3 - 1) * side; fe[a] = (float)eye[a]; eye[a] = fe[a]; }
            SoKey *k = malloc(nleaf * sizeof *k);
            for (int i = 0; i < nleaf; i++) {
                float h = 16 << leaf[i].level, mid[3] = { leaf[i].o[0] + h, leaf[i].o[1] + h, leaf[i].o[2] + h };
                so_key(&k[i], leaf[i].o, leaf[i].level, top, fe, mid, i);
            }
            for (int r = 0; r < 400; r++) {
                double d[3] = { rnd() - 0.5, rnd() - 0.5, rnd() - 0.5 }, t[600]; int hit[600], n = 0;
                for (int i = 0; i < nleaf; i++) { double u; if (n < 600 && enter(eye, d, &leaf[i], &u)) { hit[n] = i; t[n++] = u; } }
                for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) if (t[i] < t[j]) {   /* i in front of j: j first */
                    pairs++;
                    wrong += so_far_first(&k[hit[j]], &k[hit[i]]) >= 0;
                    plain += k[hit[j]].own < k[hit[i]].own;
                }
            }
            free(k);
        }
        printf("levels 0..%d: %ld pairs, %ld wrong, %ld wrong by centre distance\n", top, pairs, wrong, plain);
        if (wrong || pairs < 1000 || (top == 0 ? plain != 0 : plain == 0)) bad = 1;
    }
    /* a body in a chunk: among other chunks as its cell is, in its own by the two centres */
    float eye[3] = { 0, 0, -100 }, near_[3] = { 16, 16, 4 }, far_[3] = { 16, 16, 28 }, mid[3] = { 16, 16, 16 }, next[3] = { 16, 16, 48 };
    int32_t cell[3] = { 0, 0, 0 }, beyond[3] = { 0, 0, 32 }, inside[3] = { 16, 16, 20 };
    SoKey c, b, n;
    so_key(&c, cell, 0, 2, eye, mid, 1); so_key(&n, beyond, 0, 2, eye, next, 2);
    so_key(&b, inside, 0, 2, eye, near_, 3);
    if (!(so_far_first(&n, &c) < 0 && so_far_first(&n, &b) < 0 && so_far_first(&c, &b) < 0)) { puts("FAIL: a body in the near half"); bad = 1; }
    so_key(&b, inside, 0, 2, eye, far_, 3);
    if (!(so_far_first(&n, &b) < 0 && so_far_first(&b, &c) < 0)) { puts("FAIL: a body in the far half"); bad = 1; }
    puts(bad ? "order_test: FAIL" : "order_test: ok");
    return bad;
}

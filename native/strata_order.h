/* The order see-through chunks are drawn in, far to near.
 *
 * Two cubes of one size on one lattice are divided by the plane halfway
 * between their centres, so the one whose centre is nearer the eye is met
 * first by every ray that meets both. Cubes of different sizes are not. So
 * chunks of several levels are compared by the lattice cells that hold them:
 * at the coarsest level first, and one level finer while they share a cell.
 * Drawn chunks never overlap, so two of them part at some level.
 *
 * A body's part has no cell of its own. It takes the cells its centre lies in
 * down to level 0, and against the chunk drawn there is placed by the
 * distance of the two centres.
 * docs/2026-12-31-translucent-levels-design.md */
#ifndef STRATA_ORDER_H
#define STRATA_ORDER_H
#include <stdint.h>

#define SO_LEVELS 8   /* chunk levels 0..7 */

/* cell[i]: the squared distance (voxels) to the centre of the cell at level
 * top - i, for i < n; own: to the thing's own centre */
typedef struct { float cell[SO_LEVELS]; float own; int32_t n; uint32_t slot; } SoKey;

/* The key of a chunk whose low corner is voxel o and whose level is level, or
 * of a body (level 0, o its centre's voxel). eye and mid are in voxels; top is
 * the coarsest level drawn. */
static inline void so_key(SoKey *k, const int32_t o[3], int level, int top, const float eye[3], const float mid[3], uint32_t slot) {
    if (top > SO_LEVELS - 1) top = SO_LEVELS - 1;
    if (level > top) level = top;
    k->n = top - level + 1;
    k->slot = slot;
    for (int i = 0; i < k->n; i++) {
        int s = 5 + top - i;
        float half = (float)(1 << s) * 0.5f, d2 = 0.0f;
        for (int a = 0; a < 3; a++) {
            float d = (float)((o[a] >> s) * (1 << s)) + half - eye[a];
            d2 += d * d;
        }
        k->cell[i] = d2;
    }
    float d2 = 0.0f;
    for (int a = 0; a < 3; a++) { float d = mid[a] - eye[a]; d2 += d * d; }
    k->own = d2;
}

/* for qsort: the farther first; the slot settles a tie, so a still view never flickers */
static inline int so_far_first(const void *pa, const void *pb) {
    const SoKey *a = pa, *b = pb;
    int n = a->n < b->n ? a->n : b->n;
    for (int i = 0; i < n; i++) if (a->cell[i] != b->cell[i]) return a->cell[i] < b->cell[i] ? 1 : -1;
    if (a->own != b->own) return a->own < b->own ? 1 : -1;
    return a->slot < b->slot ? -1 : a->slot > b->slot;
}
#endif

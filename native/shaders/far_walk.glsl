// The walk of a ray over the far map (strata_far.h says what the map holds).
//
// This file is read twice: by the shaders, after far.glsl, and by the C test
// of it (native/tests/far_test.c). So it keeps to what the two languages say
// alike: scalars, and a struct returned by value. Each side gives, before it:
//   FLT(i), INT(f)          conversions
//   FAR_NONE                a height under every other: no solid voxel
//   far_col(l, cx, cz)      which chunks level l holds of a column of chunks
//   far_top(l, m, x, z)     the highest top in cell (x, z) of copy m, in level l's voxels
// Heights and positions are absolute. A level-l voxel is 2^l world voxels.

const int FAR_CHUNK_COPY = 5;   // the last copy: one cell a chunk
const int FAR_STEPS = 80;       // steps a ray may take: the mean is 20, and few rays that would hit need more than this (far_test.c counts them)

struct FarHit {
    float t;       // distance along the ray, world voxels
    int level;     // the level it was found in; -1: nothing hit
    int x;         // the column hit, in that level's voxels
    int z;
    int face;      // the face it entered by, as trace.glsl numbers them
    int steps;     // steps taken; more than were allowed: it ran out
};

// Where a ray going [d] from [o] leaves the cell from [lo] to [hi] on one axis.
float far_leave(float o, float d, float lo, float hi) {
    if (d > 1.0e-6) return (hi - o) / d;
    if (d < -1.0e-6) return (lo - o) / d;
    return 1.0e30;
}

// Walk from (ox, oy, oz) along unit (dx, dy, dz), in world voxels, for at most
// [tmax]. The walk begins in [level]'s heights. Where that level holds no
// chunk, or the ray comes in over or under the chunks it holds, the next level
// up goes on, and the walk never comes back down: a coarser level holds all that
// a finer one does. [slack] is taken off every top, in voxels of its level:
// one is taken off after any change of level, since a column's top differs
// between levels by up to a coarse voxel.
FarHit far_walk(float ox, float oy, float oz, float dx, float dy, float dz, float tmax, int level, int levels, float slack, int max_steps) {
    FarHit h;
    h.t = tmax; h.level = -1; h.x = 0; h.z = 0; h.face = 0; h.steps = 0;
    int l = level;
    int m = 0;                                  // the copy in use: its cells are 2^m columns wide
    float vs = FLT(1 << l);
    int x = INT(floor(ox / vs));                // the column the ray is in, exact: never found again from t alone
    int z = INT(floor(oz / vs));
    float t = 0.0, y = oy;
    int face = 0;
    int cx = 0, cz = 0; bool enter = true;      // the column of chunks the ray is in, and whether it has just come into it
    for (int i = 0; i < max_steps; i++) {
        h.steps = i + 1;
        if (enter || (x >> 5) != cx || (z >> 5) != cz) {
            cx = x >> 5; cz = z >> 5; enter = false;
            FarCol c = far_col(l, cx, cz);
            if (c.hi <= c.lo || y >= FLT(c.hi * 32) * vs || y < FLT(c.lo * 32) * vs) {
                if (l + 1 >= levels) return h;
                l = l + 1; vs = vs * 2.0;
                x = x >> 1; z = z >> 1;
                if (m > 0) m = m - 1;           // cells of the same width as before
                if (slack < 1.0) slack = 1.0;
                enter = true;
                continue;
            }
        }
        float top = (FLT(far_top(l, m, x >> m, z >> m)) - slack) * vs;
        int s = 1 << m;
        int x0 = (x >> m) << m, z0 = (z >> m) << m;
        float tx = far_leave(ox, dx, FLT(x0) * vs, FLT(x0 + s) * vs);
        float tz = far_leave(oz, dz, FLT(z0) * vs, FLT(z0 + s) * vs);
        float tn = max(min(tx, tz), t);
        float yn = oy + dy * tn;
        if (min(y, yn) >= top) {
            // over the whole cell: cross it, and look at a wider one if this was the last of its parent
            if (tn >= tmax) return h;
            t = tn; y = yn;
            int px = x >> (m + 1), pz = z >> (m + 1);
            if (tx <= tz) {
                x = dx > 0.0 ? x0 + s : x0 - 1;
                z = clamp(INT(floor((oz + dz * t) / vs)), z0, z0 + s - 1);
                face = dx > 0.0 ? 3 : 2;
            } else {
                z = dz > 0.0 ? z0 + s : z0 - 1;
                x = clamp(INT(floor((ox + dx * t) / vs)), x0, x0 + s - 1);
                face = dz > 0.0 ? 5 : 4;
            }
            if (m < FAR_CHUNK_COPY && ((x >> (m + 1)) != px || (z >> (m + 1)) != pz)) m = m + 1;
        } else if (m > 0) {
            m = m - 1;
        } else {
            // the column stands in the ray's way: from its side, or down onto its top
            if (y >= top) { t = (top - oy) / dy; face = 0; }
            if (t > tmax) return h;
            h.t = t; h.level = l; h.x = x; h.z = z; h.face = face;
            return h;
        }
    }
    h.steps = max_steps + 1;
    return h;
}

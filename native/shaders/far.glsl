// The far map (strata_far.h): for each level of chunks a square of columns,
// each with the height and the class of its highest solid voxel. It gives the
// ground past the light volume the light of the sun and the sky, and rays that
// leave the volume something to meet. The walk itself is in far_walk.glsl.
layout(set = 0, binding = 47) uniform utexture2DArray far_tops;    // a layer a level: heights + 32768 (0: nothing solid); its mips hold the highest of each four
layout(set = 0, binding = 48) uniform utexture2DArray far_class;   // the class of each column's highest voxel
layout(set = 0, binding = 49) uniform itexture2DArray far_owner;   // a texel a column of chunks: which it is (x, z), and the chunks of it held, from z up to, not with, w

#define FLT(i) float(i)
#define INT(f) int(f)
const int FAR_NONE = -1000000;
struct FarCol { int lo; int hi; };

bool far_on() { return u.far.x > 0.5; }
int far_wrap(int v, int n) { return ((v % n) + n) % n; }
FarCol far_col(int l, int cx, int cz) {
    int n = int(u.far.y);
    ivec4 own = texelFetch(far_owner, ivec3(far_wrap(cx, n), far_wrap(cz, n), l), 0);
    FarCol c;
    c.lo = own.z; c.hi = own.x == cx && own.y == cz ? own.w : own.z;
    return c;
}
int far_top(int l, int m, int x, int z) {
    int n = (int(u.far.y) * 32) >> m;
    int v = int(texelFetch(far_tops, ivec3(far_wrap(x, n), far_wrap(z, n), l), m).r);
    return v == 0 ? FAR_NONE : v - 32768;
}
uint far_cls(int l, int x, int z) {
    int n = int(u.far.y) * 32;
    return texelFetch(far_class, ivec3(far_wrap(x, n), far_wrap(z, n), l), 0).r;
}
// The level a far pixel was drawn at, from the geometry buffer's normal image (gbuffer.frag); 0 for the near field.
int far_level(float g) { return max(int(g * 255.0 + 0.5) - 247, 0); }
// A point (world voxels) on a face of a level-[level] chunk, put exactly on that face's plane: the depth buffer is coarse far away.
vec3 far_on_face(vec3 at, vec3 n, int level) {
    float vs = float(1 << level);
    return mix(at, floor(at / vs + 0.5) * vs, abs(n));
}

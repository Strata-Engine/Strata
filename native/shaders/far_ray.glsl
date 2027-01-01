// What the shaders ask of the far map, through the walk of far_walk.glsl.

// A ray from [from] along unit [dir], in world voxels, begun in [level]'s heights: does the ground stop it, where, and by which
// face? One that runs out of steps has met nothing: a missing shadow is a smaller fault than a wrong one.
bool far_ray(vec3 from, vec3 dir, int level, float slack, out FarHit h) {
    h = far_walk(from.x, from.y, from.z, dir.x, dir.y, dir.z, 1.0e6, level, int(u.far.x + 0.5), slack, FAR_STEPS);
    return h.level >= 0;
}
// Does the ground past the light volume stop a ray that went from [at] along [dir] and hit nothing there? [left] is Hit.left.
bool far_stops(vec3 at, vec3 dir, float left) {
    FarHit h;
    return far_on() && left >= 0.0 && far_ray(at + dir * left, dir, 0, 1.0, h);
}
// Where a ray off a far face starts: a voxel of its level off it, or the steps of the coarse ground would stand in its way.
vec3 far_off_face(vec3 at, vec3 n, int level) { return far_on_face(at, n, level) + n * float(1 << level); }

// How open the sky is over a point on a far face, 0..1: in eight directions the steepest slope up to the ground's top at three
// distances (4, 16 and 64 voxels of its level) gives the horizon, and what stands over the horizon is open. A side face looks
// only outward. [r], two random numbers, moves the looks about within a cell of the copy each reads, so that over the samples a
// pixel remembers the cells' edges do not show.
float far_sky(vec3 at, vec3 n, int level, vec2 r) {
    float vs = float(1 << level);
    vec3 p = far_on_face(at, n, level) / vs + n * 0.5;
    float open = 0.0, all = 0.0;
    for (int k = 0; k < 8; k++) {
        float a = (float(k) + r.x) * 0.7853982;
        vec2 d = vec2(cos(a), sin(a));
        float w = mix(1.0, max(dot(n.xz, d), 0.0), 1.0 - abs(n.y));
        if (w <= 0.0) continue;
        float slope = 0.0;
        for (int i = 0; i < 3; i++) {
            float dist = float(4 << (2 * i)) * (0.75 + 0.5 * r.y);
            int m = 1 + i, l = level;               // cells 2, 4 and 8 columns wide
            ivec2 q = ivec2(floor(p.xz + d * dist));
            FarCol c = far_col(l, q.x >> 5, q.y >> 5);
            // past the level's square: the next one up, whose cells are as wide a copy down
            if (c.hi <= c.lo && l + 1 < int(u.far.x + 0.5)) { l++; q >>= 1; m--; c = far_col(l, q.x >> 5, q.y >> 5); }
            if (c.hi <= c.lo) continue;
            float top = float(far_top(l, m, q.x >> m, q.y >> m)) * float(1 << (l - level));
            slope = max(slope, (top - p.y) / dist);
        }
        open += w * (1.0 - slope / sqrt(1.0 + slope * slope));
        all += w;
    }
    return all > 0.0 ? open / all : 1.0;
}
// How much of the sun a point on a far face sees along [toward]: 0 or 1.
float far_sun(vec3 at, vec3 n, int level, vec3 toward) {
    if (dot(n, u.sun.xyz) <= 0.0) return 0.0;
    FarHit h;
    return far_ray(far_off_face(at, n, level), toward, level, 0.0, h) ? 0.0 : 1.0;
}

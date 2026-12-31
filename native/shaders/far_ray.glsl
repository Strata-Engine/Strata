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
// How much of the sun a point on a far face sees along [toward]: 0 or 1. The ray starts a voxel of its level off the face, or
// the steps of the coarse ground would shade themselves.
float far_sun(vec3 at, vec3 n, int level, vec3 toward) {
    if (dot(n, u.sun.xyz) <= 0.0) return 0.0;
    FarHit h;
    return far_ray(far_on_face(at, n, level) + n * float(1 << level), toward, level, 0.0, h) ? 0.0 : 1.0;
}

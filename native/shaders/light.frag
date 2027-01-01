// The light pass: one fragment per screen pixel reads the geometry buffers
// and what the gather pass traced, and writes the lit colour.
layout(location = 0) in vec2 v_uv;

layout(location = 0) out vec4 o_lit;
// what the gather pass wrote this frame (gather.frag): rgb sky light, a sun visibility; and r samples, g view depth, b face, a its state
layout(set = 0, binding = 35) uniform sampler2D hist_cur;
layout(set = 0, binding = 36) uniform sampler2D hmeta_cur;
// the lamps' light the gather pass gathered this frame, when it does (u.lamps.x)
layout(set = 0, binding = 40) uniform sampler2D lamp_cur;

// A colour for a light class, for looking at the volume.
vec3 class_tint(uint c) {
    vec3 p = fract(vec3(float(c)) * vec3(0.1031, 0.1030, 0.0973) + vec3(0.33, 0.71, 0.19));
    p += dot(p, p.yzx + 33.33);
    return 0.25 + 0.75 * fract((p.xxy + p.yzz) * p.zyx);
}

// The far map itself, on the ground it stands for: each column in its class's colour, tinted by its level, with a grid of its
// chunks. Red where the level holds nothing there, blue where the map's top is over this point (under a roof or a tree), black
// where it is under it (the map lags).
vec3 far_view(vec3 at, vec3 n, int level) {
    const vec3 TINT[5] = vec3[5](vec3(1.0), vec3(1.0, 0.8, 0.5), vec3(0.6, 1.0, 0.6), vec3(0.6, 0.8, 1.0), vec3(1.0, 0.6, 1.0));
    float vs = float(1 << level);
    vec3 p = (at - n * 0.5 * vs) / vs;
    ivec2 q = ivec2(floor(p.xz));
    FarCol c = far_col(level, q.x >> 5, q.y >> 5);
    if (c.hi <= c.lo) return vec3(0.8, 0.0, 0.0);
    float over = float(far_top(level, 0, q.x, q.y)) - p.y;
    if (over <= -0.1) return vec3(0.0);
    vec3 col = class_color(far_cls(level, q.x, q.y)) * TINT[level % 5] * (0.5 + 0.5 * max(dot(n, u.sun.xyz), 0.0));
    if ((q.x & 31) == 0 || (q.y & 31) == 0) col *= 0.6;
    return n.y > 0.5 && over > 1.1 ? mix(col, vec3(0.1, 0.2, 1.0), 0.6) : col;
}

void main() {
    float depth = texture(gb_depth, v_uv).r;
    int mode = int(u.light.x);
    if (depth >= 1.0) {                                               // nothing drawn here: sky
        // under water there is no sky to see, only water
        o_lit = vec4(mode >= 1 && mode < 9 ? (submerged() ? water_haze() : sky_color(normalize(world_at(v_uv, 1.0) - u.eye.xyz))) : u.sky.rgb, 1.0);
        return;
    }
    vec4 alb = texture(gb_albedo, v_uv);
    vec3 albedo = alb.rgb;
    // a figure's pixel: its albedo's alpha holds whether it moved and its emission (gbuffer.frag); the world's is 1
    int fcode = int(alb.a * 255.0 + 0.5);
    bool figure = fcode < 128;
    vec4 nm = texture(gb_nm, v_uv);
    int r8 = int(nm.r * 255.0 + 0.5);
    vec3 n = r8 < 16 ? NORMALS[min(r8, 5)] : oct_dec(vec2(float(r8 - 16) / 239.0, nm.g));
    int face = r8 < 16 ? min(r8, 5) : nearest_face(n);
    vec3 world = world_at(v_uv, depth);
    if (mode == 9) {
        // look at the light volume: step back off the surface, trace into it,
        // and show the class of the voxel found there (black where there is none)
        Hit h;
        vec3 ro = world / u.eye.w + n * 0.25;
        bool hit = trace(ro, -n, 1.5, true, h);
        o_lit = vec4(hit ? class_tint(h.cls) * (0.6 + 0.4 * max(dot(n, u.sun.xyz), 0.0)) : vec3(0.0), 1.0);
        return;
    }
    if (far_on() && u.far.z > 0.5) { o_lit = vec4(far_view(world / u.eye.w, n, figure || r8 >= 16 ? 0 : far_level(nm.g)), 1.0); return; }
    if (mode == 0) { o_lit = vec4(shade_flat(albedo, n, nm.a, world), 1.0); return; }
    float ndl = max(dot(n, u.sun.xyz), 0.0);
    // What is under the surface the eye is under gets less light the deeper it lies, and the sun's ripples.
    bool wet = submerged() && world.y < u.water2.x;
    vec3 dim = wet ? depth_light(world.y) : vec3(1.0);
    float ripple = wet ? caustics(world) : 1.0;
    // a chunk above level 0 (the far field) is lit by the sun and sky alone, as mode 1 lights everything:
    // it is not in the light volume, and its rays would start inside the finer world under it. With a far map its sun is
    // gathered as the near field's is, by rays over the map, and it is lit below with the rest
    bool far = !figure && r8 < 16 && nm.g > 0.5;
    int level = far ? far_level(nm.g) : 0;
    if (mode == 1 || (far && !far_on())) {
        vec3 flat_lit = albedo * (u.sun_color.rgb * ndl * cloud_shadow(world) * dim * ripple + sky_flat(n) * dim);
        o_lit = vec4(fogged(weathered(flat_lit, albedo, n, world, normalize(u.eye.xyz - world), 1.0, figure, level), world), 1.0);
        return;
    }

    // The sky light and sun visibility the gather pass found (gather.frag), from the gathered pixels round this one that are the same
    // surface: same face, about the same distance from the eye, weighed by how near they are. A pixel none of them matches (an edge,
    // something thinner than a gathered pixel) traces the sun itself and takes the flat sky.
    vec3 at = world / u.eye.w;
    float view_depth = (u.vp * vec4(world, 1.0)).w;
    float s = u.trace.x;
    ivec2 hsize = textureSize(hist_cur, 0);
    vec2 hp = (gl_FragCoord.xy - 0.5) / s;                // where this pixel falls among the gathered ones (their blocks' top left pixels)
    ivec2 hc = ivec2(floor(hp + 0.5));
    // at one gathered pixel per screen pixel, just its own; else the 3 x 3 round the nearest, by a tent 1.5 gathered pixels wide,
    // which spreads each one's few samples over the screen pixels it stands for and its neighbours'
    int r = s > 1.0 ? 1 : 0;
    vec4 acc = vec4(0.0); float wsum = 0.0; vec4 meta = vec4(0.0); float wbest = 0.0;
    // of the gathered pixels looked at that are another face at about this one's distance, the nearest in depth: where neither these
    // nor the wider search below find this surface (a face thinner than a gathered pixel: a window frame's side), its sun visibility
    // stands in, read from what is already fetched, instead of a ray of the pixel's own. Those rays had cost the light pass about a
    // sixth of its time in a city, as the rest of each group of pixels waited on the few that traced.
    ivec2 back = ivec2(-1); float back_d = 1.0e9;
    bool lamps_gathered = u.lamps.x > 0.5 && u.water2.z > 0.5;
    vec3 lacc = vec3(0.0);
    for (int dy = -r; dy <= r; dy++)
        for (int dx = -r; dx <= r; dx++) {
            ivec2 hq = clamp(hc + ivec2(dx, dy), ivec2(0), hsize - 1);
            vec2 d = abs(vec2(hq) - hp);
            float wb = max(1.5 - d.x, 0.0) * max(1.5 - d.y, 0.0);
            if (wb <= 0.0) continue;
            vec4 m = texelFetch(hmeta_cur, hq, 0);
            if (m.g <= 0.0) continue;
            float dd = abs(m.g - view_depth);
            if (int(m.b + 0.5) != face || dd > 0.03 * view_depth + 0.05) {
                if (dd <= 0.1 * view_depth + 0.5 && dd < back_d) { back_d = dd; back = hq; }
                continue;
            }
            acc += wb * texelFetch(hist_cur, hq, 0); wsum += wb;
            if (lamps_gathered) lacc += wb * texelFetch(lamp_cur, hq, 0).rgb;
            if (wb > wbest) { wbest = wb; meta = m; }
        }
    // none: a face thinner than a gathered pixel, or a floor seen so low that its distance changes fast; look two further out, at any
    // distance along the same face's plane
    if (wsum == 0.0 && r > 0)
        for (int dy = -2; dy <= 2; dy++)
            for (int dx = -2; dx <= 2; dx++) {
                ivec2 hq = clamp(hc + ivec2(dx, dy), ivec2(0), hsize - 1);
                vec4 m = texelFetch(hmeta_cur, hq, 0);
                if (m.g <= 0.0 || int(m.b + 0.5) != face || abs(m.g - view_depth) > 0.1 * view_depth + 0.5) continue;
                float wb = 1.0 / (1.0 + float(dx * dx + dy * dy));
                acc += wb * texelFetch(hist_cur, hq, 0); wsum += wb;
                if (lamps_gathered) lacc += wb * texelFetch(lamp_cur, hq, 0).rgb;
                if (wb > wbest) { wbest = wb; meta = m; }
            }
    int rays = mode >= 4 && mode != 8 ? int(abs(u.light.w)) : 0;   // mode 8 lights by direct_lamps, without rays
    vec3 sky; float sun_vis;
    if (wsum > 0.0) { sky = acc.rgb / wsum; sun_vis = acc.a / wsum; }
    else if (back.x >= 0) { sky = sky_flat(n); sun_vis = texelFetch(hist_cur, back, 0).a; }   // another face beside it stands in
    // nothing near at all (an edge against the sky, say): a ray of its own
    else {
        vec3 toward = sun_toward(rand2(ivec2(gl_FragCoord.xy), int(u.light.z), 0));
        sky = sky_flat(n); sun_vis = far ? far_sun(at, n, level, toward) : sun_visible(at, n, toward);
    }
    if (rays == 0) sky = sky_flat(n);
    float count = meta.r;
    // the plain figures' shadow, from this frame's map, the darker of it and the
    // traced shadow; never remembered, so a moving figure's shadow leaves no trail
    if (u.fshadow.x > 0.5 && ndl > 0.0) sun_vis = min(sun_vis, fig_shadow(world, n));

    // the pixel's light class: flat quads carry it; models and plants do not, and are looked up
    // a figure carries its roughness there instead, and its emission in the albedo's alpha
    uint cls = figure ? 0u : uint(nm.b * 255.0 + 0.5);
    if (cls == 0u && !figure && !far) cls = class_at(at - n * 0.01);
    // under cloud the sun's light comes from all over the sky: shadows soften and faces turned from it still get some
    float soft = 0.65 * u.cloud.z;
    float sun_term = ndl * sun_vis * (1.0 - soft) + soft * (0.45 + 0.55 * max(n.y, 0.0)) * mix(0.55, 1.0, sun_vis);
    float clouded = cloud_shadow(world);
    sun_term *= clouded;
    vec3 col = albedo * (u.sun_color.rgb * sun_term * dim * ripple + sky * dim);
    // the lamps: gathered with their shadows where the gather pass does that (a pixel no gathered one matches takes them unshadowed);
    // else light mode 8 alone, unshadowed
    // no lamp is known of in the far field
    if (lamps_gathered && !far) col += albedo * (wsum > 0.0 ? lacc / wsum : lamps_unshadowed(at, n)) * dim;
    else if (mode == 8 && u.water2.z > 0.5 && !far) col += albedo * lamps_unshadowed(at, n) * dim;
    if (mode >= 4 && !far) col += figure ? albedo * (float(fcode & 63) / 63.0) * GLOW : albedo * class_emission(cls) * GLOW;
    if (mode >= 3) {
        // the sun's highlight on anything not fully rough; a mirror ray for what is smooth
        float rough = figure ? nm.b : (cls == 0u ? 1.0 : float(class_roughness(cls)) / 255.0);
        vec3 toward_eye = normalize(u.eye.xyz - world);
        if (rough < 0.25 && u.sun_color.w > 0.5) {
            float share = mirror_share(n, toward_eye, 0.12) * (1.0 - rough);
            vec3 dir = mirror_dir(toward_eye, n, n);
            col = mix(col, far ? far_mirror(far_off_face(at, n, level), dir, level, 0.0) : reflected(at + n * 0.02, dir, -1000000), share);
        }
        col += sun_highlight(n, toward_eye, rough, sun_vis * clouded);
    }
    col = weathered(col, albedo, n, world, normalize(u.eye.xyz - world), sun_vis * (1.0 - soft) * clouded, figure, level);
    o_lit = vec4(fogged(col, world), 1.0);
    // light mode 5, for finding grain: lit as 4, but each pixel shows its memory: grey by how many past samples it leans on (white 64 and more),
    // red where it was made to start over this frame (an edit near it, a moving body, a moved sun), blue where a moving figure's shadow box is
    if (mode == 5) o_lit = vec4(meta.a > 1.5 ? vec3(0.1, 0.3, 0.9) : (meta.a > 0.5 ? vec3(0.9, 0.1, 0.1) : vec3(min(count, 64.0) / 64.0)), 1.0);
}

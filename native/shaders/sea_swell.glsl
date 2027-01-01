// The ocean's refracted swell, in a file of its own so that
// native/tests/sea_swell_test.cpp can compile it as it stands and hold it
// against Strata.Waves: keep to what both languages read.
vec2 sea_cell(int i);   // pair i of the field's buffer (water.frag)
// The swell refracted by the land (Strata.Waves through sv_set_sea_field), for
// unit amplitude: the field's phase and amplitude bilinearly; outside the
// field, and fading into it over its last cells, the straight swell the
// field's upwind edges began from. Behind an island a crossing sea has a second
// train, added to the first.
float sea_swell(vec2 p, float chop) {
    float omega = u.sea_field.w;
    float k0 = omega * omega / 9.81;
    float plane = dot(p, u.sea_fgrid.zw) * k0;   // the direction the field began from
    int w = int(abs(u.sea_fgrid.x)), h = int(u.sea_fgrid.y);
    vec2 g = (p - u.sea_field.xy) / u.sea_field.z - 0.5;
    vec2 lo = clamp(floor(g), vec2(0.0), vec2(w - 1, h - 1));
    vec2 hi = min(lo + 1.0, vec2(w - 1, h - 1));
    vec2 f = clamp(g - lo, 0.0, 1.0);
    int trains = u.sea_fgrid.x < 0.0 ? 2 : 1;
    int ia = (int(lo.y) * w + int(lo.x)) * trains, ib = (int(lo.y) * w + int(hi.x)) * trains;
    int ic = (int(hi.y) * w + int(lo.x)) * trains, id = (int(hi.y) * w + int(hi.x)) * trains;
    vec2 v = mix(mix(sea_cell(ia), sea_cell(ib), f.x), mix(sea_cell(ic), sea_cell(id), f.x), f.y);
    // inside by how many cells: the field fades in over its outer eight
    float inside = min(min(g.x, float(w - 1) - g.x), min(g.y, float(h - 1) - g.y));
    float in_field = smoothstep(0.0, 8.0, inside);
    float q = 1.0 + 1.5 * chop;
    float sf = cos(v.x - omega * u.light.y), sp = cos(plane - omega * u.light.y);
    float hf = v.y * (2.0 * pow(0.5 * sf + 0.5, q) - 1.0), hp = 2.0 * pow(0.5 * sp + 0.5, q) - 1.0;
    if (trains == 2) {
        vec2 v2 = mix(mix(sea_cell(ia + 1), sea_cell(ib + 1), f.x), mix(sea_cell(ic + 1), sea_cell(id + 1), f.x), f.y);
        hf += v2.y * (2.0 * pow(0.5 * cos(v2.x - omega * u.light.y) + 0.5, q) - 1.0);
    }
    // the swell's share of the waves (sv_set_sea's first three)
    return (u.sea_amps[0].x + u.sea_amps[0].y + u.sea_amps[0].z) * mix(hp, hf, in_field);
}

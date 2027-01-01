/* The shader's refracted swell (shaders/sea_swell.glsl), compiled here as C++
 * and read at 1,000 points of a made-up field, with one train and with two.
 * test/waves_test.march reads Strata.Waves.surface at the same points of the
 * same field: both must give the sums below, so the sea a boat rides is the
 * sea that is drawn. Run with -print to get the sums. */
#include <math.h>
#include <stdio.h>
#include <string.h>

struct vec2 {
    float x, y;
    vec2(float a = 0.0f) : x(a), y(a) {}
    vec2(float a, float b) : x(a), y(b) {}
    vec2(int a, int b) : x((float)a), y((float)b) {}
};
struct vec4 {
    float x, y, z, w;
    vec2 xy, zw;
    vec4(float a, float b, float c, float d) : x(a), y(b), z(c), w(d), xy(a, b), zw(c, d) {}
};
static vec2 operator+(vec2 a, float b) { return vec2(a.x + b, a.y + b); }
static vec2 operator-(vec2 a, vec2 b) { return vec2(a.x - b.x, a.y - b.y); }
static vec2 operator-(vec2 a, float b) { return vec2(a.x - b, a.y - b); }
static vec2 operator/(vec2 a, float b) { return vec2(a.x / b, a.y / b); }
static float dot(vec2 a, vec2 b) { return a.x * b.x + a.y * b.y; }
static float min(float a, float b) { return a < b ? a : b; }
static float clamp(float v, float a, float b) { return v < a ? a : (v > b ? b : v); }
static float mix(float a, float b, float t) { return a + (b - a) * t; }
static vec2 min(vec2 a, vec2 b) { return vec2(min(a.x, b.x), min(a.y, b.y)); }
static vec2 floor(vec2 a) { return vec2(floorf(a.x), floorf(a.y)); }
static vec2 clamp(vec2 v, vec2 a, vec2 b) { return vec2(clamp(v.x, a.x, b.x), clamp(v.y, a.y, b.y)); }
static vec2 clamp(vec2 v, float a, float b) { return vec2(clamp(v.x, a, b), clamp(v.y, a, b)); }
static vec2 mix(vec2 a, vec2 b, float t) { return vec2(mix(a.x, b.x, t), mix(a.y, b.y, t)); }
static float smoothstep(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0f, 1.0f); return t * t * (3.0f - 2.0f * t); }

#define W 40
#define H 30
static struct { vec4 light, sea_field, sea_fgrid, sea_amps[1]; } u = {
    vec4(0.0f, 0.0f, 0.0f, 0.0f), vec4(-20.0f, 7.0f, 3.0f, 1.2f), vec4(W, H, 0.8f, 0.6f), { vec4(0.5f, 0.3f, 0.25f, 0.0f) } };
static float cells[W * H * 4];

#include "shaders/sea_swell.glsl"

vec2 sea_cell(int i) { return vec2(cells[i * 2], cells[i * 2 + 1]); }

/* the field, the same in waves_test.march */
static void fill(int trains) {
    for (int z = 0; z < H; z++) for (int x = 0; x < W; x++) {
        float *c = cells + (z * W + x) * trains * 2;
        c[0] = 0.4f * x + 0.1f * z; c[1] = 0.5f + 0.01f * x;
        if (trains == 2) { c[2] = 3.0f + 0.3f * x - 0.25f * z; c[3] = 0.02f * z; }
    }
    u.sea_fgrid.x = trains == 2 ? -(float)W : (float)W;
}

/* the points: over the field and 15 m past it each way; each hundred's values summed, the i-th times 1 + i mod 7 */
static const double want[2][10] = {
    { -50.1275, -56.3637, -80.0890, -59.6879, -58.9141, -45.1765, -62.0149, -79.5392, -63.2971, -46.0834 },
    { -54.6974, -57.4339, -84.8950, -64.6257, -66.7326, -51.7541, -69.7336, -88.3448, -71.2359, -55.9513 } };

int main(int argc, char **argv) {
    int bad = 0, print = argc > 1 && !strcmp(argv[1], "-print");
    for (int trains = 1; trains <= 2; trains++) {
        fill(trains);
        for (int k = 0; k < 10; k++) {
            double sum = 0.0;
            for (int i = k * 100; i < k * 100 + 100; i++) {
                double a = i * 0.6180339887, b = i * 0.7548776662;
                u.light.y = (float)(i % 50) * 0.13f;
                sum += (1 + i % 7) * (double)sea_swell(vec2((float)(-35.0 + 150.0 * (a - floor(a))), (float)(-8.0 + 120.0 * (b - floor(b)))), 0.4f);
            }
            if (print) printf("%.4f%s", sum, k == 9 ? "\n" : ", ");
            else if (fabs(sum - want[trains - 1][k]) > 0.01) { printf("FAIL: %d trains, hundred %d: %.4f, not %.4f\n", trains, k, sum, want[trains - 1][k]); bad = 1; }
        }
    }
    if (!bad && !print) printf("sea_swell: ok\n");
    return bad;
}

#include <stdint.h>
#include <stddef.h>

#ifdef MARCH_WASM_TRACING_HEAP
#include "march_wasm_heap.h"
#else
extern void *march_alloc(int64_t size);
#endif
extern void *memcpy(void *dst, const void *src, size_t size);

static void *allocate_scalar(size_t size) {
#ifdef MARCH_WASM_TRACING_HEAP
    return march_wasm_heap_alloc_atomic((int64_t)size);
#else
    return march_alloc((int64_t)size);
#endif
}

/* Layout shared by March's native-array lowering and Strata's C FFI. */
typedef struct {
    int64_t refs;
    int32_t tag;
    int32_t pad;
    int64_t length;
    int64_t kind;
} Array;

static Array *allocate(int64_t length, int64_t kind, size_t width) {
    if (length < 0 || (uint64_t)length > (SIZE_MAX - sizeof(Array)) / width)
        __builtin_trap();
    Array *a = allocate_scalar(sizeof(Array) + (size_t)length * width);
    a->refs = 1;
    a->tag = -6;
    a->length = length;
    a->kind = kind;
    return a;
}

/* Bytes copied because a set found its array shared. Hosts read it to catch
 * a per-element copy in a hot loop. Only the sets in this file count, so it
 * stays 0 for an array type whose operations come from March's runtime. */
uint64_t native_arr_copied_bytes;

/* March's freestanding runtime supplies the Int and Float arrays, user panic,
 * the 128-bit multiply and Float boxes itself since March #1372, and every
 * other array here since it began to include march_arrays.h. All of these
 * definitions are weak, so a runtime that has them wins and one that predates
 * them links these instead. */
#define SHARED __attribute__((weak))

#define ARRAY_OPS(name, type, value_type, kind)                                   \
    SHARED Array *native_##name##_arr_make(int64_t len, value_type value) {       \
        Array *a = allocate(len, kind, sizeof(type));                          \
        type *data = (type *)(a + 1);                                          \
        for (int64_t i = 0; i < len; i++) data[i] = (type)value;                 \
        return a;                                                             \
    }                                                                         \
    SHARED int64_t native_##name##_arr_length(const Array *a) { return a->length; } \
    SHARED value_type native_##name##_arr_get(const Array *a, int64_t i) {        \
        if (i < 0 || i >= a->length) __builtin_trap();                           \
        return ((const type *)(a + 1))[i];                                     \
    }                                                                         \
    SHARED Array *native_##name##_arr_set(Array *a, int64_t i, value_type value) {  \
        if (i < 0 || i >= a->length) __builtin_trap();                           \
        if (a->refs != 1) {                                                    \
            Array *copy = allocate(a->length, kind, sizeof(type));              \
            memcpy(copy + 1, a + 1, (size_t)a->length * sizeof(type));          \
            native_arr_copied_bytes += (uint64_t)a->length * sizeof(type);       \
            if (a->refs > 1) a->refs--;                                        \
            a = copy;                                                         \
        }                                                                     \
        ((type *)(a + 1))[i] = (type)value;                                     \
        return a;                                                             \
    }

ARRAY_OPS(int, int64_t, int64_t, 0)
ARRAY_OPS(float, double, double, 1)
ARRAY_OPS(i32, int32_t, int64_t, 3)
ARRAY_OPS(u8, uint8_t, int64_t, 4)
ARRAY_OPS(f32, float, double, 2)

SHARED int64_t native_int_arr_sum(const Array *a) {
    const int64_t *data = (const int64_t *)(a + 1);
    int64_t total = 0;
    for (int64_t i = 0; i < a->length; i++) total += data[i];
    return total;
}

SHARED _Noreturn void march_panic_user(void *message) {
    (void)message;
    __builtin_trap();
}

/* Clang lowers March's checked i64 multiplication to a widened multiply.
 * Build the result from 32-bit limbs so this freestanding helper does not
 * itself depend on compiler-rt. */
SHARED __uint128_t __multi3(__uint128_t a, __uint128_t b) {
    uint64_t x = (uint64_t)a, y = (uint64_t)b;
    uint64_t x0 = (uint32_t)x, x1 = x >> 32;
    uint64_t y0 = (uint32_t)y, y1 = y >> 32;
    uint64_t lo = x0 * y0;
    uint64_t mid = x1 * y0 + (lo >> 32);
    uint64_t carry = (uint32_t)mid + x0 * y1;
    uint64_t hi = x1 * y1 + (mid >> 32) + (carry >> 32);
    hi += x * (uint64_t)(b >> 64) + y * (uint64_t)(a >> 64);
    return ((__uint128_t)hi << 64) | ((carry << 32) | (uint32_t)lo);
}

/* March's erased Float slots carry a pointer to a boxed binary64 value. */
typedef struct {
    int64_t refs;
    int32_t tag;
    int32_t pad;
    double value;
} FloatBox;

SHARED void *march_alloc_float(double value) {
    FloatBox *box = allocate_scalar(sizeof(*box));
    *box = (FloatBox){ .refs = 1, .tag = -3, .value = value };
    return box;
}

SHARED double march_unbox_float(const void *box) {
    return ((const FloatBox *)box)->value;
}

/* A March list cell: its tag at byte 8 (1 for Cons), then the boxed head and
 * the tail in eight-byte slots. */
static const void *list_field(const void *cell, size_t offset) {
    return *(const void *const *)((const char *)cell + offset);
}
static int is_cons(const void *cell) { return *(const int32_t *)((const char *)cell + 8) == 1; }

SHARED Array *native_f32_arr_from_list(const void *list) {
    int64_t length = 0;
    for (const void *cell = list; is_cons(cell); cell = list_field(cell, 24)) length++;
    Array *a = allocate(length, 2, sizeof(float));
    float *data = (float *)(a + 1);
    for (int64_t i = 0; i < length; i++, list = list_field(list, 24)) {
        data[i] = (float)march_unbox_float(list_field(list, 16));
    }
    return a;
}

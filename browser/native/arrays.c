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

#define ARRAY_OPS(name, type, value_type, kind)                                            \
    Array *native_##name##_arr_make(int64_t len, value_type value) {               \
        Array *a = allocate(len, kind, sizeof(type));                          \
        type *data = (type *)(a + 1);                                          \
        for (int64_t i = 0; i < len; i++) data[i] = (type)value;                 \
        return a;                                                             \
    }                                                                         \
    int64_t native_##name##_arr_length(const Array *a) { return a->length; }     \
    value_type native_##name##_arr_get(const Array *a, int64_t i) {                \
        if (i < 0 || i >= a->length) __builtin_trap();                           \
        return ((const type *)(a + 1))[i];                                     \
    }                                                                         \
    Array *native_##name##_arr_set(Array *a, int64_t i, value_type value) {          \
        if (i < 0 || i >= a->length) __builtin_trap();                           \
        if (a->refs != 1) {                                                    \
            Array *copy = allocate(a->length, kind, sizeof(type));              \
            memcpy(copy + 1, a + 1, (size_t)a->length * sizeof(type));          \
            if (a->refs > 1) a->refs--;                                        \
            a = copy;                                                         \
        }                                                                     \
        ((type *)(a + 1))[i] = (type)value;                                     \
        return a;                                                             \
    }

/* March's Wasm runtime provides the Int and Float array operations. */
ARRAY_OPS(i32, int32_t, int64_t, 3)
ARRAY_OPS(u8, uint8_t, int64_t, 4)
ARRAY_OPS(f32, float, double, 2)

int64_t native_int_arr_sum(const Array *a) {
    const int64_t *data = (const int64_t *)(a + 1);
    int64_t total = 0;
    for (int64_t i = 0; i < a->length; i++) total += data[i];
    return total;
}

#include <stddef.h>
#include <stdint.h>

/* The freestanding March runtime leaves decimal conversion to the host. */
#undef march_string_to_float
#undef march_float_to_string

extern void *march_alloc(int64_t size);
extern void *march_alloc_float(double value);
extern void *march_string_lit(const char *text, int64_t length);
extern const char *march_string_data_ptr(void *text);
extern int64_t march_string_byte_length(void *text);

/* Only the browser host handles decimal conversion. These are also available
 * in Node's WASM tests through the same host adapter. */
__attribute__((import_module("numbers"), import_name("parse")))
extern double parse_number(const char *text, int32_t length);
__attribute__((import_module("numbers"), import_name("format")))
extern int32_t format_number(double value, char *text);

void *march_string_to_float(void *text) {
    char *option = march_alloc(24);
    double value = parse_number(march_string_data_ptr(text), march_string_byte_length(text));
    if (!__builtin_isnan(value)) {
        *(int32_t *)(option + 8) = 1;
        *(void **)(option + 16) = march_alloc_float(value);
    }
    return option;
}

void *march_float_to_string(double value) {
    char *data = march_alloc(33);
    int32_t length = format_number(value, data);
    if (length <= 0 || length > 32) __builtin_trap();
    data[length] = '\0';
    return march_string_lit(data, length);
}

int64_t march_string_byte_at(void *text, int64_t index) {
    if (!text || index < 0 || index >= march_string_byte_length(text)) return -1;
    return (unsigned char)march_string_data_ptr(text)[index];
}

void *march_char_from_int(int64_t value) {
    char *data = march_alloc(2);
    data[0] = (unsigned char)value;
    data[1] = '\0';
    return march_string_lit(data, 1);
}

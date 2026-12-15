#include <stddef.h>
#include <stdint.h>

#include "march_wasm_heap.h"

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

/* The native JSON fast parser can decline any input. Returning Nil lets
 * Json.parse use its portable parser, including its normal diagnostics. */
void *march_json_parse_fast(void *text, int64_t max_depth) {
    (void)text;
    (void)max_depth;
    return march_alloc(24);
}

void *march_json_number_string(double value) {
    return march_float_to_string(value);
}

typedef struct {
    char *data;
    size_t length;
    size_t capacity;
} JsonBuffer;

static char *json_reserve(JsonBuffer *out, size_t length) {
    if (length > SIZE_MAX - out->length) __builtin_trap();
    size_t needed = out->length + length;
    if (needed > out->capacity) {
        size_t capacity = out->capacity ? out->capacity : 64;
        while (capacity < needed) {
            if (capacity > SIZE_MAX / 2) __builtin_trap();
            capacity *= 2;
        }
        char *data = march_wasm_heap_alloc_atomic(capacity);
        if (out->length) __builtin_memcpy(data, out->data, out->length);
        out->data = data;
        out->capacity = capacity;
    }
    char *start = out->data + out->length;
    out->length = needed;
    return start;
}

static void json_bytes(JsonBuffer *out, const char *bytes, size_t length) {
    if (length) __builtin_memcpy(json_reserve(out, length), bytes, length);
}

static void json_byte(JsonBuffer *out, char byte) {
    *json_reserve(out, 1) = byte;
}

static void json_quote(JsonBuffer *out, void *value) {
    static const char hex[] = "0123456789abcdef";
    const char *text = march_string_data_ptr(value);
    size_t length = march_string_byte_length(value);
    size_t start = 0;
    json_byte(out, '"');
    for (size_t i = 0; i < length; ++i) {
        unsigned char c = text[i];
        if (c >= 0x20 && c != '"' && c != '\\') continue;
        json_bytes(out, text + start, i - start);
        start = i + 1;
        json_byte(out, '\\');
        switch (c) {
        case '"': case '\\': json_byte(out, c); break;
        case '\b': json_byte(out, 'b'); break;
        case '\f': json_byte(out, 'f'); break;
        case '\n': json_byte(out, 'n'); break;
        case '\r': json_byte(out, 'r'); break;
        case '\t': json_byte(out, 't'); break;
        default:
            json_bytes(out, "u00", 3);
            json_byte(out, hex[c >> 4]);
            json_byte(out, hex[c & 15]);
            break;
        }
    }
    json_bytes(out, text + start, length - start);
    json_byte(out, '"');
}

static void *json_string(JsonBuffer *out) {
    size_t length = out->length;
    json_byte(out, '\0');
    return march_string_lit(out->data, length);
}

void *march_json_quote_string(void *value) {
    JsonBuffer out = {0};
    json_quote(&out, value);
    return json_string(&out);
}

/* March puts constructor tags at byte 8 and payloads in 8-byte slots
 * starting at byte 16, on Wasm as on native. */
static int32_t json_tag(const void *value) {
    return *(const int32_t *)((const char *)value + 8);
}

static void *json_field(const void *value, size_t index) {
    return *(void *const *)((const char *)value + 16 + 8 * index);
}

static void json_value(JsonBuffer *out, const void *value) {
    int32_t tag = json_tag(value);
    switch (tag) {
    case 0: json_bytes(out, "null", 4); break;
    case 1:
        if (*(const uint8_t *)((const char *)value + 16) & 1) json_bytes(out, "true", 4);
        else json_bytes(out, "false", 5);
        break;
    case 2: {
        char text[32];
        int32_t length = format_number(*(const double *)((const char *)value + 16), text);
        if (length <= 0 || length > sizeof(text)) __builtin_trap();
        json_bytes(out, text, length);
        break;
    }
    case 3: json_quote(out, json_field(value, 0)); break;
    case 4: case 5: {
        int object = tag == 5;
        json_byte(out, object ? '{' : '[');
        const void *first = json_field(value, 0);
        for (const void *cell = first; json_tag(cell) != 0; cell = json_field(cell, 1)) {
            if (cell != first) json_byte(out, ',');
            const void *item = json_field(cell, 0);
            if (object) {
                json_quote(out, json_field(item, 0));
                json_byte(out, ':');
                item = json_field(item, 1);
            }
            json_value(out, item);
        }
        json_byte(out, object ? '}' : ']');
        break;
    }
    default: __builtin_trap();
    }
}

void *march_json_encode_value(void *value) {
    JsonBuffer out = {0};
    json_value(&out, value);
    return json_string(&out);
}

#include <stddef.h>
#include <stdint.h>

extern void *memcpy(void *destination, const void *source, __SIZE_TYPE__ size);
extern int64_t march_string_byte_length(void *text);
extern const char *march_string_data_ptr(void *text);

__attribute__((import_module("details"), import_name("measure")))
extern double measure_details_text(const char *text, unsigned length, double size, double wrap, int metric);

enum { QUAD_WORDS = 16, MAX_QUADS = 16384, MAX_TEXT_BYTES = 131072 };
static float detail_quads[MAX_QUADS][QUAD_WORDS];
static char detail_text[MAX_TEXT_BYTES];
static unsigned detail_count, text_used;

void ur_details_ui_reset(void) {
    detail_count = 0;
    detail_text[0] = '\0';
    text_used = 1;
}

int64_t ur_details_text_store(void *text) {
    const int64_t length = march_string_byte_length(text);
    if (length <= 0 || length >= (int64_t)(sizeof(detail_text) - text_used)) return 0;
    const unsigned offset = text_used;
    memcpy(detail_text + offset, march_string_data_ptr(text), (unsigned)length);
    text_used += (unsigned)length;
    detail_text[text_used++] = '\0';
    return offset;
}

double ur_details_text_measure(void *text, double size, double wrap, int64_t metric) {
    const int64_t length = march_string_byte_length(text);
    if (length < 0 || length >= MAX_TEXT_BYTES || !(size > 0.0) || metric < 0 || metric > 2) return 0.0;
    return measure_details_text(march_string_data_ptr(text), (unsigned)length, size, wrap, (int)metric);
}

void ur_details_ui_publish(void *native_quads, int64_t count) {
    if (count < 0 || count > MAX_QUADS) return;
    detail_count = (unsigned)count;
    // March native numeric arrays store their payload after the 32-byte header.
    memcpy(detail_quads, (const char *)native_quads + 32, detail_count * sizeof(detail_quads[0]));
}

__attribute__((export_name("ur_details_quads")))
uintptr_t ur_details_quads(void) { return (uintptr_t)detail_quads; }

__attribute__((export_name("ur_details_count")))
unsigned ur_details_count(void) { return detail_count; }

__attribute__((export_name("ur_details_strings")))
uintptr_t ur_details_strings(void) { return (uintptr_t)detail_text; }

extern void *memset(void *dst, int value, __SIZE_TYPE__ size);
#include <stddef.h>
#include <stdint.h>

extern void march_entry(void) __asm__("_start");
extern void *march_string_lit(const char *text, int64_t size);
extern int64_t march_string_byte_length(void *text);
extern const char *march_string_data_ptr(void *text);
extern void *memcpy(void *dst, const void *src, __SIZE_TYPE__ size);

#include "march_wasm_heap.h"

/* The erased comparison reachable here is Map.int_cmp. Decode its signed
 * tagged immediates at wasm32 pointer width. */
int64_t march_poly_compare(void *left, void *right) {
    if (left == right) return 0;
    uintptr_t a = (uintptr_t)left, b = (uintptr_t)right;
    if (!(a & 1) || !(b & 1)) __builtin_trap();
    int32_t x = (int32_t)a >> 1, y = (int32_t)b >> 1;
    return (x > y) - (x < y);
}

/* Roots retained between commands. */
static void *city, *motion, *day_work, *prior_day_city, *coast, *coast_work, *wave_work;
/* The city the last plan preview would build, for its ghost; null when the last plan was refused or built. */
static void *plan_draft;
static void *restore_trips, *restore_route, *emergency_coast, *details_activity;
/* The coast field the ocean is drawn from, the city it was measured for, and
 * the next field while it is measured a stage at a time. */
static void *ocean_field, *ocean_city, *ocean_work;
static int restoring_save;
static int emergency_flags, emergency_streets, emergency_ms;
static uint8_t eruption_lots[2640];
static uint32_t eruption_revision;
static uint32_t wave_samples;
enum { DAY_ADVANCE = 0, REFRESH_SETTLED_CITY = 8 };
enum { UNDO_LIMIT = 16 };
static void *undo_cities[UNDO_LIMIT];
static double undo_clocks[UNDO_LIMIT];
static unsigned undo_count;
static int mesh_tick, prior_mesh_tick;
static int window_lamps, window_lamps_changed;
static int cut_side;
static double clock_phase, prior_phase, street_clock, traffic_time, traffic_dt;
void *ur_load_motion(void) { return motion; }
void ur_save_motion(void *value) { motion = value; }
int64_t ur_restoring_save(void) { return restoring_save; }
void *ur_restore_trips(void) { return restore_trips; }
void *ur_restore_route(void) { return restore_route; }
void ur_emergency_flags(int64_t flags) { emergency_flags = (int)flags; }
void ur_clear_eruption(void) {
    memset(eruption_lots, 0, sizeof(eruption_lots));
    eruption_revision++;
}
void ur_mark_eruption(int64_t lot) {
    if (lot >= 0 && lot < 2640) eruption_lots[lot] = 1;
}
int64_t ur_emergency_streets(void) { return emergency_streets; }
int64_t ur_emergency_ms(void) { return emergency_ms; }
int64_t ur_has_emergency_coast(void) { return emergency_coast != NULL; }
void *ur_load_emergency_coast(void) { return emergency_coast; }
void ur_save_emergency_coast(void *work) { emergency_coast = work; }
void ur_clear_emergency_coast(void) { emergency_coast = NULL; }
int64_t ur_history_length(void) { return undo_count; }
void *ur_history_city(int64_t index) { return undo_cities[index]; }
void ur_update_history(int64_t index, void *next) { undo_cities[index] = next; }
int64_t ur_scene_tick(void) { return mesh_tick; }
int64_t ur_prior_scene_tick(void) { return prior_mesh_tick; }
int64_t ur_scene_window_lamps(void) { return window_lamps; }
int64_t ur_scene_window_lamps_changed(void) { return window_lamps_changed; }
int64_t ur_scene_cut_side(void) { return cut_side; }
double ur_prior_phase(void) { return prior_phase; }
double ur_phase(void) { return clock_phase; }
double ur_street_clock(void) { return street_clock; }
double ur_motion_time(void) { return traffic_time; }
double ur_motion_dt(void) { return traffic_dt; }
static int tool, selected, end_parcel, crossing_built;
static int32_t info[3];
enum { SETTLE_IDLE, SETTLE_DAY, SETTLE_MONTH };
static int settling;
static int32_t pending_month;
static int completed_day;
static int day_scene_changed;
static int32_t sand_day;
static int sea_storms = 2;
static int next_sea_storms;
static int new_region_seed;
static int new_scenario;
static int64_t region_seed = -1;
enum { REGION_OPTIONS = 8 };
static int region_options[REGION_OPTIONS];
static int initial_clock;
static int32_t parcels[2640 * 3], buildings[2640];
static uint8_t landings[2640];
static uint32_t snapshot_revision;
static void reset_details(void);
static void collect_city(void) {
    enum { CITY_ROOTS = 15 };
    void *roots[CITY_ROOTS + UNDO_LIMIT] = {
        city, motion, day_work, prior_day_city, coast, coast_work, restore_trips, restore_route, emergency_coast,
        details_activity, ocean_field, ocean_city, ocean_work, wave_work, plan_draft
    };
    for (unsigned i = 0; i < undo_count; i++) roots[CITY_ROOTS + i] = undo_cities[i];
    march_wasm_heap_collect(roots, CITY_ROOTS + undo_count);
}

__attribute__((export_name("ur_live_bytes")))
uint32_t ur_live_bytes(void) { return march_wasm_heap_live_bytes(); }
__attribute__((export_name("ur_wave_samples")))
uint32_t ur_wave_samples(void) { return wave_samples; }

static void remember_city(void) {
    if (undo_count < UNDO_LIMIT) undo_count++;
    for (unsigned i = undo_count - 1; i > 0; i--) {
        undo_cities[i] = undo_cities[i - 1];
        undo_clocks[i] = undo_clocks[i - 1];
    }
    undo_cities[0] = city;
    undo_clocks[0] = street_clock;
}
int64_t ur_command(void) { return tool; }
int64_t ur_parcel(void) { return selected; }
int64_t ur_end_parcel(void) { return end_parcel; }
void ur_crossing_built(int64_t built) { crossing_built = built != 0; }
void *ur_load(void) { return city; }
int64_t ur_new_region_seed(void) { return new_region_seed; }
int64_t ur_new_scenario(void) { return new_scenario; }
int64_t ur_region_option(int64_t index) { return region_options[index]; }
void ur_hold_region(void *next) { city = next; }
int64_t ur_next_sea_storms(void) { return next_sea_storms; }
void ur_store_sea_storms(void *next, int64_t storms) {
    city = next;
    sea_storms = (int)storms;
}
int64_t ur_has_coast(void) { return coast != NULL; }
void *ur_load_coast(void) { return coast; }
void ur_save_coast(void *survey, int64_t samples) {
    coast = survey;
    coast_work = wave_work = NULL;
    wave_samples = (uint32_t)samples;
}
int64_t ur_has_coast_work(void) { return coast_work != NULL; }
/* A new sea forecast's waves (Ur.Session.WaveSurvey), surveyed a share per day step. */
int64_t ur_has_wave_work(void) { return wave_work != NULL; }
void *ur_load_wave_work(void) { return wave_work; }
void ur_save_wave_work(void *work) { wave_work = work; }
void *ur_load_coast_work(void) { return coast_work; }
void ur_save_coast_work(void *work) {
    coast = wave_work = NULL;
    wave_samples = 0;
    coast_work = work;
}

int64_t ur_has_ocean(void) { return ocean_field != NULL; }
void *ur_load_ocean(void) { return ocean_field; }
void *ur_ocean_city(void) { return ocean_city; }
void ur_store_ocean(void *field, void *measured) {
    ocean_field = field;
    ocean_city = measured;
    ocean_work = NULL;
}
int64_t ur_has_ocean_work(void) { return ocean_work != NULL; }
void *ur_load_ocean_work(void) { return ocean_work; }
void ur_save_ocean_work(void *work) { ocean_work = work; }

int64_t ur_day_pending(void) { return day_work != NULL; }
void *ur_day_work(void) { return day_work; }
int64_t ur_track_day_scene(void) { return prior_day_city != NULL; }
void *ur_prior_day_city(void) { return prior_day_city; }
void ur_finish_day_scene(int64_t changed) {
    day_scene_changed = changed != 0;
    prior_day_city = NULL;
}
void ur_store_day_work(void *next) {
    day_work = next;
    city = NULL;
}

void ur_publish_day(void *next, int64_t month) {
    city = next;
    day_work = NULL;
    pending_month = (int32_t)month;
    completed_day = 1;
}

void ur_publish_landings(const void *array) {
    const uint8_t *bytes = (const uint8_t *)array + 32;
    for (unsigned i = 0; i < sizeof(landings); i++) landings[i] = bytes[i];
}

void ur_publish(void *next, const void *heights, const void *roads, const void *zones, const void *levels,
                int64_t harbour, int64_t month, int64_t cash, int64_t clock, int64_t shaped_day, int64_t storms,
                int64_t seed) {
    if (tool >= 1 && tool <= 3 && city && info[0] < 0 && harbour >= 0) remember_city();
    /* Edits, undo and loaded cities can change the coast. */
    if (tool != REFRESH_SETTLED_CITY) {
        coast = coast_work = wave_work = NULL;
        wave_samples = 0;
    }
    city = next;
    initial_clock = (int)clock;
    sand_day = (int32_t)shaped_day;
    sea_storms = (int)storms;
    region_seed = seed;
    info[0] = (int32_t)harbour;
    info[1] = (int32_t)month;
    info[2] = (int32_t)cash;
    const int64_t *height = (const int64_t *)((const char *)heights + 32);
    const int64_t *road = (const int64_t *)((const char *)roads + 32);
    const int64_t *zone = (const int64_t *)((const char *)zones + 32);
    const int64_t *floors = (const int64_t *)((const char *)levels + 32);
    for (int i = 0; i < 2640; i++) {
        parcels[3*i] = (int32_t)height[i];
        parcels[3*i+1] = (int32_t)road[i];
        parcels[3*i+2] = (int32_t)zone[i];
        buildings[i] = (int32_t)floors[i];
    }
    snapshot_revision++;
}

#define EXPORT(name) __attribute__((export_name(#name)))
EXPORT(ur_sand_day) int32_t ur_sand_day(void) { return sand_day; }
EXPORT(ur_day_scene_changed) int ur_day_scene_changed(void) { return day_scene_changed; }
static void run_command(int command) {
    tool = command;
    march_entry();
    collect_city();
}

static int has_idle_city(void) { return city && !settling; }

static int begin_settlement(int mode) {
    if (!has_idle_city() || info[0] < 0) return 0;
    pending_month = info[1];
    prior_day_city = mode == SETTLE_DAY ? city : NULL;
    day_scene_changed = 0;
    selected = 0;
    settling = mode;
    return 1;
}

enum { SETTLEMENT_PENDING = 1, SETTLEMENT_DONE = 2 };
static int step_settlement(int mode) {
    if (settling != mode) return 0;
    /* Return to the collector between phases and publish the snapshot once. */
    completed_day = 0;
    run_command(DAY_ADVANCE);
    if (!completed_day || (mode == SETTLE_MONTH && pending_month == info[1])) return SETTLEMENT_PENDING;
    run_command(REFRESH_SETTLED_CITY);
    street_clock = initial_clock / 1000.0;
    settling = SETTLE_IDLE;
    return SETTLEMENT_DONE;
}

EXPORT(ur_step) int ur_step(int action, int parcel) {
    if (settling || (!city && (action < -4 || action >= 0)) || (city && action < 0) || action > 3 ||
        (action > 0 && (parcel < 0 || parcel >= 2640))) return 0;
    if (action == 0) {
        if (!begin_settlement(SETTLE_MONTH)) return 0;
        while (step_settlement(SETTLE_MONTH) == SETTLEMENT_PENDING) {}
        return 1;
    }
    int founding = !city || info[0] < 0;
    if (!city) reset_details();
    selected = parcel;
    run_command(action);
    if (founding) street_clock = initial_clock / 1000.0;
    return 1;
}
EXPORT(ur_overpass) int ur_overpass(int start, int end) {
    if (!has_idle_city() || info[0] < 0 || start < 0 || start >= 2640 || end < 0 || end >= 2640) return 0;
    tool = 6;
    selected = start;
    end_parcel = end;
    crossing_built = 0;
    march_entry();
    collect_city();
    return crossing_built;
}

EXPORT(ur_info) uintptr_t ur_info(void) { return (uintptr_t)info; }
EXPORT(ur_parcels) uintptr_t ur_parcels(void) { return (uintptr_t)parcels; }
EXPORT(ur_buildings) uintptr_t ur_buildings(void) { return (uintptr_t)buildings; }
EXPORT(ur_landings) uintptr_t ur_landings(void) { return (uintptr_t)landings; }

enum { TOOLBAR_COMMAND = 9, BUILD_COMMAND = 10, LAYER_COMMAND = 11, REFRESH_COMMAND = 12,
       SAVE_COMMAND = 13, LOAD_COMMAND = 14, RESTORE_COMMAND = 15, INSPECT_COMMAND = 16, FACILITY_EDIT_COMMAND = 17,
       EMERGENCY_COMMAND = 18, NEW_REGION_COMMAND = 19, SURVEY_REGION_COMMAND = 20, SET_SEA_STORMS_COMMAND = 21,
       ROAD_SNAP_COMMAND = 22, DETAILS_COMMAND = 23, CITY_NAME_COMMAND = 24 };

EXPORT(ur_sea_storms) int ur_sea_storms(void) { return sea_storms; }
EXPORT(ur_region_seed) double ur_region_seed(void) { return (double)region_seed; }
EXPORT(ur_set_sea_storms) int ur_set_sea_storms(int level) {
    if (!has_idle_city() || level < 0 || level > 4) return 0;
    if (level != sea_storms) {
        next_sea_storms = level;
        run_command(SET_SEA_STORMS_COMMAND);
    }
    return 1;
}

enum { TOOLBAR_ROWS = 256, PIN_LIMIT = 24 };
static int32_t toolbar_rows[TOOLBAR_ROWS][12];
static char toolbar_text[32768];
static unsigned toolbar_count, toolbar_text_used;

static unsigned copy_text(char *out, unsigned size, void *text) {
    int64_t length = march_string_byte_length(text);
    if (length < 0 || (uint64_t)length >= size) __builtin_trap();
    memcpy(out, march_string_data_ptr(text), (unsigned)length);
    out[length] = '\0';
    return (unsigned)length + 1;
}

static uint32_t name_entropy;
static char suggested_name[128];

int64_t ur_city_name_entropy(void) { return name_entropy; }
void ur_publish_city_name(void *text) { copy_text(suggested_name, sizeof suggested_name, text); }

EXPORT(ur_suggest_city_name) uintptr_t ur_suggest_city_name(uint32_t entropy) {
    name_entropy = entropy;
    run_command(CITY_NAME_COMMAND);
    return (uintptr_t)suggested_name;
}

enum { DETAILS_DRAW, DETAILS_CLICK, DETAILS_SELECT, DETAILS_PICK };
static int32_t details_state[9];
static int32_t details_result[5];
static int details_operation, details_argument, details_layer;
static double details_position[4];
static char details_message[512];

void ur_details_ui_reset(void);
int64_t ur_details_operation(void) { return details_operation; }
int64_t ur_details_argument(void) { return details_argument; }
int64_t ur_details_layer(void) { return details_layer; }
int64_t ur_details_field(int64_t i) { return details_state[i]; }
double ur_details_position(int64_t i) { return details_position[i]; }
int64_t ur_details_has_activity(void) { return details_activity != NULL; }
void *ur_details_activity(void) { return details_activity; }
void ur_details_store_activity(void *events) { details_activity = events; }

void ur_details_write_state(int64_t tab, int64_t month, int64_t lines, int64_t stock, int64_t crime,
                            int64_t council, int64_t parcel, int64_t site, int64_t choice) {
    const int32_t values[] = { tab, month, lines, stock, crime, council, parcel, site, choice };
    memcpy(details_state, values, sizeof values);
}

void ur_details_report(int64_t committed, int64_t lot, int64_t map_layer, int64_t select_tool, int64_t close) {
    const int32_t values[] = { committed, lot, map_layer, select_tool, close };
    memcpy(details_result, values, sizeof values);
}

void ur_details_commit(void *next, int64_t undo, void *message) {
    if (undo < 0) undo_count = 0;
    else if (undo > 0) remember_city();
    city = next;
    copy_text(details_message, sizeof details_message, message);
}

static void reset_details(void) {
    ur_details_write_state(0, 0, 0, -1, -1, -1, -1, -1, 0);
    ur_details_report(0, -1, -1, -1, 0);
    details_layer = 0;
    details_activity = NULL;
    details_message[0] = '\0';
}

static int details_coordinates(double w, double h, double mx, double my) {
    if (!has_idle_city() || !__builtin_isfinite(mx) || !__builtin_isfinite(my) ||
        !(w >= 400 && w <= 4096 && h >= 392 && h <= 4096)) return 0;
    const double values[] = { w, h, mx, my };
    memcpy(details_position, values, sizeof values);
    return 1;
}

EXPORT(ur_details_tab) int ur_details_tab(void) { return details_state[0]; }
EXPORT(ur_details_parcel) int ur_details_parcel(void) { return details_state[6]; }
EXPORT(ur_details_result) uintptr_t ur_details_result(void) { return (uintptr_t)details_result; }
EXPORT(ur_details_message) uintptr_t ur_details_message(void) { return (uintptr_t)details_message; }

EXPORT(ur_details_render) int ur_details_render(double w, double h, double mx, double my, int map_layer) {
    if (!details_coordinates(w, h, mx, my) || map_layer < 0 || map_layer > 42) return 0;
    details_layer = map_layer;
    details_operation = DETAILS_DRAW;
    ur_details_ui_reset();
    run_command(DETAILS_COMMAND);
    return 1;
}

EXPORT(ur_details_click) int ur_details_click(double w, double h, double mx, double my) {
    if (!details_coordinates(w, h, mx, my) || mx < 0 || mx > w || my < 0 || my > h) return 0;
    details_operation = DETAILS_CLICK;
    details_message[0] = '\0';
    run_command(DETAILS_COMMAND);
    return 1;
}

EXPORT(ur_details_select) int ur_details_select(int tab) {
    if (!has_idle_city() || tab < 0 || tab > 19) return 0;
    details_operation = DETAILS_SELECT;
    details_argument = tab;
    run_command(DETAILS_COMMAND);
    return 1;
}

EXPORT(ur_details_pick) int ur_details_pick(int lot, int map_layer) {
    if (!has_idle_city() || lot < 0 || lot >= 2640 || map_layer < 0 || map_layer > 42) return 0;
    details_operation = DETAILS_PICK;
    details_argument = lot;
    details_layer = map_layer;
    run_command(DETAILS_COMMAND);
    return 1;
}

static char insolvency_notice[256];

void ur_publish_insolvency(void *notice) {
    copy_text(insolvency_notice, sizeof insolvency_notice, notice);
}

EXPORT(ur_insolvency_notice) uintptr_t ur_insolvency_notice(void) {
    return insolvency_notice[0] ? (uintptr_t)insolvency_notice : 0;
}

static int32_t calendar[7];
static char calendar_weekday[8], calendar_weather[32];

void ur_publish_calendar(int64_t day, int64_t days, int64_t day_ms, int64_t temperature, int64_t soil_moisture,
                         void *weekday, void *weather) {
    copy_text(calendar_weekday, sizeof calendar_weekday, weekday);
    copy_text(calendar_weather, sizeof calendar_weather, weather);
    const int32_t values[] = { day, days, day_ms, temperature, soil_moisture,
        (int32_t)(uintptr_t)calendar_weekday, (int32_t)(uintptr_t)calendar_weather };
    memcpy(calendar, values, sizeof calendar);
}

EXPORT(ur_calendar) uintptr_t ur_calendar(void) { return (uintptr_t)calendar; }

static int32_t overview[13];
static char overview_text[384];

void ur_publish_overview(int64_t step, int64_t residents, int64_t employed, int64_t jobs,
                         int64_t housing, int64_t shops, int64_t work,
                         void *title, void *instruction, void *detail,
                         int64_t unemployed, int64_t projected_net, int64_t revenue) {
    const int32_t values[] = { step, residents, employed, jobs, housing, shops, work };
    memcpy(overview, values, sizeof values);
    void *texts[] = { title, instruction, detail };
    unsigned used = 0;
    for (unsigned i = 0; i < sizeof texts / sizeof texts[0]; i++) {
        overview[7 + i] = (int32_t)(uintptr_t)(overview_text + used);
        used += copy_text(overview_text + used, sizeof overview_text - used, texts[i]);
    }
    overview[10] = (int32_t)unemployed;
    overview[11] = (int32_t)projected_net;
    overview[12] = (int32_t)revenue;
}

EXPORT(ur_overview) uintptr_t ur_overview(void) { return (uintptr_t)overview; }

enum { INSPECTOR_ROWS = 24 };
static uintptr_t inspector_rows[INSPECTOR_ROWS][2];
static char inspector_text[8192];
static uint32_t inspector_controls[3]; /* Operation button text, staffing target and capacity. */
static unsigned inspector_count, inspector_text_used;
static int inspector_hour;

int64_t ur_inspection_hour(void) { return inspector_hour; }

static uintptr_t inspector_string(void *text) {
    char *start = inspector_text + inspector_text_used;
    inspector_text_used += copy_text(start, sizeof inspector_text - inspector_text_used, text);
    return (uintptr_t)start;
}

void ur_inspector_field(void *label, void *value) {
    if (march_string_byte_length(value) == 0) return;
    if (inspector_count == INSPECTOR_ROWS) __builtin_trap();
    inspector_rows[inspector_count][0] = inspector_string(label);
    inspector_rows[inspector_count++][1] = inspector_string(value);
}

void ur_inspector_publish_controls(void *operation, int64_t target, int64_t capacity) {
    inspector_controls[0] = march_string_byte_length(operation) > 0 ? inspector_string(operation) : 0;
    inspector_controls[1] = (uint32_t)target;
    inspector_controls[2] = (uint32_t)capacity;
}

EXPORT(ur_inspect) unsigned ur_inspect(int lot, int hour) {
    inspector_count = inspector_text_used = 0;
    memset(inspector_controls, 0, sizeof inspector_controls);
    if (!has_idle_city() || info[0] < 0 || lot < 0 || lot >= 2640 || hour < 0 || hour > 23) return 0;
    selected = lot;
    inspector_hour = hour;
    run_command(INSPECT_COMMAND);
    return inspector_count;
}

EXPORT(ur_inspector_rows) uintptr_t ur_inspector_rows(void) { return (uintptr_t)inspector_rows; }
EXPORT(ur_inspector_controls) uintptr_t ur_inspector_controls(void) { return (uintptr_t)inspector_controls; }

static int32_t toolbar_string(void *text) {
    char *start = toolbar_text + toolbar_text_used;
    toolbar_text_used += copy_text(start, sizeof(toolbar_text) - toolbar_text_used, text);
    return (int32_t)(uintptr_t)start;
}

void ur_toolbar_row(int64_t group, int64_t page, int64_t id, void *name, void *icon, void *lock,
                    int64_t cost, int64_t upkeep, int64_t kind, int64_t rise, int64_t low, int64_t high) {
    if (toolbar_count >= TOOLBAR_ROWS) __builtin_trap();
    int32_t row[12] = { (int32_t)group, (int32_t)page, (int32_t)id, toolbar_string(name),
        toolbar_string(icon), toolbar_string(lock), (int32_t)cost, (int32_t)upkeep,
        (int32_t)kind, (int32_t)rise, (int32_t)low, (int32_t)high };
    memcpy(toolbar_rows[toolbar_count++], row, sizeof row);
}

EXPORT(ur_read_toolbar) unsigned ur_read_toolbar(void) {
    toolbar_count = toolbar_text_used = 0;
    if (has_idle_city()) run_command(TOOLBAR_COMMAND);
    return toolbar_count;
}
EXPORT(ur_toolbar_ptr) uintptr_t ur_toolbar_ptr(void) { return (uintptr_t)toolbar_rows; }

static struct { int tool, start, target, mode, spacing, rise, spot, flags, commit; } plan;
static struct { int lot, flip; } pins[PIN_LIMIT];
static int pin_count;
static int32_t plan_result[9];
static uint8_t plan_tiles[2640];
static char plan_message[1024];
static char plan_impacts[512], plan_clearance[96];
static float plan_profile[46][3];
static unsigned plan_profile_count;

static void clear_plan_preview(void) {
    memset(plan_tiles, 0, sizeof plan_tiles);
    plan_impacts[0] = plan_clearance[0] = '\0';
    plan_profile_count = 0;
}

int64_t ur_plan_tool(void) { return plan.tool; }
int64_t ur_plan_start(void) { return plan.start; }
int64_t ur_plan_target(void) { return plan.target; }
int64_t ur_plan_mode(void) { return plan.mode; }
int64_t ur_plan_spacing(void) { return plan.spacing; }
int64_t ur_plan_rise(void) { return plan.rise; }
int64_t ur_plan_spot(void) { return plan.spot; }
int64_t ur_plan_flags(void) { return plan.flags; }
int64_t ur_plan_commit(void) { return plan.commit; }
int64_t ur_plan_pin_count(void) { return pin_count; }
int64_t ur_plan_pin(int64_t i) { return pins[i].lot; }
int64_t ur_plan_flip(int64_t i) { return pins[i].flip; }

void ur_plan_report(int64_t valid, int64_t changed, int64_t committed, int64_t cost, int64_t blocked,
                    int64_t upkeep, int64_t rise, int64_t tiles, int64_t end, void *message) {
    int32_t result[] = { (int32_t)valid, (int32_t)changed, (int32_t)committed,
        (int32_t)cost, (int32_t)blocked, (int32_t)upkeep, (int32_t)rise, (int32_t)tiles, (int32_t)end };
    memcpy(plan_result, result, sizeof result);
    copy_text(plan_message, sizeof plan_message, message);
}
void ur_plan_tile(int64_t lot) { if (lot >= 0 && lot < 2640) plan_tiles[lot] = 1; }
void ur_plan_details(void *impacts, void *clearance) {
    copy_text(plan_impacts, sizeof plan_impacts, impacts);
    copy_text(plan_clearance, sizeof plan_clearance, clearance);
}
void ur_plan_sample(int64_t i, double ground_y, double deck_y, int64_t ground) {
    if (i < 0 || i >= 46) __builtin_trap();
    plan_profile[i][0] = (float)ground_y;
    plan_profile[i][1] = (float)deck_y;
    plan_profile[i][2] = ground ? 1.0f : 0.0f;
    plan_profile_count = (unsigned)i + 1;
}
void ur_plan_draft(void *next) { plan_draft = next; }
void *ur_plan_draft_city(void) { return plan_draft; }
void ur_plan_store(void *next) {
    remember_city();
    city = next;
}

enum { TOGGLE_FACILITY = 1, DECREASE_STAFFING = 2, INCREASE_STAFFING = 3 };
static int facility_action, facility_changed;
static char facility_message[1024];

int64_t ur_facility_action_code(void) { return facility_action; }

void ur_inspector_commit(void *next, void *message) {
    ur_plan_store(next);
    copy_text(facility_message, sizeof facility_message, message);
    facility_changed = 1;
}

EXPORT(ur_facility_action) int ur_facility_action(int lot, int action) {
    facility_changed = 0;
    facility_message[0] = '\0';
    if (!has_idle_city() || info[0] < 0 || lot < 0 || lot >= 2640 ||
        action < TOGGLE_FACILITY || action > INCREASE_STAFFING) return 0;
    selected = lot;
    facility_action = action;
    run_command(FACILITY_EDIT_COMMAND);
    if (facility_changed) run_command(REFRESH_COMMAND);
    return facility_changed;
}

EXPORT(ur_facility_message) uintptr_t ur_facility_message(void) { return (uintptr_t)facility_message; }

EXPORT(ur_clear_pins) void ur_clear_pins(void) { pin_count = 0; }
EXPORT(ur_add_pin) int ur_add_pin(int lot, int flip) {
    if (lot < 0 || lot >= 2640 || pin_count == PIN_LIMIT) return 0;
    pins[pin_count].lot = lot;
    pins[pin_count++].flip = flip != 0;
    return 1;
}
static int plan_allowed(int id, int start, int target, int mode, int spacing, int rise, int spot, int flags, int commit) {
    return has_idle_city() && info[0] >= 0 && id >= 1 && id <= 158 && start >= -1 && start < 2640 &&
           target >= -1 && target < 2640 && mode >= 0 && mode <= 10 && spacing >= 2 && spacing <= 16 &&
           rise >= 2 && rise <= 32 && spot >= 0 && spot <= 3 && flags >= 0 && flags <= 7 && commit >= 0 && commit <= 2;
}

EXPORT(ur_plan) int ur_plan(int id, int start, int target, int mode, int spacing, int rise, int spot, int flags, int commit) {
    if (!plan_allowed(id, start, target, mode, spacing, rise, spot, flags, commit)) return 0;
    plan.tool = id;
    plan.start = start;
    plan.target = target;
    plan.mode = mode;
    plan.spacing = spacing;
    plan.rise = rise;
    plan.spot = spot;
    plan.flags = flags;
    plan.commit = commit;
    plan_draft = 0;
    clear_plan_preview();
    run_command(BUILD_COMMAND);
    if (plan_result[2]) run_command(REFRESH_COMMAND);
    return 1;
}
EXPORT(ur_plan_result) uintptr_t ur_plan_result(void) { return (uintptr_t)plan_result; }
EXPORT(ur_plan_tiles) uintptr_t ur_plan_tiles(void) { return (uintptr_t)plan_tiles; }
EXPORT(ur_plan_message) uintptr_t ur_plan_message(void) { return (uintptr_t)plan_message; }
EXPORT(ur_plan_impacts) uintptr_t ur_plan_impacts(void) { return (uintptr_t)plan_impacts; }
EXPORT(ur_plan_clearance) uintptr_t ur_plan_clearance(void) { return (uintptr_t)plan_clearance; }
EXPORT(ur_plan_profile) uintptr_t ur_plan_profile(void) { return plan_profile_count ? (uintptr_t)plan_profile : 0; }

static int layer, overlay_count;
static uint32_t network_count;
/* Each tool's utility layer (Ur.Layers.utility_tool), written with the catalog. */
enum { TOOL_LAYERS = 512 };
static uint8_t tool_layers[TOOL_LAYERS];
void ur_tool_layer(int64_t tool, int64_t map_layer) {
    if (tool >= 0 && tool < TOOL_LAYERS) tool_layers[tool] = (uint8_t)map_layer;
}
EXPORT(ur_tool_layer_of) int ur_tool_layer_of(int tool) { return tool >= 0 && tool < TOOL_LAYERS ? tool_layers[tool] : 0; }
static uint8_t layer_colors[2640][4];
static char layer_legend[512];
int64_t ur_overlay_layer(void) { return layer; }
int64_t ur_overlay_count(void) { return overlay_count; }
void ur_layer_caption(void *caption) { copy_text(layer_legend, sizeof layer_legend, caption); }
EXPORT(ur_read_layer) int ur_read_layer(int id) {
    if (!has_idle_city() || id < 0 || id > 42 || id == 35) return 0;
    layer = id;
    memset(layer_colors, 0, sizeof layer_colors);
    layer_legend[0] = '\0';
    network_count = 0;
    if (id == 0) return 1;
    overlay_count = id == 38 ? 2640 : 60;
    for (selected = 0; selected < 2640; selected += overlay_count) run_command(LAYER_COMMAND);
    return 1;
}
EXPORT(ur_layer_colors) uintptr_t ur_layer_colors(void) { return (uintptr_t)layer_colors; }
EXPORT(ur_layer_legend) uintptr_t ur_layer_legend(void) { return (uintptr_t)layer_legend; }

EXPORT(ur_undo_count) unsigned ur_undo_count(void) { return undo_count; }
EXPORT(ur_undo) int ur_undo(void) {
    if (!has_idle_city() || !undo_count) return 0;
    city = undo_cities[0];
    street_clock = undo_clocks[0];
    details_activity = NULL;
    undo_count--;
    for (unsigned i = 0; i < undo_count; i++) {
        undo_cities[i] = undo_cities[i + 1];
        undo_clocks[i] = undo_clocks[i + 1];
    }
    run_command(RESTORE_COMMAND);
    return 1;
}

enum { UR_ABI_VERSION = 1, COMMAND_HEADER_WORDS = 2, PLAN_WORDS = 10 };
enum { START_CITY = 1, FOUND_HARBOUR, ADVANCE_MONTH, PLAN_BUILD, EDIT_FACILITY, UNDO_EDIT,
       BEGIN_MONTH, STEP_MONTH, BEGIN_DAY, STEP_DAY };
static int32_t command_buffer[COMMAND_HEADER_WORDS + PLAN_WORDS + PIN_LIMIT * 2];

EXPORT(ur_abi_version) unsigned ur_abi_version(void) { return UR_ABI_VERSION; }
EXPORT(ur_snapshot_ptr) uintptr_t ur_snapshot_ptr(void) {
    static const uint32_t layout[] = { 60, 44, 3, 3, (uintptr_t)info, (uintptr_t)parcels,
                                      (uintptr_t)buildings, (uintptr_t)landings };
    return (uintptr_t)layout;
}
EXPORT(ur_snapshot_revision) uint32_t ur_snapshot_revision(void) { return snapshot_revision; }
EXPORT(ur_command_buffer) uintptr_t ur_command_buffer(void) { return (uintptr_t)command_buffer; }
EXPORT(ur_command_capacity) unsigned ur_command_capacity(void) {
    return sizeof command_buffer / sizeof command_buffer[0];
}

static int apply_plan_command(const int32_t *args, unsigned words) {
    if (words < PLAN_WORDS) return 0;
    int count = args[9];
    if (count < 0 || count > PIN_LIMIT || words != PLAN_WORDS + (unsigned)count * 2) return 0;
    if (!plan_allowed(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], args[8])) return 0;
    const int32_t *points = args + PLAN_WORDS;
    for (int i = 0; i < count; ++i) {
        int lot = points[i * 2], flip = points[i * 2 + 1];
        if (lot < 0 || lot >= 2640 || (flip != 0 && flip != 1)) return 0;
    }
    ur_clear_pins();
    for (int i = 0; i < count; ++i) ur_add_pin(points[i * 2], points[i * 2 + 1]);
    return ur_plan(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], args[8]);
}

EXPORT(ur_apply_command) int ur_apply_command(unsigned words) {
    if (words < COMMAND_HEADER_WORDS || words > ur_command_capacity() || command_buffer[0] != UR_ABI_VERSION) return 0;
    const int32_t *args = command_buffer + COMMAND_HEADER_WORDS;
    unsigned length = words - COMMAND_HEADER_WORDS;
    switch (command_buffer[1]) {
      case START_CITY: return length == 1 && args[0] >= 0 && args[0] <= 2 && ur_step(-1 - args[0], 0);
      case FOUND_HARBOUR:
        return length == 1 && has_idle_city() && info[0] < 0 && args[0] >= 0 && args[0] < 2640 &&
               landings[args[0]] && ur_step(1, args[0]) && info[0] >= 0;
      case ADVANCE_MONTH: return length == 0 && ur_step(0, 0);
      case PLAN_BUILD: return apply_plan_command(args, length);
      case EDIT_FACILITY: return length == 2 && ur_facility_action(args[0], args[1]);
      case UNDO_EDIT: return length == 0 && ur_undo();
      case BEGIN_MONTH: return length == 0 && begin_settlement(SETTLE_MONTH);
      case STEP_MONTH: return length == 0 ? step_settlement(SETTLE_MONTH) : 0;
      case BEGIN_DAY: return length == 0 && begin_settlement(SETTLE_DAY);
      case STEP_DAY: return length == 0 ? step_settlement(SETTLE_DAY) : 0;
      default: return 0;
    }
}

enum { MAX_SAVE_BYTES = 8 * 1024 * 1024 };
static char save_data[MAX_SAVE_BYTES + 1];
static char save_error[1024];
static double saved_camera[4];
static int desktop_paused = 1, desktop_speed = 1;
int64_t ur_event_speed(void) { return desktop_speed; }
static unsigned save_length;
static int load_pending, load_ok;

void *ur_browser_save_input(void) { return march_string_lit(save_data, save_length); }
void ur_browser_save_output(void *text) {
    int64_t length = march_string_byte_length(text);
    if (length <= 0 || length > MAX_SAVE_BYTES) {
        memcpy(save_error, "This city exceeds the browser save size limit.", sizeof "This city exceeds the browser save size limit.");
        return;
    }
    copy_text(save_data, sizeof save_data, text);
    save_length = (unsigned)length;
}
void ur_browser_save_error(void *message) { copy_text(save_error, sizeof save_error, message); }
double ur_saved_cx(void) { return saved_camera[0]; }
double ur_saved_cz(void) { return saved_camera[1]; }
double ur_saved_zoom(void) { return saved_camera[2]; }
double ur_saved_yaw(void) { return saved_camera[3]; }
int64_t ur_saved_paused(void) { return desktop_paused; }
int64_t ur_details_game_paused(void) { return desktop_paused; }
int64_t ur_saved_speed(void) { return desktop_speed; }
void ur_browser_load_time_controls(int64_t paused, int64_t speed) {
    desktop_paused = paused;
    desktop_speed = speed;
}
EXPORT(ur_game_paused) int ur_game_paused(void) { return desktop_paused; }
EXPORT(ur_game_speed) int ur_game_speed(void) { return desktop_speed; }
EXPORT(ur_set_game_speed) int ur_set_game_speed(int speed) {
    if (!snapshot_revision || speed < 0 || speed > 4) return 0;
    desktop_paused = speed == 0;
    if (!desktop_paused) desktop_speed = speed;
    return 1;
}
void ur_browser_load_camera(double cx, double cz, double zoom, double yaw) {
    saved_camera[0] = cx;
    saved_camera[1] = cz;
    saved_camera[2] = zoom;
    saved_camera[3] = yaw;
}
void ur_browser_restore_city(void *next, int64_t clock, void *trips, void *route) {
    reset_details();
    city = next;
    street_clock = clock / 1000.0;
    restore_trips = trips;
    restore_route = route;
    restoring_save = 1;
    traffic_time = 0;
    undo_count = 0;
    load_ok = 1;
}

EXPORT(ur_save_city) unsigned ur_save_city(double cx, double cz, double zoom, double yaw) {
    save_length = 0;
    save_error[0] = '\0';
    load_pending = 0;
    if (!has_idle_city()) return 0;
    ur_browser_load_camera(cx, cz, zoom, yaw);
    run_command(SAVE_COMMAND);
    return save_length;
}
EXPORT(ur_save_bytes) uintptr_t ur_save_bytes(void) { return (uintptr_t)save_data; }
EXPORT(ur_save_error) uintptr_t ur_save_error(void) { return (uintptr_t)save_error; }
EXPORT(ur_saved_camera) uintptr_t ur_saved_camera(void) { return (uintptr_t)saved_camera; }
EXPORT(ur_load_buffer) uintptr_t ur_load_buffer(unsigned length) {
    load_pending = 0;
    save_error[0] = '\0';
    if (!has_idle_city() || !length || length > MAX_SAVE_BYTES) {
        memcpy(save_error, "Invalid browser save size.", sizeof "Invalid browser save size.");
        return 0;
    }
    load_pending = 1;
    save_length = length;
    save_data[length] = '\0';
    return (uintptr_t)save_data;
}
EXPORT(ur_load_city) int ur_load_city(void) {
    if (!has_idle_city() || !load_pending) return 0;
    load_pending = load_ok = 0;
    run_command(LOAD_COMMAND);
    if (load_ok) run_command(RESTORE_COMMAND);
    restoring_save = 0;
    restore_trips = restore_route = NULL;
    return load_ok;
}

EXPORT(ur_active_emergencies) int ur_active_emergencies(void) { return emergency_flags; }
EXPORT(ur_eruption_lots) uintptr_t ur_eruption_lots(void) { return (uintptr_t)eruption_lots; }
EXPORT(ur_eruption_revision) uint32_t ur_eruption_revision(void) { return eruption_revision; }
EXPORT(ur_emergencies_paused) int ur_emergencies_paused(void) { return desktop_paused; }
EXPORT(ur_emergency_speed) int ur_emergency_speed(void) { return desktop_speed; }
EXPORT(ur_pause_emergencies) void ur_pause_emergencies(int paused) {
    if (has_idle_city() && emergency_flags) desktop_paused = paused != 0;
}
EXPORT(ur_step_emergencies) int ur_step_emergencies(unsigned milliseconds, int streets) {
    if (!has_idle_city() || !emergency_flags || desktop_paused || !milliseconds || milliseconds > 100) return 0;
    emergency_ms = (int)milliseconds;
    emergency_streets = streets != 0;
    if (emergency_streets) traffic_time += milliseconds * desktop_speed / 1000.0;
    const uint32_t revision = snapshot_revision;
    // An eruption that reshapes the shelf needs the same staged survey as settlement.
    do { run_command(EMERGENCY_COMMAND); } while (emergency_coast);
    return revision != snapshot_revision;
}
/* Each batch covers four parcels, six layers of at most 4096 quads each.
 * A GPU instance carries the original two words plus its chunk origin. */
enum { BATCH_SIZE = 4, SCENE_LIMIT = BATCH_SIZE * 6 * 4096 };
static uint8_t cut_mask[BATCH_SIZE];

/* Overpasses and canal arches are smooth Strata models: 21 floats a quad, then
 * its voxel origin. A parcel of overpass is about 300 quads. */
enum { ARCH_LIMIT = 4096, ARCH_WORDS = 24 };
static float arch_quads[ARCH_LIMIT][ARCH_WORDS];
static uint32_t arch_count;

void ur_scene_arch(int64_t x, int64_t y, int64_t z, const void *floats, int64_t count) {
    if (count < 0 || count > ARCH_LIMIT - arch_count) __builtin_trap();
    const float *values = (const float *)((const char *)floats + 32);
    for (int64_t i = 0; i < count; i++) {
        float *quad = arch_quads[arch_count++];
        memcpy(quad, values + i * 21, 21 * sizeof(float));
        quad[21] = (float)x; quad[22] = (float)y; quad[23] = (float)z;
    }
}

void ur_scene_cut_lot(int64_t lot) {
    if (lot < selected || lot >= selected + BATCH_SIZE) __builtin_trap();
    cut_mask[lot - selected] = 1;
}
/* One bit per shadow voxel. Each column stores 32 vertical bits.
 * Each 8³ block and the layer publish their highest occupied voxel. */
enum { VOLUME_HEADER = 68, VOLUME_WORDS = VOLUME_HEADER + 1024,
       DECK_WORDS = 4 + 128 };
static uint32_t scene_volume[BATCH_SIZE * 4][VOLUME_WORDS];
static uint32_t scene_decks[BATCH_SIZE][DECK_WORDS];
static uint32_t *volume_layer;

void ur_scene_volume_begin(int64_t x, int64_t y, int64_t z, const void *heights);
void ur_scene_volume_box(int64_t x, int64_t low, int64_t z, int64_t w, int64_t high, int64_t d) {
    if (!volume_layer || x < 0 || z < 0 || w < 1 || d < 1 ||
        x + w > 32 || z + d > 32 || low < 0 || low >= high || high > 32) __builtin_trap();
    uint32_t mask = (UINT32_MAX >> (32 - (unsigned)high)) & (UINT32_MAX << (unsigned)low);
    if (volume_layer[0] < high) volume_layer[0] = (uint32_t)high;
    for (int zz = (int)z; zz < z + d; zz++) {
        for (int xx = (int)x; xx < x + w; xx++) {
            volume_layer[VOLUME_HEADER + zz * 32 + xx] |= mask;
        }
    }
    for (int cy = (int)low / 8; cy <= (high - 1) / 8; cy++) {
        uint32_t height = (uint32_t)(high - cy * 8);
        if (height > 8) height = 8;
        for (int cz = (int)z / 8; cz <= (z + d - 1) / 8; cz++) {
            for (int cx = (int)x / 8; cx <= (x + w - 1) / 8; cx++) {
                uint32_t *top = &volume_layer[4 + cy * 16 + cz * 4 + cx];
                if (*top < height) *top = height;
            }
        }
    }
}

void ur_scene_volume_begin(int64_t x, int64_t y, int64_t z, const void *heights) {
    int lot = (int)(x / 32 + z / 32 * 60) - selected;
    if (lot < 0 || lot >= BATCH_SIZE || y < 0 || y >= 128) __builtin_trap();
    volume_layer = scene_volume[lot * 4 + y / 32];
    volume_layer[1] = 1;
    const int64_t *hs = (const int64_t *)((const char *)heights + 32);
    for (int gz = 0; gz < 8; gz++) {
        for (int gx = 0; gx < 8; gx++) {
            int64_t high = hs[11 + gx + 10 * gz] - y;
            if (high > 0) ur_scene_volume_box(gx * 4, 0, gz * 4, 4, high > 32 ? 32 : high, 4);
        }
    }
}

void ur_scene_deck(int64_t slot, const void *shape, int64_t x, int64_t y, int64_t z) {
    int lot = (int)(slot / 4) - selected;
    if (lot < 0 || lot >= BATCH_SIZE || x < 1 || x > 32 ||
        y < 1 || y > 4 || z < 1 || z > 32) __builtin_trap();
    const uint8_t *bytes = (const uint8_t *)shape + 32;
    uint32_t *deck = scene_decks[lot];
    deck[0] = (uint32_t)slot + 1;
    deck[1] = (uint32_t)x; deck[2] = (uint32_t)y; deck[3] = (uint32_t)z;
    for (int zz = 0; zz < z; zz++) {
        for (int yy = 0; yy < y; yy++) {
            uint32_t row = 0;
            for (int xx = 0; xx < x; xx++) {
                if (bytes[xx + x * (yy + y * zz)]) row |= 1u << (unsigned)xx;
            }
            deck[4 + zz * 4 + yy] = row;
        }
    }
}

static uint8_t changed[(2640 + BATCH_SIZE - 1) / BATCH_SIZE];
static uint32_t scene_words[SCENE_LIMIT][8];
static uint32_t scene_count;
/* Translucent water, kept apart from the solid geometry that lights trace and picks hit. */
enum { WATER_LIMIT = 4096 };
static uint32_t water_words[WATER_LIMIT][8];
static uint32_t water_count;
enum { POSE_LIMIT = 17640, DYNAMIC_FIRST = 10600, LAMP_LIMIT = 128, MATERIAL_LIMIT = 256 };
enum { CHUNK_VOXELS = 32 * 32 * 32, CHUNK_LAMP_LIMIT = 64 };
static float poses[POSE_LIMIT + 1][8];
static float light[12], lamps[LAMP_LIMIT][8];
static uint32_t lamp_count, static_lamp_count;
static float static_lamps[SCENE_LIMIT][4];
static uint8_t chunk_lamps[CHUNK_VOXELS];
static unsigned chunk_lamp_first = CHUNK_VOXELS, chunk_lamp_end;

enum { FOOTPRINT_LIMIT = 512 };
typedef struct {
    int64_t slot;
    double x, y, z, dx, dz, half_length, half_width;
} Footprint;
static Footprint footprints[2][FOOTPRINT_LIMIT];
static unsigned footprint_frame, footprint_count[2];
static uint32_t capture_slot, capture_pose;
static int capture_origin[3];
static float emission[MATERIAL_LIMIT][4];
static uint8_t scene_textures[MATERIAL_LIMIT][1024];
static uint32_t material_count;

void ur_layer_cell(int64_t lot, int64_t material) {
    if (lot < 0 || lot >= 2640 || material < 0 || material >= material_count) return;
    const uint8_t *texel = scene_textures[material] + 4 * (8 * 16 + 8);
    for (unsigned i = 0; i < 3; i++) layer_colors[lot][i] = texel[i];
    layer_colors[lot][3] = 210;
}

static inline void write_quad(uint32_t *quad, uint32_t x, uint32_t y, uint32_t z, uint32_t word0, uint32_t word1) {
    quad[0] = word0; quad[1] = word1;
    quad[2] = quad[3] = quad[7] = 0;
    quad[4] = x; quad[5] = y; quad[6] = z;
}

static inline void append_scene_quad(uint32_t x, uint32_t y, uint32_t z, uint32_t word0, uint32_t word1) {
    write_quad(scene_words[scene_count++], x, y, z, word0, word1);
}

/* Ur.SceneMesh.face for the browser, writing into the March array itself. */
void ur_mesh_face(void *mesh, int64_t quad, int64_t word0, int64_t word1) {
    const int64_t length = ((const int64_t *)mesh)[2];
    if (quad < 0 || quad >= length / 2) __builtin_trap();
    uint32_t *words = (uint32_t *)((char *)mesh + 32);
    words[2 * quad] = (uint32_t)word0;
    words[2 * quad + 1] = (uint32_t)word1;
}

/* The utility network over a utility map layer (Ur.BrowserScene.utility_network).
 * It borrows the scene buffer, which the page copies out after each batch and
 * frame: ur_read_layer fills it and the page copies it straight away. */
void ur_network_quads(int64_t x, int64_t y, int64_t z, const void *array, int64_t count) {
    const uint32_t *words = (const uint32_t *)((const char *)array + 32);
    for (int64_t i = 0; i < count && network_count < SCENE_LIMIT; i++)
        write_quad(scene_words[network_count++], (uint32_t)x, (uint32_t)y, (uint32_t)z, words[2 * i], words[2 * i + 1]);
}
EXPORT(ur_network_ptr) uintptr_t ur_network_ptr(void) { return (uintptr_t)scene_words; }
EXPORT(ur_network_count) unsigned ur_network_count(void) { return network_count; }

void ur_scene_water(int64_t x, int64_t y, int64_t z, const void *mesh, int64_t count) {
    if (count < 0 || count > WATER_LIMIT - water_count) __builtin_trap();
    const uint32_t *words = (const uint32_t *)((const char *)mesh + 32);
    for (int64_t i = 0; i < count; ++i) {
        write_quad(water_words[water_count++], (uint32_t)x, (uint32_t)y, (uint32_t)z, words[2*i], words[2*i+1]);
    }
}

void ur_scene_quad(int64_t x, int64_t y, int64_t z, int64_t word0, int64_t word1) {
    if (scene_count >= SCENE_LIMIT) __builtin_trap();
    append_scene_quad((uint32_t)x, (uint32_t)y, (uint32_t)z, (uint32_t)word0, (uint32_t)word1);
}

void ur_scene_mesh(int64_t x, int64_t y, int64_t z, const void *mesh, int64_t count) {
    if (count < 0 || count > SCENE_LIMIT - scene_count) __builtin_trap();
    const uint32_t *words = (const uint32_t *)((const char *)mesh + 32);
    for (int64_t i = 0; i < count; ++i) {
        append_scene_quad((uint32_t)x, (uint32_t)y, (uint32_t)z, words[2*i], words[2*i+1]);
    }
}
void ur_scene_begin(int64_t slot, int64_t x, int64_t y, int64_t z, int64_t posed) {
    if (slot < 0 || slot >= POSE_LIMIT) __builtin_trap();
    capture_slot = (uint32_t)slot + 1;
    capture_pose = posed ? capture_slot : 0;
    capture_origin[0] = posed ? (int)(slot / 4 % 60 * 32) : (int)x;
    capture_origin[1] = (int)y;
    capture_origin[2] = posed ? (int)(slot / 4 / 60 * 32) : (int)z;
    if (posed) {
        float *pose = poses[capture_pose];
        for (int i = 0; i < 8; i++) pose[i] = 0;
        pose[3] = 0.25f;
        pose[7] = 1.0f;
    }
}

void ur_scene_part(const void *words, int64_t count) {
    uint32_t first = scene_count;
    ur_scene_mesh(capture_origin[0], capture_origin[1], capture_origin[2], words, count);
    for (uint32_t i = first; i < scene_count; i++) {
        scene_words[i][3] = capture_pose;
        scene_words[i][7] = capture_slot;
    }
}
void ur_scene_voxel(int64_t slot, double scale) { poses[slot + 1][3] = (float)scale; }
void ur_scene_pose(int64_t slot, double x, double y, double z,
                   double qx, double qy, double qz, double qw) {
    float *p = poses[slot + 1];
    p[0] = (float)x; p[1] = (float)y; p[2] = (float)z;
    p[4] = (float)qx; p[5] = (float)qy; p[6] = (float)qz; p[7] = (float)qw;
}
void ur_scene_fog(double near, double far) { light[8] = (float)near; light[9] = (float)far; }
void ur_scene_sun(double x, double y, double z, double r, double g, double b) {
    double length = __builtin_sqrt(x*x + y*y + z*z);
    light[0] = (float)(x / length); light[1] = (float)(y / length); light[2] = (float)(z / length);
    light[4] = (float)r; light[5] = (float)g; light[6] = (float)b;
}
void ur_scene_lamp(double x, double y, double z, double dx, double dz, int64_t material) {
    if (lamp_count >= LAMP_LIMIT) return;
    float *lamp = lamps[lamp_count++];
    lamp[0] = (float)(x * 0.25); lamp[1] = (float)(y * 0.25); lamp[2] = (float)(z * 0.25);
    lamp[3] = lamp[5] = 0; /* a beam: a beacon may have used this entry */
    lamp[4] = (float)dx; lamp[6] = (float)dz; lamp[7] = (float)material;
}
/* A flashing beacon: a lamp that lights all round (the shader's non-beam lamp). */
void ur_scene_beacon(double x, double y, double z, int64_t material) {
    if (lamp_count >= LAMP_LIMIT) return;
    float *lamp = lamps[lamp_count++];
    lamp[0] = (float)(x * 0.25); lamp[1] = (float)(y * 0.25); lamp[2] = (float)(z * 0.25);
    lamp[3] = 1; lamp[4] = lamp[5] = lamp[6] = 0; lamp[7] = (float)material;
}
/* Real seconds the streets have been drawn, for flashing beacons (Vk.time),
 * and the last frame's share of them. */
static double scene_seconds, scene_step;
double ur_scene_time(void) { return scene_seconds; }
double ur_scene_real_step(void) { return scene_step; }
/* Wildlife's clock: real seconds while the streets run, standing still while
 * they are paused, as the desktop's water clock does. */
static double wildlife_seconds, wildlife_step;
double ur_wildlife_time(void) { return wildlife_seconds; }
double ur_wildlife_step(void) { return wildlife_step; }
/* The camera the next frame is drawn from, for the wildlife it shows. */
static double view_values[5] = { 0, 0, 1000, 1.6, 0 };
EXPORT(ur_set_view) void ur_set_view(double x, double z, double zoom, double aspect, double yaw) {
    view_values[0] = x; view_values[1] = z; view_values[2] = zoom; view_values[3] = aspect; view_values[4] = yaw;
}
double ur_view_x(void) { return view_values[0]; }
double ur_view_z(void) { return view_values[1]; }
double ur_view_zoom(void) { return view_values[2]; }
double ur_view_aspect(void) { return view_values[3]; }
double ur_view_yaw(void) { return view_values[4]; }
/* Whether the wildlife meshes are kept (sv_body_begin) yet: once a module. */
static int wildlife_kept;
int64_t ur_wildlife_ready(void) { int64_t ready = wildlife_kept; wildlife_kept = 1; return ready; }
static int ash_kept;
int64_t ur_ash_ready(void) { int64_t ready = ash_kept; ash_kept = 1; return ready; }

static void write_static_lamp(unsigned slot, int64_t x, int64_t y, int64_t z, unsigned voxel, int64_t material) {
    if (slot >= SCENE_LIMIT) __builtin_trap();
    float *lamp = static_lamps[slot];
    lamp[0] = ((float)(x + (voxel & 31)) + 0.5f) * 0.25f;
    lamp[1] = ((float)(y + (voxel >> 10)) + 0.5f) * 0.25f;
    lamp[2] = ((float)(z + ((voxel >> 5) & 31)) + 0.5f) * 0.25f;
    lamp[3] = (float)material;
}

void ur_scene_static_lamp(int64_t x, int64_t y, int64_t z, int64_t index, int64_t material, int64_t every) {
    if (index < 0 || index >= CHUNK_VOXELS) __builtin_trap();
    unsigned voxel = (unsigned)index;
    if (!every) {
        write_static_lamp(static_lamp_count++, x, y, z, voxel, material);
        return;
    }
    /* Native writes the first lamp last, so it wins any voxel overlap. */
    if (!chunk_lamps[voxel]) chunk_lamps[voxel] = (uint8_t)material;
    if (chunk_lamp_first > voxel) chunk_lamp_first = voxel;
    if (chunk_lamp_end <= voxel) chunk_lamp_end = voxel + 1;
}

void ur_scene_flush_lamps(int64_t x, int64_t y, int64_t z) {
    /* Match Strata's voxel scan and cap for the lamps retained by a chunk. */
    unsigned seen = 0;
    for (unsigned voxel = chunk_lamp_first; voxel < chunk_lamp_end; voxel++) {
        int material = chunk_lamps[voxel];
        if (!material) continue;
        write_static_lamp(static_lamp_count + seen % CHUNK_LAMP_LIMIT, x, y, z, voxel, material);
        chunk_lamps[voxel] = 0;
        seen++;
    }
    static_lamp_count += seen < CHUNK_LAMP_LIMIT ? seen : CHUNK_LAMP_LIMIT;
    chunk_lamp_first = CHUNK_VOXELS;
    chunk_lamp_end = 0;
}

void ur_scene_footprint(int64_t slot, double x, double y, double z,
                        double dx, double dz, double length, double width) {
    unsigned index = footprint_count[footprint_frame];
    if (index >= FOOTPRINT_LIMIT) return;
    footprints[footprint_frame][index] = (Footprint){slot, x, y, z, dx, dz, length * 0.5 + 0.8, width * 0.5 + 0.8};
    footprint_count[footprint_frame] = index + 1;
}

static double min(double a, double b) { return a < b ? a : b; }
static double max(double a, double b) { return a > b ? a : b; }

/* Same swept footprint test as the desktop scene's pedestrian yield check. */
static int footprint_axis(double start, double end, double half, double *first, double *last) {
    double motion = end - start;
    if (__builtin_fabs(motion) < 1e-6) return __builtin_fabs(start) <= half;
    double a = (-half - start) / motion, b = (half - start) / motion;
    *first = max(*first, min(a, b));
    *last = min(*last, max(a, b));
    return *first <= *last;
}

int64_t ur_scene_blocked(double x0, double y0, double z0,
                         double x1, double y1, double z1, int64_t ignore) {
    for (unsigned frame = 0; frame < 2; frame++) {
        for (unsigned i = 0; i < footprint_count[frame]; i++) {
            const Footprint *v = &footprints[frame][i];
            if (v->slot == ignore || min(y0, y1) > v->y + 6 || max(y0, y1) < v->y - 4) continue;
            double ax = x0 - v->x, az = z0 - v->z, bx = x1 - v->x, bz = z1 - v->z;
            double a = ax * v->dx + az * v->dz, b = bx * v->dx + bz * v->dz;
            double side_a = az * v->dx - ax * v->dz, side_b = bz * v->dx - bx * v->dz;
            if (__builtin_fabs(a) <= v->half_length && __builtin_fabs(side_a) <= v->half_width &&
                bx * bx + bz * bz > ax * ax + az * az) continue;
            double first = 0, last = 1;
            if (footprint_axis(a, b, v->half_length, &first, &last) &&
                footprint_axis(side_a, side_b, v->half_width, &first, &last)) return 1;
        }
    }
    return 0;
}

int64_t ur_scene_night(void) { return clock_phase < 0.45 || clock_phase >= 1.35; }
void ur_scene_failed(void) { __builtin_trap(); }

void ur_scene_emission(int64_t id, int64_t r, int64_t g, int64_t b, int64_t strength) {
    if (id < 0 || id >= MATERIAL_LIMIT) __builtin_trap();
    float scale = (float)strength / (255.0f * 255.0f);
    emission[id][0] = (float)r * scale;
    emission[id][1] = (float)g * scale;
    emission[id][2] = (float)b * scale;
}
void ur_scene_texture(int64_t id, const void *array) {
    if (id < 0 || id >= MATERIAL_LIMIT) __builtin_trap();
    if ((uint32_t)id >= material_count) material_count = (uint32_t)id + 1;
    const uint8_t *bytes = (const uint8_t *)array + 32;
    for (int i = 0; i < 1024; ++i) scene_textures[id][i] = bytes[i];
}
EXPORT(ur_scene_batch) uint32_t ur_scene_batch(int first, double phase, int tick, int side) {
    if (!has_idle_city() || first < 0 || first >= 2640 || side < 0 || side > 4) return 0;
    tool = 4;
    mesh_tick = tick;
    cut_side = side;
    clock_phase = __builtin_isfinite(phase) ? phase : initial_clock / 1000.0;
    selected = first;
    scene_count = static_lamp_count = water_count = arch_count = 0;
    volume_layer = 0;
    memset(scene_volume, 0, sizeof(scene_volume));
    memset(scene_decks, 0, sizeof(scene_decks));
    memset(cut_mask, 0, sizeof(cut_mask));
    march_entry();
    collect_city();
    return scene_count;
}
/* One parcel of the last plan preview's city, drawn into the scene buffers like a batch of one, for the
 * plan's ghost. Returns the scene quads written (water in ur_scene_water_*), or 0 with no preview city. */
enum { GHOST_COMMAND = 29 };
EXPORT(ur_plan_ghost) uint32_t ur_plan_ghost(int lot) {
    if (!has_idle_city() || !plan_draft || lot < 0 || lot >= 2640) return 0;
    tool = GHOST_COMMAND;
    selected = lot;
    scene_count = static_lamp_count = water_count = arch_count = 0;
    volume_layer = 0;
    memset(scene_volume, 0, sizeof(scene_volume));
    memset(scene_decks, 0, sizeof(scene_decks));
    memset(cut_mask, 0, sizeof(cut_mask));
    march_entry();
    return scene_count;
}
/* The ghost's parcels allocate without collecting; collect once when the page has them all. */
EXPORT(ur_plan_ghost_done) void ur_plan_ghost_done(void) { collect_city(); }
EXPORT(ur_scene_cut_mask) uintptr_t ur_scene_cut_mask(void) { return (uintptr_t)cut_mask; }
EXPORT(ur_scene_volume_ptr) uintptr_t ur_scene_volume_ptr(void) { return (uintptr_t)scene_volume; }
EXPORT(ur_scene_volume_words) uint32_t ur_scene_volume_words(void) { return VOLUME_WORDS; }
EXPORT(ur_scene_decks_ptr) uintptr_t ur_scene_decks_ptr(void) { return (uintptr_t)scene_decks; }
EXPORT(ur_scene_deck_words) uint32_t ur_scene_deck_words(void) { return DECK_WORDS; }
EXPORT(ur_scene_ptr) uintptr_t ur_scene_ptr(void) { return (uintptr_t)scene_words; }
EXPORT(ur_scene_water_ptr) uintptr_t ur_scene_water_ptr(void) { return (uintptr_t)water_words; }
EXPORT(ur_scene_water_count) uint32_t ur_scene_water_count(void) { return water_count; }
EXPORT(ur_scene_arch_ptr) uintptr_t ur_scene_arch_ptr(void) { return (uintptr_t)arch_quads; }
EXPORT(ur_scene_arch_count) uint32_t ur_scene_arch_count(void) { return arch_count; }

/* The sea covers the 60 x 44 map and a 13-parcel ring, meshed a block of parcels at a time. */
enum { SEABED_SLOT = 20000 };
enum { OCEAN_CELLS = 86 * 70, OCEAN_BLOCK = 32, OCEAN_SYNC_COMMAND = 25, OCEAN_BLOCK_COMMAND = 26,
       OCEAN_EXPOSURE_COMMAND = 27 };
static uint32_t ocean_changes[OCEAN_CELLS];
static uint32_t ocean_change_count;
static float exposure[OCEAN_CELLS];
/* Whether a sector's exposure has been published yet. */
static int exposure_ready;
static float sea_state[4];
static int wind_sector;

void ur_ocean_parcel_changed(int64_t cell) {
    if (cell < 0 || cell >= OCEAN_CELLS || ocean_change_count >= OCEAN_CELLS) __builtin_trap();
    ocean_changes[ocean_change_count++] = (uint32_t)cell;
}
int64_t ur_wind_sector(void) { return wind_sector; }
void ur_publish_exposure(const void *array, int64_t count) {
    if (count != OCEAN_CELLS) __builtin_trap();
    memcpy(exposure, (const char *)array + 32, sizeof(exposure));
    exposure_ready = 1;
}
void ur_publish_sea(double wind_x, double wind_z, double height, double whitecaps) {
    sea_state[0] = (float)wind_x; sea_state[1] = (float)wind_z;
    sea_state[2] = (float)height; sea_state[3] = (float)whitecaps;
}
EXPORT(ur_ocean_cells) uint32_t ur_ocean_cells(void) { return OCEAN_CELLS; }
int64_t ur_ocean_block_size(void) { return OCEAN_BLOCK; }
EXPORT(ur_ocean_block) uint32_t ur_ocean_block(void) { return OCEAN_BLOCK; }
EXPORT(ur_ocean_sync) uint32_t ur_ocean_sync(void) {
    if (!has_idle_city()) return 0;
    ocean_change_count = 0;
    /* A published city is never edited in place. */
    if (ocean_field && city == ocean_city) return 0;
    /* Collect between the stages of measuring a coast. */
    do { run_command(OCEAN_SYNC_COMMAND); } while (ocean_work);
    return ocean_change_count;
}
EXPORT(ur_ocean_changed_ptr) uintptr_t ur_ocean_changed_ptr(void) { return (uintptr_t)ocean_changes; }
/* A parcel's corals stop at 12000 faces (Ur.ReefRender), over its seabed. */
enum { OCEAN_PARCEL_QUADS = 16384 };
static int32_t ocean_origin[3];
void ur_ocean_origin(int64_t x, int64_t y, int64_t z) {
    ocean_origin[0] = (int32_t)x; ocean_origin[1] = (int32_t)y; ocean_origin[2] = (int32_t)z;
}
void ur_ocean_quad(int64_t word0, int64_t word1) {
    if (scene_count >= SCENE_LIMIT) __builtin_trap();
    append_scene_quad((uint32_t)ocean_origin[0], (uint32_t)ocean_origin[1], (uint32_t)ocean_origin[2],
                      (uint32_t)word0, (uint32_t)word1);
}
void ur_ocean_surface_quad(int64_t word0, int64_t word1) {
    if (water_count >= WATER_LIMIT) __builtin_trap();
    write_quad(water_words[water_count++], (uint32_t)ocean_origin[0], (uint32_t)ocean_origin[1],
               (uint32_t)ocean_origin[2], (uint32_t)word0, (uint32_t)word1);
}
int64_t ur_ocean_has_room(void) { return scene_count <= SCENE_LIMIT - OCEAN_PARCEL_QUADS; }
static int ocean_next;
void ur_ocean_reached(int64_t cell) { ocean_next = (int)cell; }
EXPORT(ur_ocean_next) int ur_ocean_resume(void) { return ocean_next; }

EXPORT(ur_scene_ocean) uint32_t ur_scene_ocean(int first) {
    if (!has_idle_city() || !ocean_field || first < 0 || first >= OCEAN_CELLS) return 0;
    selected = first;
    scene_count = water_count = 0;
    run_command(OCEAN_BLOCK_COMMAND);
    /* The renderers know the seabed by its slot: it takes no planning tint,
     * and the tunnel cutaway opens it. */
    for (uint32_t i = 0; i < scene_count; i++) scene_words[i][7] = SEABED_SLOT;
    return scene_count;
}
EXPORT(ur_ocean_exposure) uintptr_t ur_ocean_exposure(int sector) {
    if (!has_idle_city() || !ocean_field || sector < 0 || sector > 15) return 0;
    wind_sector = sector;
    run_command(OCEAN_EXPOSURE_COMMAND);
    return (uintptr_t)exposure;
}
EXPORT(ur_sea_state) uintptr_t ur_sea_state(void) { return (uintptr_t)sea_state; }

/* The weather as the shaders' uniform: sky (overcast, wet, flash, rain), fall
 * (direction, clock), cloud (shadow count, darkness, veil on the sun), rain (cell count, rain
 * everywhere, local), 8 cells of two vectors and 64 shadow blobs. */
enum { RAIN_CELL_LIMIT = 8, BLOB_LIMIT = 64, CLOUD_BODIES = 32, CLOUD_LIMIT = 20000, CLOUD_COMMAND = 28 };
enum { WEATHER_FALL = 4, WEATHER_CLOUD = 8, WEATHER_RAIN = 12, WEATHER_CELLS = 16,
       WEATHER_BLOBS = WEATHER_CELLS + 16 * 4, WEATHER_FLOATS = WEATHER_BLOBS + BLOB_LIMIT * 4 };
static float weather[WEATHER_FLOATS];
static float cloud_poses[CLOUD_BODIES][8], cloud_published[CLOUD_BODIES][8];
static uint8_t cloud_shown[CLOUD_BODIES];
static uint32_t cloud_words[CLOUD_LIMIT][8];
static uint32_t cloud_quad_count;
static double weather_dt;
static float unit(double value) { return (float)(value < 0 ? 0 : value > 1 ? 1 : value); }
double ur_weather_dt(void) { return weather_dt; }
void ur_publish_weather(double overcast, double wet, double flash, double rain,
                        double wind_x, double wind_z, double clock) {
    weather[0] = unit(overcast); weather[1] = unit(wet); weather[2] = unit(flash); weather[3] = unit(rain);
    /* Rain falls at 9 m/s, slanted by the wind (Strata.Weather.apply). */
    double length = __builtin_sqrt(wind_x * wind_x + 81 + wind_z * wind_z);
    weather[WEATHER_FALL] = (float)(wind_x / length);
    weather[WEATHER_FALL + 1] = (float)(-9 / length);
    weather[WEATHER_FALL + 2] = (float)(wind_z / length);
    weather[WEATHER_FALL + 3] = (float)clock;
}
void ur_rain_cells(const void *array, int64_t count, double baseline) {
    const float *cells = (const float *)((const char *)array + 32);
    if (count < 0) count = 0;
    if (count > RAIN_CELL_LIMIT) count = RAIN_CELL_LIMIT;
    /* As sv_set_rain_cells: no cells and a negative baseline is one rain everywhere. */
    int local = count > 0 || baseline >= 0;
    weather[WEATHER_RAIN] = local ? (float)count : 0;
    weather[WEATHER_RAIN + 1] = local ? unit(baseline) : 0;
    weather[WEATHER_RAIN + 2] = (float)local;
    memcpy(weather + WEATHER_CELLS, cells, (size_t)count * 8 * sizeof(float));
}
/* As sv_set_cloud_veil: how much the cloud softens the sun's shadows. */
void ur_cloud_veil(double veil) { weather[WEATHER_CLOUD + 2] = unit(veil); }
void ur_cloud_shadows(const void *array, int64_t count, double darkness) {
    if (count < 0 || count > BLOB_LIMIT) __builtin_trap();
    weather[WEATHER_CLOUD] = (float)count;
    weather[WEATHER_CLOUD + 1] = unit(darkness);
    memcpy(weather + WEATHER_BLOBS, (const char *)array + 32, (size_t)count * 4 * sizeof(float));
}
static void check_body(int64_t body) {
    if (body < 0 || body >= CLOUD_BODIES) __builtin_trap();
}
void ur_cloud_show(int64_t body, int64_t shown) {
    check_body(body);
    cloud_shown[body] = shown != 0;
}
void ur_cloud_voxel(int64_t body, double scale) {
    check_body(body);
    cloud_poses[body][3] = (float)scale;
}
void ur_cloud_pose(int64_t body, double x, double y, double z, double qx, double qy, double qz, double qw) {
    check_body(body);
    float *pose = cloud_poses[body];
    pose[0] = (float)x; pose[1] = (float)y; pose[2] = (float)z;
    pose[4] = (float)qx; pose[5] = (float)qy; pose[6] = (float)qz; pose[7] = (float)qw;
}
void ur_cloud_quad(int64_t word0, int64_t word1) {
    if (cloud_quad_count >= CLOUD_LIMIT) __builtin_trap();
    uint32_t *quad = cloud_words[cloud_quad_count++];
    write_quad(quad, 0, 0, 0, (uint32_t)word0, (uint32_t)word1);
    quad[3] = (uint32_t)selected + 1;
}
EXPORT(ur_weather) uintptr_t ur_weather(void) { return (uintptr_t)weather; }
EXPORT(ur_cloud_count) uint32_t ur_cloud_count(void) { return CLOUD_BODIES; }
/* A hidden body is published with no size. */
EXPORT(ur_cloud_poses) uintptr_t ur_cloud_poses(void) {
    memcpy(cloud_published, cloud_poses, sizeof(cloud_published));
    for (int i = 0; i < CLOUD_BODIES; i++) {
        if (!cloud_shown[i]) cloud_published[i][3] = 0;
    }
    return (uintptr_t)cloud_published;
}
EXPORT(ur_cloud_quads) uintptr_t ur_cloud_quads(void) { return (uintptr_t)cloud_words; }
EXPORT(ur_cloud_body) uint32_t ur_cloud_body_mesh(int body) {
    if (!has_idle_city() || body < 0 || body >= CLOUD_BODIES) return 0;
    selected = body;
    cloud_quad_count = 0;
    run_command(CLOUD_COMMAND);
    return cloud_quad_count;
}
EXPORT(ur_scene_textures) uintptr_t ur_scene_textures(void) { return (uintptr_t)scene_textures; }
EXPORT(ur_scene_material_count) uint32_t ur_scene_material_count(void) { return material_count; }
EXPORT(ur_scene_batch_size) uint32_t ur_scene_batch_size(void) { return BATCH_SIZE; }

static double road_snap_values[8];
static int road_snap_straight, road_snap_result;
double ur_road_snap_value(int64_t index) { return road_snap_values[index]; }
int64_t ur_road_snap_straight(void) { return road_snap_straight; }
void ur_road_snap_result(int64_t result) { road_snap_result = (int)result; }

EXPORT(ur_scene_road_snap) int ur_scene_road_snap(int base, int from, double w, double h, double cx, double cz,
                                                 double zoom, double yaw, double mx, double my, int straight) {
    if (!has_idle_city() || base < 0 || base >= 2640 || w <= 0 || h <= 0 || zoom <= 0) return -1;
    const double values[] = { w, h, cx, cz, zoom, yaw, mx, my };
    for (unsigned i = 0; i < sizeof values / sizeof *values; i++) {
        if (!__builtin_isfinite(values[i])) return -1;
    }
    memcpy(road_snap_values, values, sizeof values);
    selected = base;
    end_parcel = from;
    road_snap_straight = straight != 0;
    run_command(ROAD_SNAP_COMMAND);
    return road_snap_result;
}

void ur_scene_changed_lot(int64_t lot) { changed[lot / BATCH_SIZE] = 1; }

EXPORT(ur_set_window_lamps) int ur_set_window_lamps(int enabled) {
    int changed = window_lamps != (enabled != 0);
    window_lamps = enabled != 0;
    return changed;
}

EXPORT(ur_scene_changes) uintptr_t ur_scene_changes(double before, double after, int before_tick, int after_tick, int relight_windows) {
    if (!has_idle_city()) return 0;
    tool = 7;
    prior_mesh_tick = before_tick;
    mesh_tick = after_tick;
    prior_phase = before;
    clock_phase = after;
    window_lamps_changed = relight_windows != 0;
    for (unsigned i = 0; i < sizeof(changed); i++) changed[i] = 0;
    march_entry();
    collect_city();
    return (uintptr_t)changed;
}

EXPORT(ur_set_street_clock) void ur_set_street_clock(double phase) {
    if (has_idle_city() && __builtin_isfinite(phase)) street_clock = phase;
}


/* ── Strata.Ffi.Vk for Ur's own modules ────────────────────────────────────
 * Wildlife and the volcano call Strata.Ffi.Vk themselves rather than through
 * Ur.Scene, upload a body once and then only pose and show it. The browser
 * keeps those bodies here between frames and draws the shown ones every frame:
 * voxel quads into the scene, smooth model quads moved to their pose into a
 * list of moving models drawn like the canal arches. */
enum { KEPT_BODIES = 1024, KEPT_QUADS = 131072, KEPT_MODEL_QUADS = 16384, KEPT_POSE_FIRST = 14200,
       MOVING_MODEL_LIMIT = 8192, MODEL_SLOTS = 8 };
typedef struct {
    int64_t slot;
    uint32_t quad, quads, model, models;
    int32_t origin[3];
    uint8_t used, posed, shown;
} KeptBody;
static KeptBody kept[KEPT_BODIES];
static uint32_t kept_quads[KEPT_QUADS][2], kept_quad_end;
/* Which quads are in the translucent partition (steam, ash), drawn as sprites. */
static uint8_t kept_translucent[KEPT_QUADS];
static float kept_models[KEPT_MODEL_QUADS][21];
static uint32_t kept_model_end;
static KeptBody *capturing_body;
static const float *model_floats[MODEL_SLOTS];
static uint32_t model_quads[MODEL_SLOTS];
static float moving_models[MOVING_MODEL_LIMIT][24];
static uint32_t moving_model_count;

static KeptBody *kept_body(int64_t slot, int create) {
    KeptBody *free_body = NULL;
    for (unsigned i = 0; i < KEPT_BODIES; i++) {
        if (kept[i].used && kept[i].slot == slot) return &kept[i];
        if (!kept[i].used && !free_body) free_body = &kept[i];
    }
    if (!create || !free_body) return NULL;
    *free_body = (KeptBody){ .slot = slot, .used = 1 };
    return free_body;
}
static uint32_t kept_pose(const KeptBody *body) { return KEPT_POSE_FIRST + (uint32_t)(body - kept) + 1; }

/* Copy [n] words to an equal or lower address. */
static void move_down(uint32_t *to, const uint32_t *from, size_t n) {
    for (size_t i = 0; i < n; i++) to[i] = from[i];
}
/* Bodies in the order their quads (or models) lie in the store, so moving each
 * down never overwrites one not yet moved. */
static unsigned kept_order[KEPT_BODIES];
static unsigned order_kept(int models) {
    unsigned n = 0;
    for (unsigned i = 0; i < KEPT_BODIES; i++) {
        if (!kept[i].used) continue;
        uint32_t at = models ? kept[i].model : kept[i].quad;
        unsigned j = n++;
        for (; j > 0 && (models ? kept[kept_order[j - 1]].model : kept[kept_order[j - 1]].quad) > at; j--)
            kept_order[j] = kept_order[j - 1];
        kept_order[j] = i;
    }
    return n;
}
/* Close the gaps re-uploaded and freed bodies left. */
static void compact_kept(void) {
    uint32_t end = 0;
    for (unsigned k = 0, n = order_kept(0); k < n; k++) {
        KeptBody *body = &kept[kept_order[k]];
        move_down(kept_quads[end], kept_quads[body->quad], body->quads * 2u);
        for (uint32_t q = 0; q < body->quads; q++) kept_translucent[end + q] = kept_translucent[body->quad + q];
        body->quad = end; end += body->quads;
    }
    kept_quad_end = end;
    end = 0;
    for (unsigned k = 0, n = order_kept(1); k < n; k++) {
        KeptBody *body = &kept[kept_order[k]];
        move_down((uint32_t *)kept_models[end], (const uint32_t *)kept_models[body->model], body->models * 21u);
        body->model = end; end += body->models;
    }
    kept_model_end = end;
}

/* A body is appended to the store; the store is compacted when it runs short. */
enum { KEPT_QUAD_ROOM = 32768, KEPT_MODEL_ROOM = 4096 };
static int64_t begin_kept(int64_t slot, int posed, int32_t x, int32_t y, int32_t z) {
    KeptBody *body = kept_body(slot, 1);
    if (!body) __builtin_trap();
    body->quads = body->models = 0;
    if (kept_quad_end > KEPT_QUADS - KEPT_QUAD_ROOM || kept_model_end > KEPT_MODEL_QUADS - KEPT_MODEL_ROOM)
        compact_kept();
    body->quad = kept_quad_end;
    body->model = kept_model_end;
    body->posed = (uint8_t)posed;
    body->shown = 1;
    body->origin[0] = x; body->origin[1] = y; body->origin[2] = z;
    if (posed) {
        float *pose = poses[kept_pose(body)];
        for (int i = 0; i < 8; i++) pose[i] = 0;
        pose[3] = 0.25f;
        pose[7] = 1.0f;
    }
    capturing_body = body;
    return 1;
}
int64_t sv_body_begin(int64_t slot) { return begin_kept(slot, 1, 0, 0, 0); }
int64_t sv_chunk_begin(int64_t slot, double x, double y, double z, int64_t level) {
    (void)level;
    return begin_kept(slot, 0, (int32_t)x, (int32_t)y, (int32_t)z);
}
int64_t sv_model_set(int64_t index, const void *floats, int64_t quads) {
    if (index < 0 || index >= MODEL_SLOTS || quads < 0) return 0;
    model_floats[index] = (const float *)((const char *)floats + 32);
    model_quads[index] = (uint32_t)quads;
    return 1;
}
int64_t sv_chunk_part(int64_t part, const void *array, int64_t count) {
    KeptBody *body = capturing_body;
    if (!body || count < 0) return 0;
    const uint32_t *words = (const uint32_t *)((const char *)array + 32);
    if (part == 3) {
        /* Model instances: Strata.Quad.pack_instance0 keeps the model id + 1 from bit 15. */
        for (int64_t i = 0; i < count; i++) {
            int64_t model = (int64_t)(words[2 * i] >> 15) - 1;
            if (model < 0 || model >= MODEL_SLOTS || !model_floats[model]) continue;
            uint32_t n = model_quads[model];
            if (kept_model_end + n > KEPT_MODEL_QUADS) __builtin_trap();
            memcpy(kept_models[kept_model_end], model_floats[model], n * sizeof kept_models[0]);
            kept_model_end += n;
            body->models += n;
        }
        return 1;
    }
    if (kept_quad_end + (uint64_t)count > KEPT_QUADS) __builtin_trap();
    memcpy(kept_quads[kept_quad_end], words, (size_t)count * sizeof kept_quads[0]);
    for (int64_t i = 0; i < count; i++) kept_translucent[kept_quad_end + i] = part == 2;
    kept_quad_end += (uint32_t)count;
    body->quads += (uint32_t)count;
    return 1;
}
int64_t sv_chunk_commit(void) { capturing_body = NULL; return 1; }
void sv_chunk_show(int64_t slot, int64_t shown) {
    KeptBody *body = kept_body(slot, 0);
    if (body) body->shown = shown != 0;
}
void sv_chunk_free(int64_t slot) {
    KeptBody *body = kept_body(slot, 0);
    if (body) body->used = 0;
}
void sv_slot_voxel(int64_t slot, double metres) {
    KeptBody *body = kept_body(slot, 0);
    if (body && body->posed) poses[kept_pose(body)][3] = (float)metres;
}
void sv_slot_pose(int64_t slot, double x, double y, double z, double qx, double qy, double qz, double qw) {
    KeptBody *body = kept_body(slot, 0);
    if (!body || !body->posed) return;
    float *p = poses[kept_pose(body)];
    p[0] = (float)x; p[1] = (float)y; p[2] = (float)z;
    p[4] = (float)qx; p[5] = (float)qy; p[6] = (float)qz; p[7] = (float)qw;
}
void sv_beacon(double x, double y, double z, int64_t material) { ur_scene_beacon(x, y, z, material); }
double sv_time(void) { return ur_scene_time(); }
/* Spray (Vk.spray): droplets thrown from a point, falling and fading, as the
 * desktop's spray ring keeps them (strata_vk.c sv_spray), drawn as sprites. */
enum { SPRAY_LIMIT = 2048, SPRITE_LIMIT = 6144 };
typedef struct { float x, y, z, born, vx, vy, vz, life, size, tex; } Droplet;
static Droplet droplets[SPRAY_LIMIT];
static uint32_t droplet_head;
static float spray_hash(uint32_t id, uint32_t salt) {
    uint32_t h = id * 2654435761u ^ salt * 2246822519u;
    h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; h ^= h >> 16;
    return (float)(h & 0xffffff) / 8388607.5f - 1.0f;
}
int64_t sv_spray(double x, double y, double z, double vx, double vy, double vz,
                 int64_t count, double spread, double life, int64_t tex) {
    if (life <= 0 || count <= 0) return 0;
    int64_t n = count > 512 ? 512 : count;
    for (int64_t i = 0; i < n; i++) {
        uint32_t id = droplet_head;
        Droplet *d = &droplets[droplet_head++ % SPRAY_LIMIT];
        d->x = (float)x + 0.35f * spray_hash(id, 1);
        d->y = (float)y + 0.15f * spray_hash(id, 2);
        d->z = (float)z + 0.35f * spray_hash(id, 3);
        d->born = (float)scene_seconds;
        d->vx = (float)(vx + spread * spray_hash(id, 4));
        d->vy = (float)(vy + spread * 0.5 * (spray_hash(id, 5) + 1.0f));
        d->vz = (float)(vz + spread * spray_hash(id, 6));
        d->life = (float)(life * (0.7 + 0.15 * (spray_hash(id, 7) + 1.0f)));
        d->size = 0.16f + 0.07f * spray_hash(id, 8);
        d->tex = (float)tex;
    }
    return n;
}

/* Camera-facing and translucent quads, far to near: four corners of (x, y, z
 * in quarter-metres, u, v), the material and how opaque, then two unused. */
static float sprites[SPRITE_LIMIT][24];
static float sprite_depth[SPRITE_LIMIT];
static uint32_t sprite_count;
static float *new_sprite(float depth) {
    if (sprite_count >= SPRITE_LIMIT) return NULL;
    sprite_depth[sprite_count] = depth;
    return sprites[sprite_count++];
}
/* The camera's right, up and forward (Ur.Scene.camera, camera.mjs). */
extern double march_math_sin(double), march_math_cos(double);
static void camera_axes(float *right, float *upward, float *forward) {
    float s = (float)march_math_sin(view_values[4]), c = (float)march_math_cos(view_values[4]);
    const float offset = 194, slope = 148, length = 244.0f;
    right[0] = c; right[1] = 0; right[2] = -s;
    upward[0] = -slope * s / length; upward[1] = offset / length; upward[2] = -slope * c / length;
    forward[0] = -offset * s / length; forward[1] = -slope / length; forward[2] = -offset * c / length;
}
static void draw_spray(void) {
    float right[3], upward[3], forward[3];
    camera_axes(right, upward, forward);
    float now = (float)scene_seconds;
    for (uint32_t i = 0; i < SPRAY_LIMIT; i++) {
        const Droplet *d = &droplets[i];
        float t = now - d->born;
        if (d->life <= 0 || t < 0 || t >= d->life) continue;
        float age = t / d->life;
        float x = d->x + d->vx * t, y = d->y + d->vy * t - 4.9f * t * t, z = d->z + d->vz * t;
        float half = d->size * (0.6f + 0.8f * age);
        float *s = new_sprite(x * forward[0] + y * forward[1] + z * forward[2]);
        if (!s) return;
        static const float corner[4][2] = { { -1, -1 }, { 1, -1 }, { -1, 1 }, { 1, 1 } };
        for (int k = 0; k < 4; k++) {
            float a = corner[k][0] * half, b = corner[k][1] * half;
            s[k * 5 + 0] = (x + right[0] * a + upward[0] * b) * 4;
            s[k * 5 + 1] = (y + right[1] * a + upward[1] * b) * 4;
            s[k * 5 + 2] = (z + right[2] * a + upward[2] * b) * 4;
            s[k * 5 + 3] = 0.5f + 0.5f * corner[k][0];
            s[k * 5 + 4] = 0.5f - 0.5f * corner[k][1];
        }
        s[20] = d->tex;
        s[21] = 0.85f * (1 - age);
        s[22] = s[23] = 0;
    }
}
/* Far to near, so each blends over what lies behind it. */
static void sort_sprites(void) {
    for (uint32_t i = 1; i < sprite_count; i++) {
        float key = sprite_depth[i], row[24];
        for (int k = 0; k < 24; k++) row[k] = sprites[i][k];
        uint32_t j = i;
        for (; j > 0 && sprite_depth[j - 1] < key; j--) {
            sprite_depth[j] = sprite_depth[j - 1];
            for (int k = 0; k < 24; k++) sprites[j][k] = sprites[j - 1][k];
        }
        sprite_depth[j] = key;
        for (int k = 0; k < 24; k++) sprites[j][k] = row[k];
    }
}
EXPORT(ur_scene_sprites_ptr) uintptr_t ur_scene_sprites_ptr(void) { return (uintptr_t)sprites; }
EXPORT(ur_scene_sprite_count) uint32_t ur_scene_sprite_count(void) { return sprite_count; }

/* The parts of March's native runtime that Ur.AppError.stop reaches (print, check
 * the authority, exit). The wasm runtime has none of them, and the bodies above
 * never fail an upload, so wildlife never stops the app: reaching one is a bug. */
int64_t march_cap_check_raw(void *kind, void *target) { (void)kind; (void)target; __builtin_trap(); }
void *march_cap_layers(void) { __builtin_trap(); }
void *march_cap_cwd(void) { __builtin_trap(); }
void *march_value_to_string(void *value) { (void)value; __builtin_trap(); }
int64_t march_process_exit(int64_t code) { (void)code; __builtin_trap(); }

/* A point of a posed body's model, in quarter-metres of the world. */
static void place_corner(const float *pose, const float *corner, float *out) {
    float s = pose[3], x = corner[0] * s, y = corner[1] * s, z = corner[2] * s;
    float qx = pose[4], qy = pose[5], qz = pose[6], qw = pose[7];
    float tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    out[0] = (pose[0] + x + qw * tx + (qy * tz - qz * ty)) * 4;
    out[1] = (pose[1] + y + qw * ty + (qz * tx - qx * tz)) * 4;
    out[2] = (pose[2] + z + qw * tz + (qx * ty - qy * tx)) * 4;
}

/* Every shown kept body into this frame: voxel quads into the scene, model
 * quads moved to the body's pose. */
/* A kept voxel quad as a sprite: its face's four corners in the body, moved to
 * the body's pose (Strata.Quad.pack0: x, y, z, w - 1, h - 1, face). */
static void kept_sprite(const float *pose, uint32_t word0, uint32_t word1) {
    float x = (float)(word0 & 31), y = (float)((word0 >> 5) & 31), z = (float)((word0 >> 10) & 31);
    float w = (float)(((word0 >> 15) & 31) + 1), h = (float)(((word0 >> 20) & 31) + 1);
    unsigned face = (word0 >> 25) & 7;
    float corners[4][3];
    for (int k = 0; k < 4; k++) {
        float a = (k & 1) ? w : 0, b = (k & 2) ? h : 0;
        float *c = corners[k];
        switch (face) {
            case 0: c[0] = x + a; c[1] = y + 1; c[2] = z + b; break;
            case 1: c[0] = x + a; c[1] = y; c[2] = z + b; break;
            case 2: c[0] = x + 1; c[1] = y + b; c[2] = z + a; break;
            case 3: c[0] = x; c[1] = y + b; c[2] = z + a; break;
            case 4: c[0] = x + a; c[1] = y + b; c[2] = z + 1; break;
            default: c[0] = x + a; c[1] = y + b; c[2] = z; break;
        }
    }
    float right[3], upward[3], forward[3], centre[3];
    camera_axes(right, upward, forward);
    float middle[3] = { (corners[0][0] + corners[3][0]) * 0.5f, (corners[0][1] + corners[3][1]) * 0.5f,
                        (corners[0][2] + corners[3][2]) * 0.5f };
    place_corner(pose, middle, centre);
    float *s = new_sprite((centre[0] * forward[0] + centre[1] * forward[1] + centre[2] * forward[2]) * 0.25f);
    if (!s) return;
    for (int k = 0; k < 4; k++) {
        place_corner(pose, corners[k], s + k * 5);
        s[k * 5 + 3] = (k & 1) ? w : 0;
        s[k * 5 + 4] = (k & 2) ? 0 : h;
    }
    s[20] = (float)(word1 & 65535);
    s[21] = 1;
    s[22] = s[23] = 0;
}

static void draw_frame_models(void);
static void draw_kept(void) {
    moving_model_count = 0;
    sprite_count = 0;
    for (unsigned i = 0; i < KEPT_BODIES; i++) {
        const KeptBody *body = &kept[i];
        if (!body->used || !body->shown) continue;
        uint32_t pose = body->posed ? kept_pose(body) : 0;
        for (uint32_t q = 0; q < body->quads && scene_count < SCENE_LIMIT; q++) {
            if (kept_translucent[body->quad + q]) {
                /* A chunk at an origin places its quads like a quarter-metre pose there. */
                const float fixed[8] = { body->origin[0] * 0.25f, body->origin[1] * 0.25f, body->origin[2] * 0.25f,
                                         0.25f, 0, 0, 0, 1 };
                kept_sprite(pose ? poses[pose] : fixed, kept_quads[body->quad + q][0], kept_quads[body->quad + q][1]);
                continue;
            }
            uint32_t *quad = scene_words[scene_count++];
            write_quad(quad, (uint32_t)body->origin[0], (uint32_t)body->origin[1], (uint32_t)body->origin[2],
                       kept_quads[body->quad + q][0], kept_quads[body->quad + q][1]);
            quad[3] = pose;
            quad[7] = pose ? pose : KEPT_POSE_FIRST + i + 1;
        }
        if (!pose) continue;
        for (uint32_t q = 0; q < body->models && moving_model_count < MOVING_MODEL_LIMIT; q++) {
            const float *model = kept_models[body->model + q];
            float *out = moving_models[moving_model_count++];
            for (int c = 0; c < 4; c++) {
                place_corner(poses[pose], model + c * 5, out + c * 5);
                out[c * 5 + 3] = model[c * 5 + 3];
                out[c * 5 + 4] = model[c * 5 + 4];
            }
            out[20] = model[20];
            out[21] = out[22] = out[23] = 0;
        }
    }
    draw_frame_models();
    draw_spray();
    sort_sprites();
}
/* Smooth model instances in a body drawn this frame through Ur.BrowserScene (a
 * canal crane's cable): the model's quads, moved at the end of the frame to the
 * pose the body was given. */
enum { FRAME_MODEL_LIMIT = 2048 };
static float frame_models[FRAME_MODEL_LIMIT][21];
static uint32_t frame_model_pose[FRAME_MODEL_LIMIT], frame_model_count;
int64_t ur_scene_model_set(int64_t index, const void *floats, int64_t quads) { return sv_model_set(index, floats, quads); }
void ur_scene_instance(const void *array, int64_t count) {
    if (!capture_pose || count < 0) return;
    const uint32_t *words = (const uint32_t *)((const char *)array + 32);
    for (int64_t i = 0; i < count; i++) {
        int64_t model = (int64_t)(words[2 * i] >> 15) - 1;
        if (model < 0 || model >= MODEL_SLOTS || !model_floats[model]) continue;
        for (uint32_t q = 0; q < model_quads[model] && frame_model_count < FRAME_MODEL_LIMIT; q++) {
            memcpy(frame_models[frame_model_count], model_floats[model] + q * 21, sizeof frame_models[0]);
            frame_model_pose[frame_model_count++] = capture_pose;
        }
    }
}
/* Vk.chunk_show for a body drawn this frame: a hidden one is drawn at no size. */
void ur_scene_body_show(int64_t slot, int64_t shown) {
    if (!shown && slot >= 0 && slot < POSE_LIMIT) poses[slot + 1][3] = 0;
}
static void draw_frame_models(void) {
    for (uint32_t q = 0; q < frame_model_count && moving_model_count < MOVING_MODEL_LIMIT; q++) {
        const float *pose = poses[frame_model_pose[q]], *model = frame_models[q];
        if (pose[3] == 0) continue;
        float *out = moving_models[moving_model_count++];
        for (int c = 0; c < 4; c++) {
            place_corner(pose, model + c * 5, out + c * 5);
            out[c * 5 + 3] = model[c * 5 + 3];
            out[c * 5 + 4] = model[c * 5 + 4];
        }
        out[20] = model[20];
        out[21] = out[22] = out[23] = 0;
    }
}

/* The water's clock (the page's, as the water shader has it) and the coast's
 * exposure to the wind, for boats riding the swell (Ur.Scene.float_ferries). */
static double water_seconds;
EXPORT(ur_set_water_time) void ur_set_water_time(double seconds) { water_seconds = seconds; }
double ur_water_time(void) { return water_seconds; }
void ur_scene_exposure(void *array) {
    float *out = (float *)((char *)array + 32);
    int64_t length = ((const int64_t *)array)[2];
    for (int64_t i = 0; i < length; i++) out[i] = exposure_ready && i < OCEAN_CELLS ? exposure[i] : 1.0f;
}

EXPORT(ur_scene_models_ptr) uintptr_t ur_scene_models_ptr(void) { return (uintptr_t)moving_models; }
EXPORT(ur_scene_model_count) uint32_t ur_scene_model_count(void) { return moving_model_count; }

extern uint64_t native_arr_copied_bytes;
static uint32_t frame_copied_bytes;
EXPORT(ur_frame_copied_bytes) uint32_t ur_frame_copied_bytes(void) { return frame_copied_bytes; }

/* Whether the frame's city lacked today's air, which the weather would then
 * rebuild (Ur.Sim.ensure_dawn). */
static uint32_t frame_air_stale;
void ur_report_stale_air(int64_t stale) { frame_air_stale = stale != 0; }
EXPORT(ur_frame_air_stale) uint32_t ur_frame_air_stale(void) { return frame_air_stale; }

EXPORT(ur_scene_frame) uint32_t ur_scene_frame(double time, double dt, double phase, int side, double real) {
    if (!has_idle_city() || side < 0 || side > 4) return 0;
    weather_dt = __builtin_isfinite(real) && real > 0 ? (real < 0.25 ? real : 0.25) : 0;
    scene_step = weather_dt;
    scene_seconds += weather_dt;
    wildlife_step = dt > 0 ? weather_dt : 0;
    wildlife_seconds += wildlife_step;
    if (emergency_flags && desktop_paused) {
        time = traffic_time;
        dt = 0;
        phase = street_clock;
    }
    tool = 5;
    cut_side = side;
    scene_count = lamp_count = 0;
    frame_model_count = 0;
    footprint_frame ^= 1;
    footprint_count[footprint_frame] = 0;
    traffic_time = time;
    traffic_dt = dt;
    street_clock = phase;
    clock_phase = phase - __builtin_floor(phase / 1.8) * 1.8;
    const uint64_t copied = native_arr_copied_bytes;
    march_entry();
    draw_kept();
    frame_copied_bytes = (uint32_t)(native_arr_copied_bytes - copied);
    light[10] = (float)lamp_count;
    collect_city();
    return scene_count;
}
EXPORT(ur_scene_poses) uintptr_t ur_scene_poses(void) { return (uintptr_t)poses; }
EXPORT(ur_scene_static_count) uint32_t ur_scene_static_count(void) { return static_lamp_count; }
EXPORT(ur_scene_static_ptr) uintptr_t ur_scene_static_ptr(void) { return (uintptr_t)static_lamps; }
EXPORT(ur_scene_pose_count) uint32_t ur_scene_pose_count(void) { return POSE_LIMIT + 1; }
EXPORT(ur_scene_dynamic_first) uint32_t ur_scene_dynamic_first(void) { return DYNAMIC_FIRST + 1; }
EXPORT(ur_scene_light) uintptr_t ur_scene_light(void) { return (uintptr_t)light; }
EXPORT(ur_scene_emission_ptr) uintptr_t ur_scene_emission_ptr(void) { return (uintptr_t)emission; }
EXPORT(ur_initial_clock) int ur_initial_clock(void) { return initial_clock; }
EXPORT(ur_scene_lamps) uintptr_t ur_scene_lamps(void) { return (uintptr_t)lamps; }

static int start_region(void) {
    city = motion = day_work = coast = coast_work = wave_work = emergency_coast = restore_trips = restore_route = NULL;
    reset_details();
    undo_count = wave_samples = 0;
    restoring_save = load_pending = load_ok = 0;
    emergency_ms = emergency_streets = 0;
    desktop_paused = desktop_speed = 1;
    save_length = 0;
    save_error[0] = '\0';
    memset(saved_camera, 0, sizeof saved_camera);
    pin_count = facility_changed = 0;
    facility_message[0] = plan_message[0] = layer_legend[0] = '\0';
    memset(plan_result, 0, sizeof plan_result);
    clear_plan_preview();
    memset(layer_colors, 0, sizeof layer_colors);
    memset(inspector_controls, 0, sizeof inspector_controls);
    traffic_time = traffic_dt = 0.0;
    scene_count = lamp_count = static_lamp_count = footprint_count[0] = footprint_count[1] = 0;
    collect_city();

    run_command(NEW_REGION_COMMAND);
    /* Keep each coast phase within the browser heap's collection limit. */
    do { run_command(SURVEY_REGION_COMMAND); } while (coast_work);
    street_clock = clock_phase = prior_phase = initial_clock / 1000.0;
    return 1;
}

EXPORT(ur_start_region) int ur_start_region(int seed, int size, int islands, int temperature, int founders,
                                           int mountains, int rainfall, int resources, int storms) {
    if (settling || seed < 0 || seed > 2147483646 ||
        islands < 1 || islands > 4 || founders < 16 || founders > 48 || founders % 8 != 0 ||
        size < 0 || size > 4 || temperature < 0 || temperature > 4 || mountains < 0 || mountains > 4 ||
        rainfall < 0 || rainfall > 4 || resources < 0 || resources > 4 || storms < 0 || storms > 4) return 0;

    /* The native setup array stores Resources at 4 and Mountains at 6. */
    const int options[REGION_OPTIONS] = { size, islands, temperature, founders, resources, rainfall, mountains, storms };
    memcpy(region_options, options, sizeof options);
    new_region_seed = seed;
    new_scenario = 0;
    return start_region();
}

EXPORT(ur_start_scenario) int ur_start_scenario(int scenario) {
    if (settling || scenario < 1 || scenario > 3) return 0;
    new_scenario = scenario;
    return start_region();
}

/* The freestanding March runtime lowers these operations to libm. */
__attribute__((import_module("math"), import_name("atan2")))
double ur_host_atan2(double y, double x);
double atan2(double y, double x) { return ur_host_atan2(y, x); }

__attribute__((import_module("math"), import_name("exp")))
double ur_host_exp(double x);
double exp(double x) { return ur_host_exp(x); }

__attribute__((import_module("math"), import_name("pow")))
double ur_host_pow(double x, double y);
double pow(double x, double y) { return ur_host_pow(x, y); }

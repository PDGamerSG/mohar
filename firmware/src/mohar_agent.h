/* Mohar agent. It guards one machine: a battery, a pump, a meter.
 *
 * Portable C99, no allocation, no I/O. The same source runs in three places:
 * compiled to WebAssembly for the simulated fleet, compiled for ESP32, and
 * compiled natively for the tests. The host calls:
 *   mohar_receive()  for every sealed token, whoever delivered it
 *   mohar_code()     for every 9-digit code typed on a keypad
 *   mohar_tick()     for every sensor reading; the only place power is ever cut
 *
 * Three rules hold for every machine, whoever holds the keys:
 *   a limit needs two signatures, the lender's and an independent guardian's;
 *   time the user has paid for cannot be taken away;
 *   silence never stops a machine. If the company disappears, the most that happens is the milder limit.
 *   mohar_health()   for every temperature reading, at least every two minutes
 */
#ifndef MOHAR_AGENT_H
#define MOHAR_AGENT_H
#include <stdint.h>
#include "monocypher-ed25519.h"

#define MOHAR_ID_SIZE 16
#define MOHAR_BODY_SIZE 40
#define MOHAR_TOKEN_SIZE 104 /* body + 64-byte Ed25519 signature */
#define MOHAR_LIMIT_SIZE 168 /* a limit: body + lender's signature + guardian's signature over the same body */
#define MOHAR_KEY_TOKEN_SIZE 200 /* body + 32 more bytes (new public key, or image hash) + root's signature + guardian's */

#define MOHAR_DAY 86400u
#define MOHAR_PARK_SECONDS 120u         /* no machine may be cut after standing idle for less than this */
#define MOHAR_NOTICE (2u * MOHAR_DAY)   /* shortest notice the pack accepts before any stop */
#define MOHAR_MAX_CREDIT (31u * MOHAR_DAY)
#define MOHAR_TAMPER_GRACE 1800u        /* a false alarm must not strand anyone at once */
#define MOHAR_EMERGENCY (4u * 3600u)
#define MOHAR_EMERGENCY_EVERY (30u * MOHAR_DAY)
#define MOHAR_TICK_GAP 10u              /* longer silence than this means "motion unknown" */
#define MOHAR_COUNTER_JUMP 1000u        /* a stolen key must not be able to use up all the numbers */
#define MOHAR_CODE_WINDOW 5u
#define MOHAR_MAX_BAD_CODES 5u
#define MOHAR_LOCKOUT 3600u
#define MOHAR_EVENTS 32u                /* events kept on the pack until the host collects them */
#define MOHAR_TRIAL 600u                /* new firmware must report healthy within this time or it is undone */
#define MOHAR_HOT 600                   /* 60.0 C: heat alarm */
#define MOHAR_CHARGE_MAX 450            /* 45.0 C and 0 C: outside this, charging is refused */
#define MOHAR_CHARGE_MIN 0
#define MOHAR_RISE 100                  /* 10.0 C within a minute or two: heat alarm at any temperature */
#define MOHAR_COOL 1800u                /* must stay cool this long before the alarm clears */
#define MOHAR_HEALTH_GAP 120u           /* longer silence than this is not counted as use */

/* The role is the key slot. A payments key cannot pause, whatever the token says. */
enum { MOHAR_PAYMENTS = 0, MOHAR_LENDER = 1, MOHAR_SERVICE = 2, MOHAR_ROOT = 3,
       MOHAR_GUARDIAN = 4, /* somebody other than the lender. Alone it can only help the user. */
       MOHAR_ROLES = 5 };

/* What kind of machine this is, fixed when it is built. No sealed command can change it, so no stolen key can weaken it. */
enum { MOHAR_BATTERY = 0, MOHAR_PUMP = 1, MOHAR_METER = 2, MOHAR_CARE = 3, MOHAR_KINDS = 4,
       MOHAR_CUSTOM = 4 }; /* a maker's own machine, with a profile that passed mohar_profile_fault */
typedef struct {
  int32_t busy_activity;  /* speed in 0.1 km/h, or water flow, that means "working" */
  int32_t busy_ma;        /* current that means "working" */
  uint32_t hold;          /* seconds of proven rest before a limit may start */
  uint32_t hold_in_use;   /* the same while someone is still using it (key on, watering turn running). 0 = never */
  uint32_t open, close;   /* a limit may start only between these seconds of the Indian day */
  uint32_t notice;        /* shortest notice before a limit, never under 48 h */
  uint8_t workdays;       /* 1 = and never on a Sunday */
  uint8_t may_limit;      /* 0 = this machine has no stop command at all */
  uint8_t only_slower;    /* 1 = the milder limit is allowed, a full stop is not. Unpaid work can go on, slowly */
} mohar_profile;
extern const mohar_profile MOHAR_PROFILES[MOHAR_KINDS];

/* The floor under every declared profile. A maker may be kinder than this, never harsher. */
#define MOHAR_IN_USE_FLOOR 1800u        /* rest needed while the user has not finished, unless the answer is "never" */
#define MOHAR_REST_MAX MOHAR_DAY        /* longer than this and the machine could never be limited at all */
#define MOHAR_OPEN_FLOOR (10u * 3600u)  /* help can be reached from 10:00 */
#define MOHAR_CLOSE_FLOOR (17u * 3600u) /* until 17:00 */
#define MOHAR_BLIND 0x7fffffff          /* as a threshold: this machine has no such sensor */
#define MOHAR_BLIND_HOURS (4u * 3600u)  /* a machine that cannot sense use gets a short window, on working days only */
enum { MOHAR_FAULT_NONE = 0, MOHAR_FAULT_THRESHOLD = 1, MOHAR_FAULT_REST = 2, MOHAR_FAULT_IN_USE = 3,
       MOHAR_FAULT_HOURS = 4, MOHAR_FAULT_NOTICE = 5, MOHAR_FAULT_BLIND = 6, MOHAR_FAULT_LATE = 7 };
/* Which part of a declared profile breaks the floor. 0 = none. */
int mohar_profile_fault(const mohar_profile *m);

/* Why a planned limit has not started. The machine says it itself, so nobody has to guess. */
enum { MOHAR_WAIT_NOTHING = 0, MOHAR_WAIT_NOTICE = 1, MOHAR_WAIT_BUSY = 2, MOHAR_WAIT_HOURS = 3, MOHAR_WAIT_PROTECTED = 4, MOHAR_WAIT_NEVER = 5, MOHAR_WAIT_EMERGENCY = 6 };

enum {
  MOHAR_ADD_CREDIT = 1,     /* value = seconds */
  MOHAR_SCHEDULE_PAUSE = 2, /* value = time of the pause */
  MOHAR_CANCEL_PAUSE = 3,
  MOHAR_RELEASE = 4,        /* loan closed: lender control ends for good */
  MOHAR_CLEAR_TAMPER = 5,
  MOHAR_LIMP = 6,           /* value = time from which speed is capped */
  MOHAR_ROTATE_KEY = 7,     /* value = key slot; only the offline root key may do this */
  MOHAR_PROTECT = 9,        /* value = no limits of any kind before this time; 0 = end the protection. Guardian only */
  MOHAR_NO_CHARGE = 10,     /* value = time from which charging is refused. It never stops a ride: the gentlest limit there is */
  MOHAR_UPDATE = 8          /* value = firmware version, extra 32 bytes = first half of its SHA-512; root key only */
};

enum {
  MOHAR_OK = 0,
  MOHAR_ERR_FORMAT = 1,
  MOHAR_ERR_SEAL = 2,
  MOHAR_ERR_PACK = 3,
  MOHAR_ERR_EXPIRED = 4,
  MOHAR_ERR_REPLAY = 5,
  MOHAR_ERR_ROLE = 6,
  MOHAR_ERR_NOTICE = 7,     /* pause asks for less than 48 h notice */
  MOHAR_ERR_STALE = 8,      /* pause was sealed before the latest payment */
  MOHAR_ERR_VALUE = 9,
  MOHAR_ERR_RELEASED = 10,
  MOHAR_ERR_CODE = 11,
  MOHAR_ERR_KEYPAD = 12,
  MOHAR_ERR_EMERGENCY = 13,
  MOHAR_ERR_ROLLBACK = 14,  /* firmware not newer than the one running */
  MOHAR_ERR_IMAGE = 15,     /* image does not match its sealed hash */
  MOHAR_ERR_TRIAL = 16,     /* new firmware never reported healthy */
  MOHAR_ERR_PAID = 17,      /* the limit would start inside time the user has paid for */
  MOHAR_ERR_COSIGN = 18,    /* the guardian's signature is missing or wrong */
  MOHAR_ERR_PROTECTED = 19, /* the guardian protects this user for now */
  MOHAR_ERR_NEVER = 20,     /* a machine that may never be stopped */
  MOHAR_ERR_ONLY_SLOWER = 21 /* a machine that may be slowed, never stopped */
};

enum { /* event kinds in the pack's own log */
  MOHAR_EV_TOKEN = 1, MOHAR_EV_CODE = 2, MOHAR_EV_EMERGENCY = 3,
  MOHAR_EV_POWER_OFF = 4, MOHAR_EV_POWER_ON = 5, MOHAR_EV_TAMPER = 6,
  MOHAR_EV_LIMP_ON = 7, MOHAR_EV_LIMP_OFF = 8,
  MOHAR_EV_UPDATE = 9,      /* detail: 1 image checked, 2 started, 3 confirmed, 4 undone */
  MOHAR_EV_HOT = 10, MOHAR_EV_COOL = 11,
  MOHAR_EV_CHARGE_OFF = 12, MOHAR_EV_CHARGE_ON = 13 /* charging refused because rent is unpaid, and allowed again */
};

enum { MOHAR_FW_IDLE = 0, MOHAR_FW_LOADING = 1, MOHAR_FW_READY = 2, MOHAR_FW_TRIAL = 3 };

typedef struct { uint32_t at; uint8_t kind, detail, result, pad; } mohar_event;

typedef struct {
  uint8_t id[MOHAR_ID_SIZE];
  uint8_t keys[MOHAR_ROLES][32];
  uint8_t secret[32];              /* per pack: backup codes and the log chain */
  uint8_t device_key[64];          /* made on the pack, never leaves it; signs the log head */
  uint8_t log_head[32];
  uint32_t log_seq;                /* events so far; event n sits in events[(n - 1) % MOHAR_EVENTS] */
  mohar_event events[MOHAR_EVENTS];
  uint32_t counter[MOHAR_ROLES];   /* one per role, so tokens in flight do not cancel each other */
  uint32_t code_index;
  uint32_t clock;                  /* latest time seen; time never runs backwards */
  uint32_t grace;                  /* unpaid time before the milder limit starts by itself, never under 48 h */
  uint32_t credit_until;
  uint32_t credit_sealed;          /* when the latest accepted payment was sealed */
  uint32_t pause_at;               /* 0 = none */
  uint32_t limp_at;                /* 0 = none */
  uint32_t charge_at;              /* 0 = none */
  uint32_t pause_notice, limp_notice, charge_notice; /* seconds of notice still to be lived through, counted by the machine, not by a clock it was told */
  uint32_t protected_until;        /* 0 = not protected, UINT32_MAX = for good */
  uint32_t tampered_at;            /* 0 = no alarm */
  uint32_t emergency_until;
  uint32_t emergency_next;
  uint32_t keypad_locked_until;
  uint32_t stopped_at;
  uint32_t last_tick;
  /* firmware update */
  crypto_sha512_ctx fw_sha;
  uint8_t fw_hash[32];
  uint32_t fw_version, fw_previous, fw_next, fw_trial_until;
  /* use and heat, for the battery passport */
  uint32_t health_at, rise_at, cool_since;
  uint32_t hot_at;                 /* 0 = no heat alarm */
  int32_t temp, rise_from, rise_before, temp_max; /* 0.1 C; lowest in this minute and in the one before */
  uint32_t warm_seconds;           /* time spent above 45 C */
  uint32_t used_mah, used_mas;     /* charge delivered over the pack's life */
  uint32_t rated_mah, heat_alarms, tampers;
  uint8_t bad_codes, released, on, limited, moving, in_use, parked, fw_state, charge_ok, no_charge, kind, undeclared;
  mohar_profile profile;           /* the rules this machine lives by, set once at first start */
} mohar_pack;

void mohar_init(mohar_pack *p, const uint8_t id[MOHAR_ID_SIZE],
                const uint8_t keys[MOHAR_ROLES * 32], const uint8_t secret[32],
                const uint8_t device_seed[32], uint32_t now, uint32_t credit_until, uint32_t grace, uint8_t kind);
/* Declares a machine type of the maker's own. Call it once, straight after mohar_init with MOHAR_CUSTOM and before anything else.
 * There is no command for this, so no key can change the rules later. A profile below the floor is not used:
 * the machine is then treated as one that may never be stopped. Returns the fault. */
int mohar_declare(mohar_pack *p, const mohar_profile *m);
/* 32 bytes that stand for the profile. They are part of the signed status and passport. */
void mohar_profile_hash(const mohar_profile *m, uint8_t hash[32]);
int mohar_receive(mohar_pack *p, const uint8_t *token, uint32_t size, uint32_t now);
int mohar_code(mohar_pack *p, uint32_t code, uint32_t now);
int mohar_emergency(mohar_pack *p, uint32_t now);
void mohar_tamper(mohar_pack *p, uint32_t now);
/* activity: speed in 0.1 km/h, or water flow. current in mA. in_use: the key is on, or a watering turn is running.
 * sensors_ok = 0 counts as working. Returns 0 = off, 1 = on, 2 = on with the milder limit (speed cap, less load). */
int mohar_tick(mohar_pack *p, int32_t activity, int32_t current_ma, int in_use, int sensors_ok, uint32_t now);
/* Which MOHAR_WAIT_ reason keeps a planned limit from starting right now. */
int mohar_waits(const mohar_pack *p);
/* Firmware update. The sealed offer says which image; the bytes may come from anyone.
 * Host: feed the image, call mohar_update_end, wait for mohar_update_due, swap, call mohar_update_started,
 * and call mohar_update_healthy once the new firmware works. If it does not, mohar_tick undoes the swap:
 * fw_version drops back and the host must start the old image again. */
int mohar_update_data(mohar_pack *p, const uint8_t *bytes, uint32_t size);
int mohar_update_end(mohar_pack *p, uint32_t now);
int mohar_update_due(const mohar_pack *p); /* checked image, vehicle parked */
int mohar_update_started(mohar_pack *p, uint32_t now);
int mohar_update_healthy(mohar_pack *p, uint32_t now);
/* temperature in 0.1 C, discharge current in mA (negative = charging). Returns 1 if charging is allowed.
 * Heat never cuts a ride here: it raises an alarm and refuses charging. The cell protection circuit stays in charge. */
int mohar_health(mohar_pack *p, int32_t temp_dc, int32_t current_ma, int sensor_ok, uint32_t now);
/* When power will be cut if nothing changes. 0 = never. */
uint32_t mohar_stop_at(const mohar_pack *p);
/* When the milder limit starts if nothing changes. 0 = never. */
uint32_t mohar_limp_at(const mohar_pack *p);
uint32_t mohar_short_code(const uint8_t secret[32], const uint8_t id[MOHAR_ID_SIZE], uint32_t index);
/* Signs "MHRLOG", id, event count, time and log head with the pack's own key. The cloud cannot forge this. */
#define MOHAR_REPORT_SIZE (6 + MOHAR_ID_SIZE + 4 + 4 + 32)
void mohar_attest(const mohar_pack *p, uint8_t report[MOHAR_REPORT_SIZE], uint8_t signature[64]);
/* Battery passport, signed by the pack: "MHRPAS", id, then eleven little-endian u32: time, firmware, rated mAh,
 * mAh delivered, highest temperature (0.1 C), seconds above 45 C, heat alarms, removal alarms, released, log length, kind;
 * then the hash of its safety profile. */
#define MOHAR_PASSPORT_SIZE (6 + MOHAR_ID_SIZE + 44 + 32)
void mohar_passport(const mohar_pack *p, uint8_t report[MOHAR_PASSPORT_SIZE], uint8_t signature[64]);
/* Proves this is the genuine pack: signs "MHRWHO", id and the asker's fresh random number. A copied label cannot. */
void mohar_prove(const mohar_pack *p, const uint8_t nonce[32], uint8_t signature[64]);
/* The machine's own account of where it stands, for the guardian: "MHRSTA", id, then ten little-endian u32: time, paid until,
 * planned stop, planned cap, protected until, released, limited, kind, log length, on; then the hash of its safety profile.
 * The lender cannot forge it. */
#define MOHAR_STATUS_SIZE (6 + MOHAR_ID_SIZE + 40 + 32)
void mohar_status(const mohar_pack *p, uint8_t report[MOHAR_STATUS_SIZE], uint8_t signature[64]);
#endif

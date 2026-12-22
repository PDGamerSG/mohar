/* Mohar battery agent.
 *
 * Portable C99, no allocation, no I/O. The same source runs in three places:
 * compiled to WebAssembly for the simulated fleet, compiled for ESP32, and
 * compiled natively for the tests. The host calls:
 *   mohar_receive()  for every sealed token, whoever delivered it
 *   mohar_code()     for every 9-digit code typed on a keypad
 *   mohar_tick()     for every sensor reading; the only place power is ever cut
 */
#ifndef MOHAR_AGENT_H
#define MOHAR_AGENT_H
#include <stdint.h>

#define MOHAR_ID_SIZE 16
#define MOHAR_BODY_SIZE 40
#define MOHAR_TOKEN_SIZE 104 /* body + 64-byte Ed25519 signature */
#define MOHAR_KEY_TOKEN_SIZE 136 /* body + new 32-byte public key + signature */

#define MOHAR_DAY 86400u
#define MOHAR_PARK_SECONDS 120u         /* parked this long before power may be cut */
#define MOHAR_NOTICE (2u * MOHAR_DAY)   /* shortest notice the pack accepts before any stop */
#define MOHAR_MAX_CREDIT (31u * MOHAR_DAY)
#define MOHAR_TAMPER_GRACE 1800u        /* a false alarm must not strand anyone at once */
#define MOHAR_EMERGENCY (4u * 3600u)
#define MOHAR_EMERGENCY_EVERY (30u * MOHAR_DAY)
#define MOHAR_TICK_GAP 10u              /* longer silence than this means "motion unknown" */
#define MOHAR_CODE_WINDOW 5u
#define MOHAR_MAX_BAD_CODES 5u
#define MOHAR_LOCKOUT 3600u
#define MOHAR_EVENTS 32u                /* events kept on the pack until the host collects them */
#define MOHAR_MOVING_DKMH 5             /* 0.5 km/h */
#define MOHAR_MOVING_MA 3000            /* discharge current that means the motor is pulling */

/* The role is the key slot. A payments key cannot pause, whatever the token says. */
enum { MOHAR_PAYMENTS = 0, MOHAR_LENDER = 1, MOHAR_SERVICE = 2, MOHAR_ROOT = 3, MOHAR_ROLES = 4 };

enum {
  MOHAR_ADD_CREDIT = 1,     /* value = seconds */
  MOHAR_SCHEDULE_PAUSE = 2, /* value = time of the pause */
  MOHAR_CANCEL_PAUSE = 3,
  MOHAR_RELEASE = 4,        /* loan closed: lender control ends for good */
  MOHAR_CLEAR_TAMPER = 5,
  MOHAR_LIMP = 6,           /* value = time from which speed is capped */
  MOHAR_ROTATE_KEY = 7      /* value = key slot; only the offline root key may do this */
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
  MOHAR_ERR_EMERGENCY = 13
};

enum { /* event kinds in the pack's own log */
  MOHAR_EV_TOKEN = 1, MOHAR_EV_CODE = 2, MOHAR_EV_EMERGENCY = 3,
  MOHAR_EV_POWER_OFF = 4, MOHAR_EV_POWER_ON = 5, MOHAR_EV_TAMPER = 6,
  MOHAR_EV_LIMP_ON = 7, MOHAR_EV_LIMP_OFF = 8
};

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
  uint32_t grace;                  /* unpaid time before the pack stops by itself, never under 48 h */
  uint32_t credit_until;
  uint32_t credit_sealed;          /* when the latest accepted payment was sealed */
  uint32_t pause_at;               /* 0 = none */
  uint32_t limp_at;                /* 0 = none */
  uint32_t tampered_at;            /* 0 = no alarm */
  uint32_t emergency_until;
  uint32_t emergency_next;
  uint32_t keypad_locked_until;
  uint32_t stopped_at;
  uint32_t last_tick;
  uint8_t bad_codes, released, on, limited, moving;
} mohar_pack;

void mohar_init(mohar_pack *p, const uint8_t id[MOHAR_ID_SIZE],
                const uint8_t keys[MOHAR_ROLES * 32], const uint8_t secret[32],
                const uint8_t device_seed[32], uint32_t now, uint32_t credit_until, uint32_t grace);
int mohar_receive(mohar_pack *p, const uint8_t *token, uint32_t size, uint32_t now);
int mohar_code(mohar_pack *p, uint32_t code, uint32_t now);
int mohar_emergency(mohar_pack *p, uint32_t now);
void mohar_tamper(mohar_pack *p, uint32_t now);
/* speed in 0.1 km/h, discharge current in mA. sensors_ok = 0 counts as moving.
 * Returns 0 = off, 1 = on, 2 = on with the speed cap. */
int mohar_tick(mohar_pack *p, int32_t speed_dkmh, int32_t current_ma, int sensors_ok, uint32_t now);
/* When power will be cut if nothing changes. 0 = never. */
uint32_t mohar_stop_at(const mohar_pack *p);
uint32_t mohar_short_code(const uint8_t secret[32], const uint8_t id[MOHAR_ID_SIZE], uint32_t index);
/* Signs "MHRLOG", id, event count, time and log head with the pack's own key. The cloud cannot forge this. */
#define MOHAR_REPORT_SIZE (6 + MOHAR_ID_SIZE + 4 + 4 + 32)
void mohar_attest(const mohar_pack *p, uint8_t report[MOHAR_REPORT_SIZE], uint8_t signature[64]);
#endif

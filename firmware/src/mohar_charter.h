/* The charter: what a machine may be told to do, by whom, and when.
 *
 * The agent in mohar_agent.c answers one question for one case: may this machine be switched off for unpaid rent?
 * The charter answers it for any machine and any order. The maker lists the orders once, when the machine is built.
 * Each order has a kind, and the kind decides what the machine wants to see before it obeys:
 *
 *   SAFE    makes things safer or gives something back. The user may always do it, at once.
 *   PLAIN   one signature from somebody on the list, inside the limits.
 *   RISKY   could hurt somebody now. A person who is there confirms it with their own key, within two minutes.
 *   TAKES   takes the machine away from its user. The owner and the guardian sign, two days ahead, never while it is in use.
 *   NEVER   nobody, with any signature.
 *
 * Software that acts for somebody, for example an AI assistant, has a key of its own. It can ask. It can never confirm,
 * and it can never take a machine away.
 *
 * This is for orders that come from far away. A stop button on the machine itself must work without asking anybody. Portable C99, no allocation, no I/O, like the agent.
 */
#ifndef MOHAR_CHARTER_H
#define MOHAR_CHARTER_H
#include "mohar_agent.h"

enum { MOHAR_USER = 0, MOHAR_OWNER = 1, MOHAR_HELPER = 2, MOHAR_JUDGE = 3 /* the guardian */, MOHAR_PEOPLE = 4 };
enum { MOHAR_SAFE = 0, MOHAR_PLAIN = 1, MOHAR_RISKY = 2, MOHAR_TAKES = 3, MOHAR_NEVER = 4 };
#define MOHAR_BIT(who) (1u << (who))
#define MOHAR_RULES 16
#define MOHAR_LIFT 255u              /* always there: the owner or the guardian takes back everything that is planned */
/* Why, as one signed number. Whoever takes a machine away has to say it, and it goes into the log with the answer. */
enum { MOHAR_WHY_NONE = 0, MOHAR_WHY_UNPAID = 1, MOHAR_WHY_SAFETY = 2, MOHAR_WHY_REPAIR = 3, MOHAR_WHY_ENERGY = 4, MOHAR_WHY_CONTRACT = 5 /* it has ended */, MOHAR_WHY_ASKED = 6 /* by its user */, MOHAR_WHYS = 7 };
#define MOHAR_CONFIRM_SECONDS 120u   /* a confirmation is for now, not for later */
#define MOHAR_ORDER_SIZE 104         /* body + one signature */
#define MOHAR_ORDER_TWO 168          /* body + the asker's signature + the second person's, over the same body */

typedef struct {
  uint8_t number;       /* 1 to 254, unique in this charter */
  uint8_t kind;
  uint8_t who;          /* bits: who may ask */
  uint8_t idle;         /* 1 = refused while somebody is using the machine */
  int32_t low, high;    /* the value has to lie between them. For TAKES the value is the time it starts */
  uint32_t gap;         /* least seconds between two of these orders */
  uint32_t notice;      /* TAKES only: shortest notice */
} mohar_rule;

enum { MOHAR_CHARTER_OK = 0, MOHAR_CHARTER_COUNT = 1, MOHAR_CHARTER_NUMBER = 2, MOHAR_CHARTER_KIND = 3, MOHAR_CHARTER_RANGE = 4,
       MOHAR_CHARTER_WHO = 5, MOHAR_CHARTER_SAFE = 6, MOHAR_CHARTER_TAKES = 7, MOHAR_CHARTER_NO_WAY_OUT = 8 };

/* Answers beyond the agent's own (see mohar_agent.h). */
enum { MOHAR_ERR_CONFIRM = 23, MOHAR_ERR_BUSY = 24, MOHAR_ERR_RANGE = 25, MOHAR_ERR_UNKNOWN = 26, MOHAR_ERR_SOON = 27, MOHAR_ERR_HELPER = 28, MOHAR_ERR_WHY = 29 };

typedef struct {
  uint8_t id[MOHAR_ID_SIZE], keys[MOHAR_PEOPLE][32], device_key[64], log_head[32];
  mohar_rule rules[MOHAR_RULES];
  uint32_t last[MOHAR_RULES], planned[MOHAR_RULES]; /* 0 = never, none */
  uint32_t counter[MOHAR_PEOPLE], clock, seen, rest_from, log_seq;
  uint8_t count, busy;
} mohar_charter;

/* Which part of a charter is below the floor. 0 = none. */
int mohar_charter_fault(const mohar_rule *rules, uint32_t count);
/* keys: user, owner, helper, guardian. Returns a fault, and then the machine obeys nothing. */
int mohar_charter_init(mohar_charter *c, const uint8_t id[16], const uint8_t *keys, const uint8_t device_seed[32], const mohar_rule *rules, uint32_t count, uint32_t now);
/* 0 = do it now, or, for TAKES, it is planned. Anything else = do nothing. */
int mohar_order(mohar_charter *c, const uint8_t *token, uint32_t size, uint32_t now);
/* Call at least every ten seconds. busy: somebody is using it. ok = 0: the sensors failed, which counts as in use.
 * Returns the number of a planned order that starts at this moment, or 0. */
uint32_t mohar_charter_tick(mohar_charter *c, int busy, int ok, uint32_t now);
/* First 32 bytes of the SHA-512 of the rules, so anybody can check which charter a machine lives by. */
void mohar_charter_hash(const mohar_rule *rules, uint32_t count, uint8_t hash[32]);
/* "MHRCHR" id clock log_seq log_head charter_hash, signed by the machine's own key. */
#define MOHAR_CHARTER_REPORT 94
void mohar_charter_report(const mohar_charter *c, uint8_t report[MOHAR_CHARTER_REPORT], uint8_t signature[64]);
#endif

/* The smallest program around the agent: a cold store that is sold on credit. Replace the five functions marked HARDWARE.
 * firmware/test/run.sh compiles and runs this file, so it stays correct. */
#include <stdio.h>
#include <string.h>
#include "mohar_agent.h"

/* HARDWARE: a clock that survives a power cut, sensors, one relay, storage, and any radio you like. */
static uint32_t fake_time = 1800007200u, goods = 0;
static uint32_t clock_now(void) { return fake_time += 5; }
static int32_t shelf_sensor(int *ok) { *ok = 1; return (int32_t)goods * 10; } /* tenths of a crate */
static void relay(int power) { (void)power; }            /* 0 off, 1 on, 2 on at reduced power */
static void save(const mohar_pack *p) { (void)p; }       /* write to flash. Lose this and the machine forgets that it was paid */
static uint32_t radio_read(uint8_t *buf, uint32_t max) { (void)buf; (void)max; return 0; }

int main(void) {
  static mohar_pack machine;
  static const mohar_profile rules = {
    10, MOHAR_BLIND,            /* in use from 1.0 crate on the shelf sensor; current is not measured */
    900, 0,                     /* rest 15 minutes; never while a booking still runs */
    11 * 3600, 16 * 3600,       /* only between 11:00 and 16:00, Indian time */
    3 * MOHAR_DAY, 1, 1, 0 };   /* three days' notice, no Sundays, may be stopped */
  uint8_t id[16] = "COLD-0001", keys[MOHAR_ROLES * 32] = {0}, secret[32] = {1}, seed[32] = {2}, msg[MOHAR_KEY_TOKEN_SIZE];
  uint32_t i, seen, size;
  int ok, power, fault;

  /* Once, in the factory. The seed comes from the chip's random generator, and the machine keeps the key it makes from it. */
  mohar_init(&machine, id, keys, secret, seed, clock_now(), fake_time + MOHAR_DAY, 0, MOHAR_CUSTOM);
  fault = mohar_declare(&machine, &rules);
  if (fault) { printf("profile breaks floor rule %d\n", fault); return 1; }
  save(&machine);

  /* For ever: read the sensors at least every ten seconds, obey the answer, and hand every message to the agent unread. */
  for (i = 0; i < 1000; i++) {
    int32_t crates = shelf_sensor(&ok);
    seen = machine.log_seq;
    power = mohar_tick(&machine, crates, 0, crates > 0, ok, clock_now());
    relay(power);
    size = radio_read(msg, sizeof msg);
    if (size) mohar_receive(&machine, msg, size, fake_time);
    if (machine.log_seq != seen) save(&machine);
  }
  printf("minimal host: power %d after %u readings\n", power, (unsigned)i);
  return power == 1 ? 0 : 1;
}

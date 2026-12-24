// The Mohar battery agent on an ESP32, joined to the cloud over MQTT. Runs in Wokwi or on a real board.
// No battery is attached: a button stands in for the motor, a lamp behind a relay for the discharge path, LEDs for the
// speed cap and the charge switch. A 10k NTC on GPIO34 reads the temperature. A keypad takes the nine-digit code when
// there is no network, and a contact notices when the battery leaves its vehicle.
// Not wired up yet: firmware updates, and the driver's phone over Bluetooth.
//
// The relay's closed contact carries the load, and the coil is powered only to cut it. So a dead chip, a restart or a
// loose wire leaves the vehicle running. A relay is for a demo at low voltage; a real pack needs a rated contactor.
//
// The broker is public and not trusted, and the link is not encrypted, on purpose. Commands are sealed for
// this battery, and time messages and reports carry a MAC. An eavesdropper sees traffic but cannot command.
#include <WiFi.h>
#include <PubSubClient.h>
#include <Preferences.h>
#include <mbedtls/base64.h>
extern "C" {
#include "src/mohar_agent.h"
#include "src/monocypher-ed25519.h"
}
#include "provision.h"  // made by firmware/esp32/provision.mjs from the console's device file

static const int PIN_RELAY = 32, PIN_SEAT = 33, PIN_LIMP = 27, PIN_CHARGE = 25, PIN_RIDE = 14, PIN_EMERGENCY = 13, PIN_NTC = 34;
static const int PIN_ROWS[4] = {23, 22, 21, 19}, PIN_COLS[3] = {18, 17, 16};
static const int RELAY_CUTS = HIGH;  // LOW for a relay board that switches on a low input
static mohar_pack pack;
static uint32_t now_s, sent_seq, last_report, last_tick_ms, base_ms;
static bool riding = true;
static WiFiClient wifi;
static PubSubClient mqtt(wifi);
static Preferences flash;
static char t_cmd[80], t_time[80], t_up[80], out[3600];

static void mac_hex(char hex[33], const char *purpose, const uint8_t *text, size_t n) {
  uint8_t m[64];
  crypto_sha512_hmac_ctx c;
  crypto_sha512_hmac_init(&c, PACK_SECRET, 32);
  crypto_sha512_hmac_update(&c, (const uint8_t *)purpose, strlen(purpose));
  crypto_sha512_hmac_update(&c, text, n);
  crypto_sha512_hmac_final(&c, m);
  for (int i = 0; i < 16; i++) snprintf(hex + 2 * i, 3, "%02x", m[i]);
}

static int hex_out(int n, const uint8_t *b, size_t size) {
  for (size_t i = 0; i < size; i++) n += snprintf(out + n, sizeof out - n, "%02x", b[i]);
  return n;
}

static void report() {
  const mohar_pack *p = &pack;
  int n = snprintf(out, sizeof out, "{\"v\":[%d,%d,%d,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%d,%u,%d,%u,%u,%u,%u,%d,%u,%u,%u,%u,%u,%u,%u,%d,%d,%d,%u,%d],\"h\":\"", p->on, p->moving, p->released,
                   (unsigned)p->tampered_at, (unsigned)p->credit_until, (unsigned)p->pause_at, (unsigned)mohar_stop_at(p), (unsigned)p->emergency_until,
                   (unsigned)p->emergency_next, (unsigned)p->keypad_locked_until, (unsigned)p->stopped_at, (unsigned)p->code_index, (unsigned)p->log_seq,
                   (unsigned)p->clock, (unsigned)p->limp_at, p->limited, (unsigned)p->fw_version, p->fw_state, (unsigned)p->fw_next, (unsigned)p->fw_trial_until,
                   (unsigned)(uint32_t)p->temp, (unsigned)p->hot_at, p->charge_ok, (unsigned)p->used_mah, (unsigned)p->rated_mah,
                   (unsigned)p->warm_seconds, (unsigned)p->heat_alarms, (unsigned)p->tampers,
                   (unsigned)mohar_limp_at(p), (unsigned)p->protected_until, p->kind, mohar_waits(p), p->in_use, (unsigned)p->charge_at, p->no_charge);
  for (int i = 0; i < 32; i++) n += snprintf(out + n, sizeof out - n, "%02x", p->log_head[i]);
  n += snprintf(out + n, sizeof out - n, "\",\"e\":[");
  // Resend a few older events in case the last report was lost. The cloud skips the ones it has.
  uint32_t from = sent_seq > 8 ? sent_seq - 7 : 1;
  if (p->log_seq >= MOHAR_EVENTS && from < p->log_seq - MOHAR_EVENTS + 1) from = p->log_seq - MOHAR_EVENTS + 1;
  for (uint32_t s = from; s <= p->log_seq; s++) {
    const mohar_event *e = &p->events[(s - 1) % MOHAR_EVENTS];
    n += snprintf(out + n, sizeof out - n, "%s[%u,%u,%u,%u,%u]", s == from ? "" : ",", (unsigned)s, (unsigned)e->at, e->kind, e->detail, e->result);
  }
  n += snprintf(out + n, sizeof out - n, "],\"s\":%d,\"k\":\"", riding ? 18 : 0);
  // The battery's own public key, then its signed status and log position. The guardian believes these, not the lender.
  uint8_t rep[MOHAR_STATUS_SIZE], sig[64];
  n = hex_out(n, p->device_key + 32, 32);
  mohar_status(p, rep, sig);
  n += snprintf(out + n, sizeof out - n, "\",\"st\":[\""); n = hex_out(n, rep, sizeof rep);
  n += snprintf(out + n, sizeof out - n, "\",\""); n = hex_out(n, sig, 64);
  mohar_attest(p, rep, sig);
  n += snprintf(out + n, sizeof out - n, "\"],\"at\":[\""); n = hex_out(n, rep, MOHAR_REPORT_SIZE);
  n += snprintf(out + n, sizeof out - n, "\",\""); n = hex_out(n, sig, 64);
  n += snprintf(out + n, sizeof out - n, "\"]}");
  out[n] = '|';
  mac_hex(out + n + 1, "UP", (const uint8_t *)out, n);
  if (mqtt.publish(t_up, (const uint8_t *)out, n + 33)) sent_seq = p->log_seq;
  last_report = millis();
}

// 10k NTC to ground with a 10k resistor to 3.3 V, beta 3950. An open or shorted sensor reads as a fault, not as a temperature.
static bool read_temp(int32_t *dc) {
  int raw = analogRead(PIN_NTC);
  if (raw < 60 || raw > 4035) return false;
  *dc = lround((1.0 / (log((double)raw / (4095 - raw)) / 3950.0 + 1.0 / 298.15) - 273.15) * 10);
  return true;
}

static void save() { flash.putBytes("pack", &pack, sizeof pack); }

static void on_message(char *topic, uint8_t *msg, unsigned int len) {
  if (!strcmp(topic, t_time)) {
    char hex[33];
    if (len < 35 || msg[len - 33] != '|') return;
    mac_hex(hex, "TIME", msg, len - 33);
    if (crypto_verify16((const uint8_t *)hex, msg + len - 32) || crypto_verify16((const uint8_t *)hex + 16, msg + len - 16)) return;
    uint32_t t = strtoul((const char *)msg, nullptr, 10);
    if (t > now_s) { now_s = t; base_ms = millis(); }
  } else if (!strcmp(topic, t_cmd)) {
    uint8_t token[MOHAR_KEY_TOKEN_SIZE + 8];
    size_t n = 0;
    if (mbedtls_base64_decode(token, sizeof token, &n, msg, len)) n = 0;
    uint32_t t0 = micros();
    int r = mohar_receive(&pack, token, n, now_s);
    Serial.printf("command: %s (code %d, checked in %u us)\n", r ? "REFUSED" : "accepted", r, (unsigned)(micros() - t0));
    save();
    report();
  }
}

static void drive_relay(bool power) { digitalWrite(PIN_RELAY, power ? !RELAY_CUTS : RELAY_CUTS); }

// ---- the nine-digit code: keypad or serial line, no network needed ----
static void typed(char c) {
  static char digits[10];
  static uint8_t n;
  static uint32_t last;
  if (millis() - last > 30000) n = 0;  // half a code from the last person is not yours
  last = millis();
  if (c >= '0' && c <= '9') { if (n < 9) digits[n] = c; if (n < 10) n++; return; }
  if (c == '#' && n != 9) Serial.println("a code has 9 digits");  // a slip of the finger does not count as a wrong code
  if (c == '#' && n == 9) {
    digits[9] = 0;
    int r = mohar_code(&pack, strtoul(digits, nullptr, 10), now_s);
    Serial.printf("code: %s (code %d)\n", r ? "REFUSED" : "accepted", r);
    save();
    report();
  }
  if (c == '#' || c == '*') n = 0;
}

static char keypad() {
  char found = 0;
  for (int r = 0; r < 4; r++) {
    // Only the row that is asked drives its wire. Two pressed keys can then never join a high and a low output.
    digitalWrite(PIN_ROWS[r], LOW); pinMode(PIN_ROWS[r], OUTPUT);
    delayMicroseconds(5);
    for (int c = 0; c < 3; c++) if (digitalRead(PIN_COLS[c]) == LOW) found = found ? '?' : "123456789*0#"[3 * r + c];
    pinMode(PIN_ROWS[r], INPUT);
  }
  return found == '?' ? 0 : found;
}

static void read_code() {
  static char before, down;
  char k = keypad();
  if (k == before && k != down) { down = k; if (k) typed(k); }  // the same key twice in a row, so a bouncing contact counts once
  before = k;
  while (Serial.available()) { char c = (char)Serial.read(); typed(c == '\n' ? '#' : c); }
}

// ---- removal: the contact is closed while the battery sits in its vehicle. A cut wire counts as removed ----
static void watch_seat() {
  static uint32_t since;
  static bool open;
  if (digitalRead(PIN_SEAT) == LOW) { open = false; return; }
  if (!open) { open = true; since = millis(); }
  if (pack.tampered_at || millis() - since < 1000) return;  // a bump in the road is shorter than a second
  mohar_tamper(&pack, now_s);
  Serial.println("removed from the vehicle: alarm");
  save();
  report();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_RIDE, INPUT_PULLUP); pinMode(PIN_EMERGENCY, INPUT_PULLUP); pinMode(PIN_SEAT, INPUT_PULLUP);
  for (int pin : PIN_COLS) pinMode(pin, INPUT_PULLUP);
  uint8_t seed[32], id[16] = {0};
  strncpy((char *)id, PACK_ID, 16);
  flash.begin("mohar");
  size_t kept = flash.getBytesLength("pack");
  bool ours = kept == sizeof pack && flash.getBytes("pack", &pack, sizeof pack) == sizeof pack && !memcmp(pack.id, id, 16);
  if (kept && !ours && flash.getUInt("made", 0) != PROVISIONED_AT) flash.remove("pack"), kept = 0;  // a new device file: start over
  if (kept && !ours) {
    // State written by firmware with another layout. Wiping it could take away a paid-off battery, so keep the power on and ask for service.
    drive_relay(true); pinMode(PIN_RELAY, OUTPUT);
    for (;;) { Serial.println("saved state cannot be read: power stays on, visit a service desk"); delay(10000); }
  }
  if (!kept) {
    esp_fill_random(seed, sizeof seed);  // the battery makes its own signing key
    mohar_init(&pack, id, ISSUER_KEYS, PACK_SECRET, seed, PROVISIONED_AT, CREDIT_UNTIL, GRACE_SECONDS, MOHAR_BATTERY);
    pack.rated_mah = 100000;
    flash.putUInt("made", PROVISIONED_AT);
    save();
  }
  // The output takes its saved value before it becomes an output, so a restart never blinks the power off mid-ride.
  drive_relay(pack.on); digitalWrite(PIN_LIMP, pack.limited); digitalWrite(PIN_CHARGE, LOW);
  pinMode(PIN_RELAY, OUTPUT); pinMode(PIN_LIMP, OUTPUT); pinMode(PIN_CHARGE, OUTPUT);
  now_s = pack.clock;
  snprintf(t_cmd, sizeof t_cmd, "mohar-v1/%s/%s/cmd", ROOM_ID, PACK_ID);
  snprintf(t_time, sizeof t_time, "mohar-v1/%s/%s/time", ROOM_ID, PACK_ID);
  snprintf(t_up, sizeof t_up, "mohar-v1/%s/%s/up", ROOM_ID, PACK_ID);
  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
  mqtt.setServer(MQTT_HOST, 1883);
  mqtt.setBufferSize(4000);
  mqtt.setCallback(on_message);
}

static void link_up() {
  static uint32_t tried;
  if (WiFi.status() != WL_CONNECTED || mqtt.connected() || (tried && millis() - tried < 3000)) return;
  tried = millis();
  if (!mqtt.connect((String("mohar-") + PACK_ID).c_str())) return;
  mqtt.subscribe(t_cmd, 1); mqtt.subscribe(t_time, 1);
  Serial.println(PACK_ID " online");
  report();
}

static bool pressed(int pin, bool &was) {
  bool down = digitalRead(pin) == LOW, edge = down && !was;
  was = down;
  return edge;
}

void loop() {
  static bool w1, w2;
  link_up();
  mqtt.loop();
  if (millis() - base_ms >= 1000) { now_s += (millis() - base_ms) / 1000; base_ms += (millis() - base_ms) / 1000 * 1000; }
  if (pressed(PIN_RIDE, w1)) { riding = !riding; Serial.println(riding ? "riding" : "parked"); report(); }
  if (pressed(PIN_EMERGENCY, w2)) { Serial.println(mohar_emergency(&pack, now_s) ? "emergency unlock already used" : "emergency unlock"); save(); report(); }
  read_code();
  watch_seat();
  if (millis() - last_tick_ms >= 1000) {
    last_tick_ms = millis();
    uint32_t seq = pack.log_seq;
    int state = mohar_tick(&pack, riding ? 180 : 0, riding ? 9000 : 200, riding, 1, now_s);
    int32_t dc = 0;
    bool ok = read_temp(&dc);
    digitalWrite(PIN_CHARGE, mohar_health(&pack, dc, riding ? 9000 : 200, ok, now_s));
    drive_relay(state > 0); digitalWrite(PIN_LIMP, state == 2);
    if (pack.log_seq != seq) { save(); report(); }
  }
  if (mqtt.connected() && millis() - last_report > 5000) report();
  delay(20);
}

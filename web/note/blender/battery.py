from kit import *
def battery(cx, cz, L, W=1.0, H=.3, cables=True):
    """The sealed battery pack: powder-coated case, black end caps, bolts, a status light and the seal of Mohar."""
    box((L, W, H), (cx, 0, cz), "marigold", .03, seg=5); box((L + .03, W - .1, .045), (cx, 0, cz + H * .55), "dark", .014); box((L + .03, W - .06, .04), (cx, 0, cz - H * .5), "dark", .012)
    for s in (-1, 1):
        for q in (.34, .4, .46): box((.012, W + .014, H * .64), (cx + s * L * q * .86, 0, cz), "marigold", .005)
        box((.05, .014, .1), (cx + s * (L / 2 + .016), 0, cz), "dark", .006); box((.02, W * .3, .03), (cx + s * (L / 2 + .02), 0, cz + .04), "dark", .008)
    for y in (-1, 1):
        for x in (-1, 1): box((.055, .05, H + .02), (cx + x * (L / 2 - .015), .485 * y * W, cz), "dark", .016); [ball(.0095, (cx + x * (L / 2 - .015), .512 * y * W, cz + q * H), "chrome", (1, .5, 1), 10) for q in (-.4, .4)]
        lathe([(0, .012), (.098, .012), (.108, .006), (.11, 0)], "ivory", (cx, .498 * y * W, cz), (-PI / 2 * y, 0, 0), 64); lathe([(.088, .013), (.093, .017), (.098, .013)], "violet", (cx, .498 * y * W, cz), (-PI / 2 * y, 0, 0), 64); words("मोहर", .085, "violet", (cx, (.5 * W + .0125) * y, cz), (PI / 2, 0, PI if y > 0 else 0), .005)
        box((.04, .012, .02), (cx + L * .33, (.5 * W + .006) * y, cz + H * .33), "dark", .004); ball(.007, (cx + L * .33, (.5 * W + .013) * y, cz + H * .33), "led", seg=10)
    if cables:
        for y, m in ((.12, "copper"), (.2, "copper"), (-.15, "dark")): tube([(cx + L * .36, y, cz + .18), (cx + L * .56, y, cz + .2), (cx + L * .7, y * .8, cz + .04), (cx + L * .8, y * .6, cz - .1)], .012, m); lathe([(.0, .03), (.017, .03), (.022, .0)], "dark", (cx + L * .36, y, cz + .175), seg=16)

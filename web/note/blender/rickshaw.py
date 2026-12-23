"""The e-rickshaw. Run: MOHAR_FONTS=<folder with ttf> blender -b -P web/note/blender/rickshaw.py -- <output folder>"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *; from battery import battery; OUT = sys.argv[sys.argv.index("--") + 1]
S = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))
def lerp(t, x):
    for (a, p), (b, q) in zip(t, t[1:]):
        if x <= b: k = S(a, b, x); return p + (q - p) * k
    return t[-1][1]

def lotus(x, z, y, r):
    s = 1 if y > 0 else -1
    for i in range(10): a = i * PI / 5; ball(r * .3, (x + math.cos(a) * r * .62, y, z + math.sin(a) * r * .62), "marigold" if i % 2 else "ivory", (1.25, .16, .62), 14, (0, -a, 0))
    ball(r * .27, (x, y + .003 * s, z), "green", (1, .3, 1), 16)
def body():
    # ---- chassis ----
    box((2.36, .98, .05), (-.12, 0, .415), "dark", .015)
    for y in (-.36, .36): box((2.3, .05, .07), (-.14, y, .36), "steel", .012)
    tube([(-.98, -.5, .29), (-.98, .5, .29)], .032, "steel", False); ball(.1, (-.98, .05, .29), "dark", (1, 1.1, 1))
    for y in (-.33, .33):
        for k in range(4): L = .36 - k * .07; tube([(-.98 - L, y, .36 - k * .016), (-.98, y, .305 - k * .016), (-.98 + L, y, .36 - k * .016)], .009, "steel", res=8, ring=2)
    for y in (-.085, .085): tube([(1.08, y, .29), (1.06, y, .5), (1.0, y, .86)], .024, "chrome")
    tube([(1.08, -.09, .29), (1.08, .09, .29)], .02, "steel", False)
    # ---- nose: flat ovals stacked from the bottom up ----
    front = [(.35, 1.27), (.47, 1.385), (.62, 1.4), (.8, 1.35), (.98, 1.24), (1.07, 1.13)]; wide = [(.35, .4), (.5, .455), (.8, .455), (1.0, .435), (1.07, .39)]
    def nose(z, s, out=0):
        a = (s - .5) * PI; c, q = math.cos(a), math.sin(a); xf, w, xb = lerp(front, z) + out, lerp(wide, z) + out, .9; return (xb + (xf - xb) * abs(c) ** .62, w * math.copysign(abs(q) ** .72, q), z)
    grid(lambda u, v: nose(.35 + .72 * v, u), 56, 30, "rose", solid=.012)
    def cap(u, v): x, y, z = nose(1.07, u); return (.9 + (x - .9) * v if v else .9 + .0 * u, y * (v ** .8 if v else 0), z + .035 * (1 - v ** 3))
    grid(cap, 56, 10, "rose"); box((.03, .82, .5), (.905, 0, .82), "dark", .012)
    for z, h, m in ((.43, .03, "marigold"), (.475, .012, "ivory"), (.93, .012, "marigold")): grid(lambda u, v, z=z, h=h: nose(z + h * (v - .5), .06 + .88 * u, .0085), 56, 2, m)
    for i in range(5): z = .515 + i * .021; grid(lambda u, v, z=z: nose(z + .009 * (v - .5), .36 + .28 * u, .009), 20, 1, "chrome" if i % 2 == 0 else "dark")
    # headlamp, indicators, number plate, bumper
    c = Vector((1.352, 0, .755)); rot = (0, PI / 2 - .3, 0)
    lathe([(.0, -.05), (.07, -.045), (.112, .0), (.122, .02), (.12, .034), (.106, .038), (.1, .03)], "chrome", c, rot); lathe([(0, .052), (.04, .05), (.075, .042), (.101, .028)], "lens", c, rot)
    for y in (-.27, .27): x = nose(.79, .5 + y * .62)[0]; lathe([(0, .034), (.024, .03), (.036, .014), (.038, 0)], "copper", (x - .012, y, .79), (0, PI / 2 - .25, y * 1.7)); lathe([(.036, .004), (.045, .009), (.046, -.012)], "chrome", (x - .012, y, .79), (0, PI / 2 - .25, y * 1.7))
    tube([(1.0, -.5, .37), (1.33, -.42, .375), (1.47, -.2, .38), (1.49, 0, .38), (1.47, .2, .38), (1.33, .42, .375), (1.0, .5, .37)], .02, "chrome", res=10)
    box((.012, .34, .085), (1.51, 0, .395), "ivory", .006); words("DL ER 0412", .062, "ink", (1.5185, 0, .395), (PI / 2, 0, PI / 2), .003, "rozha-latin")
    # ---- windscreen, mirrors, wiper ----
    f = [(1.03, -.4, 1.05), (.93, -.45, 1.45), (.87, -.46, 1.8), (.87, .46, 1.8), (.93, .45, 1.45), (1.03, .4, 1.05)]; tube(f, .017, "chrome", False); tube([(1.03, -.4, 1.06), (1.1, 0, 1.075), (1.03, .4, 1.06)], .015, "chrome")
    grid(lambda u, v: (1.03 - .16 * v + .055 * math.cos((u - .5) * PI) * (1 - v * .6), (u - .5) * 2 * (.4 + .055 * v), 1.06 + .74 * v), 14, 6, "glass")
    tube([(1.085, .12, 1.07), (1.075, .06, 1.2), (1.03, -.06, 1.42)], .006, "dark"); tube([(1.06, .02, 1.17), (1.005, -.13, 1.47)], .008, "rubber", False)
    for y in (-1, 1): tube([(.97, .45 * y, 1.26), (1.04, .56 * y, 1.3), (1.03, .63 * y, 1.36)], .008, "chrome"); ball(.075, (1.02, .655 * y, 1.4), "dark", (.32, .72, 1), 24); ball(.066, (1.006, .655 * y, 1.4), "chrome", (.24, .74, 1), 24)
    # ---- roof ----
    def roof(u, v, under=0):
        X, Y = (u - .5) * 2, (v - .5) * 2; r = max(abs(X), abs(Y)); e = (abs(X) ** 9 + abs(Y) ** 9) ** (1 / 9) or 1; k = r / e if r else 1
        x, y = X * k * 1.3 - .16, Y * k * .625; edge = S(1, .8, e if e > 1e-6 else 0); return (x, y, 1.815 + .085 * edge + .075 * (1 - X * X) * (1 - Y * Y) + .008 * math.cos(Y * 5 * PI) * edge * S(1, .7, abs(X)) - under * .03)
    grid(roof, 72, 48, "green", solid=.018); grid(lambda u, v: roof(u * .985 + .0075, v * .97 + .015, 1), 20, 12, "ivory")
    for z, m, r in ((1.812, "marigold", .017),): tube([(roof(u, v)[0], roof(u, v)[1], z) for u, v in [(i / 12, 0) for i in range(13)] + [(1, i / 6) for i in range(1, 6)] + [(1 - i / 12, 1) for i in range(13)] + [(0, 1 - i / 6) for i in range(1, 6)]], r, m, cyclic=True, res=4)
    for y in (-.42, .42): tube([(-1.2, y, 1.9), (-1.2, y, 2.0), (-1.1, y, 2.035), (.25, y, 2.035), (.36, y, 2.0), (.36, y, 1.93)], .011, "chrome")
    for x in (-1.05, -.6, -.15, .25): tube([(x, -.42, 2.035), (x, .42, 2.035)], .009, "chrome", False)
    # pleated fringe with small tassels
    def fringe(p, q, n):
        P, Q = Vector(p), Vector(q); d = Q - P; side = Vector((-d.y, d.x, 0)).normalized()
        def f(u, v): w = (u * n) % 1; drop = (.075 + .06 * math.sin(w * PI) ** .8) * v; return P + d * u + side * (.011 * math.sin(u * n * 8 * PI) * (.3 + v)) - Vector((0, 0, drop))
        grid(f, n * 16, 4, "marigold", solid=.004); grid(lambda u, v: P + d * u - side * .009 + side * (.006 * math.sin(u * n * 8 * PI)) - Vector((0, 0, .02 + .022 * v)), n * 16, 1, "rose", solid=.003)
        for i in range(n): c = P + d * ((i + .5) / n) - Vector((0, 0, .15)); ball(.0135, c, "rose" if i % 2 else "violet", seg=10); ball(.011, c - Vector((0, 0, .024)), "ivory", (.8, .8, 1.5), 8)
    fringe((1.12, .628, 1.805), (-1.44, .628, 1.805), 18); fringe((-1.44, -.628, 1.805), (1.12, -.628, 1.805), 18); fringe((-1.462, .6, 1.805), (-1.462, -.6, 1.805), 8); fringe((1.142, -.6, 1.805), (1.142, .6, 1.805), 8)
    # ---- posts and rails ----
    for y in (-1, 1):
        for x in (-1.34, -.64, .44): tube([(x, .505 * y, .42), (x, .505 * y, 1.6), (x + .015, .525 * y, 1.82)], .0175, "chrome"); ball(.026, (x, .505 * y, .45), "steel", (1, 1, .5), 14)
        for z in (1.0, 1.16): tube([(-1.34, .505 * y, z), (-.64, .505 * y, z)], .0105, "chrome", False)
        for i in range(5): x = -1.225 + i * .117; tube([(x, .505 * y, 1.0), (x, .505 * y, 1.16)], .0055, "chrome", False)
        tube([(-1.3, .47 * y, 1.72), (.42, .47 * y, 1.72)], .012, "chrome", False)
        for x in (-1.0, -.62): tube([(x - .035, .47 * y, 1.61), (x, .47 * y, 1.715), (x + .035, .47 * y, 1.61)], .006, "ivory"); tube([(x - .037, .47 * y, 1.612), (x + .037, .47 * y, 1.612)], .009, "dark", False)
        # painted side panels
        panel = [(-1.41, .37), (-1.44, .86, "s"), (-1.36, .93, "s"), (-1.2, .935, "s"), (-1.1, .86, "s"), (-1.02, .73, "s"), (-.88, .69), (-.84, .69), (-.84, .37)]; plate(panel, .045, "rose", (0, .5 * y, 0), bevel=.014)
        tube([(-1.43, .5 * y, .84), (-1.36, .5 * y, .935), (-1.2, .5 * y, .942), (-1.1, .5 * y, .868), (-1.02, .5 * y, .738), (-.88, .5 * y, .698), (-.85, .5 * y, .698)], .012, "chrome", res=8)
        plate([(.0, .37), (.0, .66), (.04, .69, "s"), (.6, .69, "s"), (.74, .6, "s"), (.93, .57), (.93, .37)], .045, "rose", (0, .5 * y, 0), bevel=.014); tube([(.005, .5 * y, .66), (.06, .5 * y, .697), (.58, .5 * y, .697), (.73, .5 * y, .607), (.92, .5 * y, .576)], .011, "chrome", res=8)
        box((2.35, .02, .035), (-.24, .527 * y, .385), "marigold", .006); box((2.35, .022, .01), (-.24, .527 * y, .412), "ivory", .003)
        lotus(-1.22, .74, .525 * y, .085); lotus(.33, .555, .525 * y, .062); 
        for i in range(6): ball(.011, (-1.33 + i * .09, .526 * y, .455), "ivory" if i % 2 else "marigold", (1, .35, 1), 10); ball(.011, (.1 + i * .09, .526 * y, .455), "ivory" if i % 2 else "marigold", (1, .35, 1), 10)
        # guards over the wheels
    def guard(cx, cy, a0, a1, w): grid(lambda u, v: (cx + math.cos(a0 + (a1 - a0) * u) * (.335 + .022 * math.cos((v - .5) * PI)), cy + (v - .5) * w, .29 + math.sin(a0 + (a1 - a0) * u) * (.335 + .022 * math.cos((v - .5) * PI))), 30, 8, "green", solid=.008)
    guard(1.08, 0, .55, 2.9, .17); guard(-.98, .45, .2, 2.75, .17); guard(-.98, -.45, .2, 2.75, .17)
    # ---- back ----
    box((.04, .96, .52), (-1.41, 0, .66), "rose", .016); box((.02, .98, .03), (-1.436, 0, .47), "marigold", .006); words("मोहर", .27, "marigold", (-1.436, 0, .66), (PI / 2, 0, -PI / 2), .01)
    for y in (-.38, .38): ball(.045, (-1.438, y, .83), "red", (.45, 1, 1), 20); lathe([(.045, .0), (.053, .012), (.056, -.008)], "chrome", (-1.43, y, .83), (0, -PI / 2, 0))
    tube([(-1.38, -.48, .36), (-1.5, -.42, .36), (-1.5, .42, .36), (-1.38, .48, .36)], .018, "chrome")
    # ---- seats: rows of vinyl rolls ----
    def cushion(cx, cz, lx, lz, tilt, rolls=9, W=.9, m="violet"):
        for i in range(rolls): w = W / rolls; box((lx, w * 1.02, lz), (cx, -W / 2 + w * (i + .5), cz), m, min(w, lz, lx) * .4, (0, tilt, 0), 5)
        for y in (-W / 2 - .004, W / 2 + .004): box((lx * .96, .01, lz * .9), (cx, y, cz), "marigold", .004, (0, tilt, 0))
    cushion(-1.05, .81, .44, .13, 0); cushion(-1.29, 1.06, .09, .46, -.13); cushion(.3, .8, .38, .12, 0); cushion(.12, 1.02, .075, .34, -.1, 7, .8); box((.42, .92, .24), (-1.05, 0, .62), "dark", .02); box((.36, .86, .28), (.3, 0, .6), "dark", .02)
    battery(-.29, .6, .5)
    # ---- handlebar ----
    tube([(1.0, 0, .86), (.95, 0, 1.06)], .022, "chrome", False); tube([(.87, -.36, 1.12), (.9, -.24, 1.13), (.95, -.08, 1.08), (.95, .08, 1.08), (.9, .24, 1.13), (.87, .36, 1.12)], .013, "chrome")
    for y in (-1, 1): tube([(.893, .26 * y, 1.128), (.865, .385 * y, 1.118)], .019, "rubber", False); tube([(.925, .235 * y, 1.115), (.945, .3 * y, 1.108), (.915, .38 * y, 1.1)], .005, "chrome")
    lathe([(0, 0), (.055, 0), (.062, .03), (.055, .04), (.05, .034), (0, .034)], "dark", (.99, 0, 1.1), (0, -.5, 0), 32); lathe([(0, .036), (.048, .036)], "ivory", (.99, 0, 1.1), (0, -.5, 0), 32)
    ball(.03, (.93, .15, 1.15), "red", seg=16); tube([(.95, .15, 1.15), (1.0, .16, 1.155)], .008, "brass", False); lathe([(.008, 0), (.012, .03), (.032, .06)], "brass", (1.0, .16, 1.155), (0, PI / 2, 0), 20)
    driver(); rider(-1.06, -.24, "sky", "skin2"); rider(-1.06, .22, "cloth", "skin", True)

def head(x, y, z, skin, hair="short", moustache=False):
    h = .115; ball(h, (x, y, z), skin, (.9, .8, 1.12), 32); ball(.07, (x + .035, y, z - .062), skin, (.95, .86, .78), 24)  # skull and jaw
    ball(.017, (x + .112, y, z - .012), skin, (1, .85, 1.35), 14, (0, .35, 0)); [ball(.024, (x - .002, y + .09 * s, z - .008), skin, (.75, .4, 1.25), 14) for s in (-1, 1)]
    for s in (-1, 1): ball(.0115, (x + .096, y + .036 * s, z + .015), "white", (.5, 1.2, .8), 12); ball(.0068, (x + .1015, y + .036 * s, z + .015), "hair", (.5, 1, 1), 10); tube([(x + .1, y + .019 * s, z + .037), (x + .1, y + .037 * s, z + .042), (x + .09, y + .055 * s, z + .036)], .0045, "hair", ring=2)
    tube([(x + .101, y - .023, z - .056), (x + .108, y, z - .059), (x + .101, y + .023, z - .056)], .0052, "red" if hair == "veil" else skin, ring=2)
    if moustache: tube([(x + .098, y - .036, z - .046), (x + .112, y - .012, z - .037), (x + .112, y + .012, z - .037), (x + .098, y + .036, z - .046)], .0078, "hair", ring=3)
    # hair: low at the back, a parted fringe in front, with fine locks running back from the parting
    def cap(u, v):
        a = u * 2 * PI; back = .5 - .5 * math.cos(a); part = .1 * math.sin(a - .5) + .05 * math.sin(a * 7); t = v * (.98 + part * (1 - back) + 1.2 * back ** .85); k = 1.05 + .05 * (1 - v) + .012 * math.sin(a * 23 + v * 5) - .05 * v ** 6
        return (x + h * .9 * k * math.sin(t) * math.cos(a) - .003, y + h * .81 * k * math.sin(t) * math.sin(a), z + h * 1.14 * k * math.cos(t))
    grid(cap, 92, 16, "hair", close_u=True)
def hand(p, d, skin): v = Vector(p); ball(.034, p, skin, (1.15, .8, .72), 16); [tube([v + Vector((.012, .02 * (i - 1.5) * .62, .006)), v + Vector((.045, .02 * (i - 1.5) * .7, .0)), v + Vector((.055, .02 * (i - 1.5) * .7, -.022))], .0082, skin, ring=2) for i in range(4)]
def legs(x, y, z, m, shoe="dark", foot=.45):
    for s in (-1, 1): limb([(x, y + .075 * s, z), (x + .18, y + .09 * s, z + .015), (x + .37, y + .1 * s, z - .005), (x + .4, y + .1 * s, z - .17), (x + .385, y + .1 * s, z - .34)], [.085, .083, .068, .056, .05], m); ball(.055, (x + .43, y + .1 * s, foot + .035), shoe, (1.75, .82, .62), 18)
def torso(x, y, z, m, lean=0): limb([(x, y, z - .02), (x + lean * .3, y, z + .12), (x + lean * .7, y, z + .28), (x + lean, y, z + .4), (x + lean, y, z + .455)], [(.105, .155), (.108, .15), (.112, .168), (.092, .165), (.05, .062)], m)
def driver():
    x, y, z = .29, 0, .9; legs(x + .02, y, z, "trouser"); torso(x, y, z, "white", .035); limb([(x + .03, y, z + .43), (x + .045, y, z + .55)], [.05, .047], "skin"); head(x + .065, y, z + .655, "skin", moustache=True)
    for s in (-1, 1): limb([(x + .035, y + .15 * s, z + .385), (x + .09, y + .225 * s, z + .27), (x + .2, y + .27 * s, z + .165), (x + .33, y + .3 * s, z + .19)], [.057, .05, .044, .04], "white"); limb([(x + .32, y + .3 * s, z + .188), (x + .46, y + .325 * s, z + .215), (x + .55, y + .33 * s, z + .225)], [.034, .027, .023], "skin"); hand((x + .572, y + .33 * s, z + .23), 1, "skin")
    grid(lambda u, v: (x + .035 + (.088 + .02 * math.sin(v * PI)) * math.cos(u * 2 * PI), y + (.1 + .02 * math.sin(v * PI)) * math.sin(u * 2 * PI), z + .4 + .06 * v + .012 * math.sin(u * 14 * PI)), 48, 6, "scarf", close_u=True, solid=.02)
    for s, L in ((-1, .24), (1, .17)): grid(lambda u, v, s=s, L=L: (x + .125 + .012 * math.sin(u * 5 * PI) + .012 * math.sin(v * PI), y + s * .055 + (u - .5) * .075, z + .42 - L * v), 12, 8, "scarf", solid=.007)
def rider(x, y, shirt, skin, veil=False):
    z = .92; legs(x, y, z, "trouser" if not veil else "violet"); torso(x, y, z, shirt); limb([(x, y, z + .43), (x + .012, y, z + .55)], [.047, .044], skin); head(x + .03, y, z + .65, skin, "veil" if veil else "short")
    for s in (-1, 1): limb([(x, y + .145 * s, z + .385), (x + .03, y + .195 * s, z + .24), (x + .09, y + .19 * s, z + .12)], [.056, .049, .043], shirt); limb([(x + .08, y + .19 * s, z + .125), (x + .2, y + .14 * s, z + .1), (x + .29, y + .085 * s, z + .1)], [.036, .029, .024], skin); hand((x + .31, y + .075 * s, z + .098), 1, skin)
    if veil: # a scarf over the head that falls on both shoulders
        def f(u, v):
            a = -2.15 + 4.3 * u; t = v * 2.9; r = .142 + .055 * S(.45, 1, v) + .006 * math.sin(u * 40) * v
            if v < .5: k = v * 2 * 1.62; return (x + .012 - r * math.sin(k) * math.cos(a) * .98, y + r * .9 * math.sin(k) * math.sin(a), z + .66 + .152 * math.cos(k))
            w = (v - .5) * 2; return (x + .012 - (r + .03 * w) * math.cos(a) * .98, y + (r * .9 + .05 * w) * math.sin(a), z + .65 - .34 * w)
        grid(f, 44, 22, "scarf", solid=.006)

def wheel():
    pr = [(.17, -.05), (.2, -.062), (.25, -.064), (.279, -.05), (.29, -.026), (.292, 0), (.29, .026), (.279, .05), (.25, .064), (.2, .062), (.17, .05)]; X = (PI / 2, 0, 0); lathe(pr, "rubber", rot=X, seg=72)
    for i in range(44):
        a = i * 2 * PI / 44
        for s in (-1, 1): box((.017, .036, .012), (math.sin(a + s * .035) * .289, s * .028, math.cos(a + s * .035) * .289), "rubber", .003, (0, a, s * .45), 1)
    for s in (-1, 1): lathe([(.192, .03), (.186, .055), (.176, .057), (.168, .045), (.155, .02), (.09, .012), (.075, .03), (.055, .034), (0, .034)], "ivory", rot=(-PI / 2 * s, 0, 0), seg=64); lathe([(.0, .062), (.03, .058), (.042, .044), (.045, .03)], "chrome", rot=(-PI / 2 * s, 0, 0), seg=32); lathe([(.171, .05), (.179, .062), (.189, .056)], "chrome", rot=(-PI / 2 * s, 0, 0), seg=64)
    for i in range(8):
        a = i * PI / 4
        for s in (-1, 1): lathe([(0, .0), (.021, .0), (.024, -.004)], "dark", (math.sin(a) * .122, s * .0195, math.cos(a) * .122), (-PI / 2 * s, 0, 0), 20)
        if i % 2 == 0: [ball(.0085, (math.sin(a + .39) * .064, s * .034, math.cos(a + .39) * .064), "chrome", seg=8) for s in (-1, 1)]
    for i in range(8): ball(.012, (math.sin(i * PI / 4 + .39) * .205, .06, math.cos(i * PI / 4 + .39) * .205), "rubber", (1, .2, 1), 8)

reset(); body(); parts = finish("body"); main = next(o for o in parts if o.name == "body"); thin(main, .5); wheel(); w = finish("wheel")
if "--quick" not in sys.argv: bake_ao(main, os.path.join(OUT, "body-ao.png"))
export(parts + w, os.path.join(OUT, "rickshaw.glb"))
# the small copies on the sheet of 24
for o in parts + w: d = o.modifiers.new("d", "DECIMATE"); d.ratio = .085 if o.name == "body" else .16
export(parts + w, os.path.join(OUT, "small.glb")); [o.modifiers.clear() for o in parts + w]; bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "rickshaw.blend"))

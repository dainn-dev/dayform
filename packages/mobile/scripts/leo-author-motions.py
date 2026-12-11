"""Regenerate the Leo rig motion and expression JSON (Python 3, no dependencies).

Key times below are frames at 30 fps. Only the eight rigged movement channels
are motion tracks. The render layer composes expression, blink and speech after
motion; see the parameter ownership checks in leo-motion-assets.test.ts.
"""

import json
from pathlib import Path


ASSETS = Path(__file__).resolve().parents[1] / "modules/dayform-live2d/android/src/cubism/assets/dayform-leo"
FPS = 30
CHANNELS = {
    "tilt": "ParamAngleZ",  # Rig maps +/-30 to only +/-6 degrees.
    "arm": "ParamArmSwing",
    "leg": "ParamLegSwing",
    "tail": "ParamTail",
    "front": "ParamHairFront",
    "side": "ParamHairSide",
    "ear": "ParamHoodEar",
    "cord": "ParamAccessory",
}

# Duration (frames), loop, fade in/out (seconds), then (frame, value) keys.
# Omitted tracks are neutral. A loop extends its first value to its last frame.
MOTIONS = {
    # A visible weight shift at overlay scale; the trailing parts settle later.
    "idle": (120, True, .25, .26, {
        "tilt": [(0, 0), (29, -12), (60, 0), (89, 12)],
        "arm": [(0, 0), (31, .62), (62, 0), (92, -.62)],
        "leg": [(0, 0), (25, -.48), (55, 0), (85, .48)],
        "tail": [(0, -.28), (40, .75), (67, .22), (101, -.78)],
        "front": [(0, .30), (35, -.62), (67, -.17), (99, .65)],
        "side": [(0, .29), (39, -.67), (68, -.19), (103, .69)],
        "ear": [(0, 0), (20, 0), (29, .75), (39, -.37), (53, 0), (80, 0), (89, -.72), (99, .33), (113, 0)],
        "cord": [(0, -.30), (42, .70), (74, .13), (105, -.72)],
    }),
    # Two buoyant beats with an arm sweep, followed by a settling sway.
    "greeting": (72, False, .12, .22, {
        "tilt": [(0, 0), (6, -4), (16, 13), (27, 4), (36, 10), (53, -3)],
        "arm": [(0, 0), (7, -.12), (16, .72), (27, .18), (36, .54), (51, -.10)],
        "leg": [(0, 0), (17, -.29), (27, .12), (37, -.21), (50, .06)],
        "tail": [(0, 0), (19, -.50), (29, .30), (40, -.43), (56, .16)],
        "front": [(0, 0), (19, -.40), (29, .23), (40, -.27), (55, .10)],
        "side": [(0, 0), (20, -.36), (30, .22), (41, -.26), (57, .12)],
        "ear": [(0, 0), (18, .44), (28, -.22), (39, .35), (54, -.11)],
        "cord": [(0, 0), (21, .50), (31, -.30), (43, .36), (58, -.12)],
    }),
    # An attentive tilt held in place; the ears answer more than the arms.
    "listening": (99, True, .24, .22, {
        "tilt": [(0, -10), (24, -12), (56, -7), (74, -10)],
        "arm": [(0, -.09), (30, .22), (67, -.15)],
        "tail": [(0, -.10), (27, -.29), (67, .22)],
        "front": [(0, .05), (32, .22), (63, -.11), (85, .02)],
        "side": [(0, .10), (35, .26), (68, -.06)],
        "ear": [(0, .06), (17, .09), (24, .43), (31, -.16), (45, .03), (68, .14), (78, .07)],
        "cord": [(0, -.06), (31, .20), (70, -.20)],
    }),
    # A deliberate counter-tilt and a delayed small return, not a chin gesture.
    "thinking": (78, True, .21, .22, {
        "tilt": [(0, 10), (14, 17), (34, 16), (54, 5), (66, 7)],
        "arm": [(0, .09), (20, .27), (38, .24), (60, -.07)],
        "leg": [(0, -.09), (28, -.20), (63, .06)],
        "tail": [(0, .06), (21, -.10), (42, .34), (58, -.12)],
        "front": [(0, -.04), (22, -.18), (43, .02), (62, .12)],
        "side": [(0, -.08), (21, -.21), (41, -.14), (62, .10)],
        "ear": [(0, 0), (29, .04), (40, -.25), (51, .08), (61, 0)],
        "cord": [(0, .03), (24, .21), (46, .12), (63, -.18)],
    }),
    # Deliberately irregular accent beats; speech supplies the real mouth rhythm.
    "talking": (81, True, .20, .24, {
        "tilt": [(0, -2), (9, 5), (17, 0), (30, -8), (43, 3), (52, 8), (66, -3)],
        "arm": [(0, 0), (11, .31), (21, .02), (33, -.39), (44, -.05), (55, .39), (69, -.10)],
        "leg": [(0, 0), (13, -.11), (34, .19), (57, -.19), (72, .06)],
        "tail": [(0, 0), (15, -.27), (25, .03), (38, .29), (58, -.27), (74, .12)],
        "front": [(0, -.03), (13, -.17), (34, .24), (56, -.24), (72, .11)],
        "side": [(0, 0), (14, -.22), (36, .25), (58, -.27), (72, .13)],
        "ear": [(0, 0), (12, .16), (32, -.11), (54, .22), (71, -.05)],
        "cord": [(0, -.07), (15, .21), (25, .09), (37, -.24), (58, .24), (73, -.12)],
    }),
    # A quick two-beat wiggle: side-to-side arm/leg accents, no literal jump.
    "happy": (51, False, .10, .18, {
        "tilt": [(0, 0), (6, -5), (13, 15), (23, -13), (33, 9), (43, -3)],
        "arm": [(0, 0), (6, -.20), (13, .72), (23, -.56), (33, .51), (43, -.14)],
        "leg": [(0, 0), (7, .16), (14, -.39), (24, .38), (34, -.25), (44, .08)],
        "tail": [(0, 0), (15, -.65), (25, .62), (35, -.45), (45, .15)],
        "front": [(0, 0), (15, -.47), (25, .43), (35, -.36), (45, .11)],
        "side": [(0, 0), (16, -.52), (26, .46), (36, -.33), (45, .13)],
        "ear": [(0, 0), (14, .72), (24, -.30), (34, .55), (44, -.17)],
        "cord": [(0, 0), (17, .64), (27, -.55), (37, .41), (46, -.12)],
    }),
    # Recoil, two short shakes and a sustained lean before releasing.
    "angry": (66, False, .10, .22, {
        "tilt": [(0, 0), (7, -17), (12, 6), (17, -14), (22, 3), (29, -22), (48, -20), (57, 3)],
        "arm": [(0, 0), (8, -.40), (15, .32), (22, -.25), (30, -.62), (47, -.58), (57, .09)],
        "leg": [(0, 0), (9, .36), (16, -.24), (25, .20), (34, .36), (48, .28), (58, -.09)],
        "tail": [(0, 0), (10, .68), (15, -.36), (22, .55), (29, -.44), (37, .77), (49, .58), (59, -.21)],
        "front": [(0, 0), (9, .41), (15, -.31), (21, .32), (27, -.15), (35, .48), (49, .22)],
        "side": [(0, 0), (10, .48), (16, -.34), (22, .39), (28, -.23), (37, .42), (51, .22)],
        "ear": [(0, 0), (9, -.61), (14, .14), (20, -.54), (25, -.20), (32, -.82), (49, -.72), (60, .13)],
        "cord": [(0, 0), (11, -.46), (18, .41), (25, -.31), (31, .20), (38, -.54), (53, -.22), (61, .11)],
    }),
    # Heavy side droop, a small lift, then a slow fall back into the pose.
    "sleepy": (135, True, .42, .24, {
        "tilt": [(0, 13), (45, 19), (73, 23), (97, 4), (112, 7)],
        "arm": [(0, -.22), (70, -.32), (98, -.02), (116, -.12)],
        "leg": [(0, -.10), (69, -.14), (105, .07)],
        "tail": [(0, .22), (69, .40), (102, -.10), (121, .08)],
        "front": [(0, -.13), (77, -.27), (105, .16), (123, -.06)],
        "side": [(0, -.20), (78, -.33), (106, .13), (124, -.10)],
        "ear": [(0, -.28), (78, -.48), (102, -.03), (119, -.17)],
        "cord": [(0, .20), (79, .34), (106, -.17), (123, .09)],
    }),
    # Loose, slightly staggered pendulum motion; no assumption about drag direction.
    "dragged": (63, True, .12, .22, {
        "tilt": [(0, 0), (14, 12), (33, -11), (49, 6)],
        "arm": [(0, .16), (15, .59), (33, -.53), (50, .38)],
        "leg": [(0, -.06), (18, -.64), (36, .54), (53, -.37)],
        "tail": [(0, .13), (19, -.65), (37, .62), (54, -.32)],
        "front": [(0, .07), (18, -.34), (37, .40), (54, -.20)],
        "side": [(0, .08), (19, -.49), (38, .44), (54, -.28)],
        "ear": [(0, -.14), (16, .42), (35, -.43), (51, .23)],
        "cord": [(0, -.14), (21, .61), (39, -.57), (55, .35)],
    }),
}

# Expression opacity is blended by Cubism. Multiplying instead of overwriting
# aperture preserves the ability to close either eye; no unbound facial shapes.
EXPRESSIONS = {
    "happy": (.15, .20, .50, .50, None),
    "angry": (.12, .24, .38, .56, None),
    "sad": (.30, .25, .68, .68, None),
    "sleepy": (.42, .22, .14, .18, None),
    "surprised": (.12, .20, 1, 1, .38),
    "thinking": (.22, .23, .63, .87, None),
}


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8", newline="\n")


def blended_slope(before, after):
    # Same-sign secants use a harmonic mean; extrema and plateaus are flat.
    # This keeps Bézier controls between the two keys with no range overshoot.
    return 2 * before * after / (before + after) if before * after > 0 else 0


def curve(keys, duration, loop):
    points = keys + [(duration, keys[0][1] if loop else 0)]
    pairs = list(zip(points, points[1:]))
    secants = [(bv - av) / (b - a) for ((a, av), (b, bv)) in pairs]
    boundary = blended_slope(secants[-1], secants[0]) if loop else 0
    slopes = [boundary] + [blended_slope(a, b) for a, b in zip(secants, secants[1:])] + [boundary]
    segments = [0, points[0][1]]
    for i, ((a, av), (b, bv)) in enumerate(pairs):
        third = (b - a) / 3
        # Segment 1 is Cubism's cubic Bézier. Restricted time handles are
        # spaced at exact thirds, so Cubism's fast evaluator can use linear t.
        segments.extend([1, (a + third) / FPS, av + slopes[i] * third,
                         (b - third) / FPS, bv - slopes[i + 1] * third, b / FPS, bv])
    return [round(x, 6) if x else 0 for x in segments]


def write_motion(name, spec):
    duration, loop, fade_in, fade_out, tracks = spec
    curves = [
        {"Target": "Parameter", "Id": param, "Segments": curve(tracks.get(channel, [(0, 0)]), duration, loop)}
        for channel, param in CHANNELS.items()
    ]
    count = sum((len(track["Segments"]) - 2) // 7 for track in curves)
    write(ASSETS / f"motions/{name}.motion3.json", {
        "Version": 3,
        "Meta": {
            "Duration": duration / FPS, "Fps": FPS, "Loop": loop, "AreBeziersRestricted": True,
            "FadeInTime": fade_in, "FadeOutTime": fade_out,
            "CurveCount": len(curves), "TotalSegmentCount": count, "TotalPointCount": len(curves) + 3 * count,
            "UserDataCount": 0, "TotalUserDataSize": 0,
        },
        "Curves": curves,
    })
    return {"File": f"motions/{name}.motion3.json", "FadeInTime": fade_in, "FadeOutTime": fade_out}


def write_expression(name, spec):
    fade_in, fade_out, left_eye, right_eye, mouth = spec
    params = [
        {"Id": "ParamEyeLOpen", "Value": left_eye, "Blend": "Multiply"},
        {"Id": "ParamEyeROpen", "Value": right_eye, "Blend": "Multiply"},
    ]
    if mouth is not None:
        params.append({"Id": "ParamMouthOpenY", "Value": mouth, "Blend": "Add"})
    write(ASSETS / f"expressions/{name}.exp3.json", {
        "Type": "Live2D Expression", "FadeInTime": fade_in, "FadeOutTime": fade_out, "Parameters": params,
    })
    return {"Name": name, "File": f"expressions/{name}.exp3.json"}


def main():
    path = ASSETS / "leo.model3.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    refs = manifest["FileReferences"]
    refs["Motions"] = {name: [write_motion(name, spec)] for name, spec in MOTIONS.items()}
    refs["Expressions"] = [write_expression(name, spec) for name, spec in EXPRESSIONS.items()]
    write(path, manifest)


if __name__ == "__main__":
    main()

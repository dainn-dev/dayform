import { expect, test } from "bun:test";
import { ASSISTANT_STATES, ONE_SHOT_MS } from "./assistant-state";

const assets = new URL("../modules/dayform-live2d/android/src/cubism/assets/dayform-leo/", import.meta.url);
const asset = (path: string) => Bun.file(new URL(path, assets));

// The Cubism display info also names unbound parameters. Only these eight
// movement channels have verified geometry and belong to the motion layer.
const motionRanges = new Map([
  ["ParamAngleZ", 30], ["ParamArmSwing", 1], ["ParamLegSwing", 1], ["ParamTail", 1],
  ["ParamHairFront", 1], ["ParamHairSide", 1], ["ParamHoodEar", 1], ["ParamAccessory", 1],
]);
const eyes = ["ParamEyeLOpen", "ParamEyeROpen"];
const mouth = "ParamMouthOpenY";
const expressionNames = ["happy", "angry", "sad", "sleepy", "surprised", "thinking"];

test("Leo rig files and state groups resolve exactly", async () => {
  const model = await asset("leo.model3.json").json();
  expect(model.Version).toBe(3);
  const refs = model.FileReferences;
  expect(refs.Moc).toBe("leo.moc3");
  expect(refs.Textures).toEqual(["leo.1024/texture_00.png"]);
  expect(refs.DisplayInfo).toBe("leo.cdi3.json");
  const moc = asset(refs.Moc);
  expect(await moc.slice(0, 4).text()).toBe("MOC3");
  const texture = new DataView(await asset(refs.Textures[0]).slice(0, 24).arrayBuffer());
  expect(texture.getUint32(0)).toBe(0x89504e47); // PNG signature
  expect(texture.getUint32(16)).toBe(1024);
  expect(texture.getUint32(20)).toBe(1024);
  const display = await asset(refs.DisplayInfo).json();
  expect(display.Version).toBe(3);
  const declared = new Set(display.Parameters.map((p: { Id: string }) => p.Id));
  for (const id of [...motionRanges.keys(), ...eyes, mouth]) expect(declared.has(id)).toBe(true);

  expect(Object.keys(refs.Motions).sort()).toEqual([...ASSISTANT_STATES].sort());
  for (const state of ASSISTANT_STATES) {
    expect(refs.Motions[state]).toHaveLength(1);
    expect(refs.Motions[state][0].File).toBe(`motions/${state}.motion3.json`);
  }
  expect(refs.Expressions).toEqual(expressionNames.map(Name => ({ Name, File: `expressions/${Name}.exp3.json` })));
  // The native runtime owns blink and mouth layering instead of letting the
  // motion player apply its own effects via the model's auto-drive groups.
  expect(model.Groups).toEqual(["EyeBlink", "LipSync"].map(Name => ({ Target: "Parameter", Name, Ids: [] })));
});

test("Leo export has one mesh per intended part, including both lids", async () => {
  const expected = [
    "Body_Filled", "Head_Clean", "Mouth", "Eye_L", "Eye_R", "Lid_L", "Lid_R", "Tail", "Bangs",
    "HoodEar_L", "HoodEar_R", "EyeLock_L", "EyeLock_R", "Hair_L", "Hair_R", "Arm_L", "Arm_R",
    "Leg_L", "Leg_R", "String_L", "String_R",
  ];
  const display = await asset("leo.cdi3.json").json();
  expect(display.ArtMeshes.map((mesh: { Id: string }) => mesh.Id).sort()).toEqual(expected.sort());
  // Check the MOC ID table too: a PSD reimport once added Tail2 and eight other static copies.
  const moc = new TextDecoder().decode(await asset("leo.moc3").arrayBuffer());
  const ids = new Set(moc.match(/[A-Za-z_][A-Za-z_0-9]+(?=\0)/g));
  for (const id of expected) {
    expect(ids.has(id)).toBe(true);
    expect(ids.has(`${id}2`)).toBe(false);
  }
});

for (const state of ASSISTANT_STATES) {
  test(`Leo ${state} uses bounded, smooth motion tracks only`, async () => {
    const model = await asset("leo.model3.json").json();
    const entry = model.FileReferences.Motions[state][0];
    const { Version, Meta, Curves } = await asset(entry.File).json();
    expect(Version).toBe(3);
    expect(Meta.Fps).toBe(30);
    expect(Meta.AreBeziersRestricted).toBe(true);
    expect(Meta.Duration).toBeGreaterThan(0);
    expect(Meta.Duration * Meta.Fps).toBeCloseTo(Math.round(Meta.Duration * Meta.Fps), 5);
    expect(Meta.UserDataCount).toBe(0);
    expect(Meta.TotalUserDataSize).toBe(0);
    const timed = ONE_SHOT_MS[state];
    expect(Meta.Loop).toBe(timed === undefined);
    if (timed !== undefined) expect(Meta.Duration * 1000).toBeLessThanOrEqual(timed);
    for (const key of ["FadeInTime", "FadeOutTime"]) {
      expect(entry[key]).toBe(Meta[key]);
      expect(Meta[key]).toBeGreaterThan(0);
      expect(Meta[key]).toBeLessThan(Meta.Duration);
    }

    expect(Curves).toHaveLength(Meta.CurveCount);
    expect(Curves.map((curve: { Id: string }) => curve.Id).sort()).toEqual([...motionRanges.keys()].sort());
    let segments = 0;
    let movingTracks = 0;
    for (const curve of Curves) {
      expect(curve.Target).toBe("Parameter");
      const max = motionRanges.get(curve.Id)!;
      const data: number[] = curve.Segments;
      expect(data.length).toBeGreaterThanOrEqual(9);
      expect((data.length - 2) % 7).toBe(0);
      expect(data.every(Number.isFinite)).toBe(true);
      const [startTime, startValue] = data;
      expect(startTime).toBe(0);
      expect(Math.abs(startValue)).toBeLessThanOrEqual(max);
      let time = startTime;
      let value = startValue;
      let moving = false;
      let firstSlope = 0;
      let endSlope = 0;
      for (let i = 2; i < data.length; i += 7) {
        const [tag, c1Time, c1Value, c2Time, c2Value, endTime, endValue] = data.slice(i, i + 7);
        expect(tag).toBe(1); // Cubism cubic segment with two control points + endpoint
        expect(c1Time).toBeGreaterThan(time);
        expect(c2Time).toBeGreaterThan(c1Time);
        expect(endTime).toBeGreaterThan(c2Time);
        const third = (endTime - time) / 3;
        expect(c1Time).toBeCloseTo(time + third, 5);
        expect(c2Time).toBeCloseTo(endTime - third, 5);
        expect(Math.abs(endValue)).toBeLessThanOrEqual(max);
        for (const control of [c1Value, c2Value]) {
          expect(control).toBeGreaterThanOrEqual(Math.min(value, endValue));
          expect(control).toBeLessThanOrEqual(Math.max(value, endValue));
        }
        const inSlope = (c1Value - value) / (c1Time - time);
        if (i === 2) firstSlope = inSlope;
        else expect(inSlope).toBeCloseTo(endSlope, 3);
        endSlope = (endValue - c2Value) / (endTime - c2Time);
        moving ||= endValue !== value;
        time = endTime;
        value = endValue;
        segments++;
      }
      expect(time).toBeCloseTo(Meta.Duration, 5);
      if (Meta.Loop) {
        expect(value).toBe(startValue);
        expect(endSlope).toBeCloseTo(firstSlope, 3);
      } else {
        expect([startValue, value]).toEqual([0, 0]);
        expect(firstSlope).toBe(0);
        expect(endSlope).toBe(0);
      }
      if (moving) movingTracks++;
      // A tiny change technically counts as animated but reads as still at overlay size.
      if (state === "idle") {
        const keys = [startValue, ...data.filter((_, i) => i >= 8 && (i - 8) % 7 === 0)];
        expect((Math.max(...keys) - Math.min(...keys)) / max).toBeGreaterThanOrEqual(0.7);
      }
    }
    expect(movingTracks).toBeGreaterThanOrEqual(state === "idle" ? motionRanges.size : 2);
    expect(segments).toBe(Meta.TotalSegmentCount);
    expect(Curves.length + segments * 3).toBe(Meta.TotalPointCount);
  });
}

test("Leo expressions do not take over the motion, blink or speech layers", async () => {
  const model = await asset("leo.model3.json").json();
  const poses = [];
  for (const entry of model.FileReferences.Expressions) {
    const { Type, FadeInTime, FadeOutTime, Parameters } = await asset(entry.File).json();
    expect(Type).toBe("Live2D Expression");
    expect(FadeInTime).toBeGreaterThan(0);
    expect(FadeOutTime).toBeGreaterThan(0);
    const ids = Parameters.map((p: { Id: string }) => p.Id);
    expect(ids).toEqual(entry.Name === "surprised" ? [...eyes, mouth] : eyes);
    for (const { Id, Value, Blend } of Parameters) {
      expect(Value).toBeGreaterThanOrEqual(0);
      expect(Value).toBeLessThanOrEqual(1);
      expect(Blend).toBe(Id === mouth ? "Add" : "Multiply");
    }
    poses.push(JSON.stringify(Parameters));
  }
  expect(new Set(poses).size).toBe(expressionNames.length);
});

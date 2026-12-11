import React, { useEffect, useMemo, useState } from "react";
import { Animated, AppState, StyleSheet, View, type ViewStyle } from "react-native";
import { LeoLive2d } from "./LeoLive2d";
import type { AssistantState } from "../../lib/assistant-state";
import { LOOK_FRAME_SOURCES } from "../../constants/assistant-frames";
import { ALL_FRAMES, frameLayout, isFrameLook, LOOK_FRAMES, type FrameLook } from "../../lib/assistant-frames";
import type { AssistantLook } from "../../lib/settings";

type Props = {
  look: AssistantLook;
  width: number;
  height: number;
  transform: NonNullable<Animated.WithAnimatedValue<ViewStyle>["transform"]>;
  /** The frame to show, an index into ALL_FRAMES (whole numbers only). */
  frame: Animated.Value;
  state: AssistantState;
  blink: Animated.Value;
  mouth: Animated.Value;
  reduceMotion: boolean;
};

/**
 * The assistant's picture: the frame of its look (lib/assistant-frames.ts). Every frame of the look stays mounted and only
 * its opacity changes, so a blink or the next frame never waits for an image to load (which would flicker on Android).
 */
export function AssistantFigure({ look, width, height, transform, ...picture }: Props) {
  return <Animated.View style={[{ width, height }, { transform }]}>
    {look === "leo" && LeoLive2d
      ? <LeoPicture width={width} height={height} {...picture} />
      : isFrameLook(look) && <Frames look={look} width={width} height={height} frame={picture.frame} />}
  </Animated.View>;
}

function LeoPicture({ width, height, frame, state, blink, mouth, reduceMotion }: Omit<Props, "look" | "transform">) {
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", next => setActive(next === "active"));
    setActive(AppState.currentState === "active");
    return () => sub.remove();
  }, []);
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {!ready && <Frames look="leo" width={width} height={height} frame={frame} />}
    {LeoLive2d && <LeoLive2d style={StyleSheet.absoluteFill} motion={state} blink={blink} mouth={mouth}
      reduceMotion={reduceMotion} active={active} onRenderStatus={event => setReady(event.nativeEvent.ready)} />}
  </View>;
}

/** Drawn larger than the box: the standing body fills it, other poses (and their effects) may reach outside. */
function Frames({ look, width, height, frame }: { look: FrameLook; width: number; height: number; frame: Animated.Value }) {
  const place = { position: "absolute" as const, ...frameLayout(look, width, height) };
  const opacities = useMemo(() => LOOK_FRAMES[look].map(name => {
    const i = ALL_FRAMES.indexOf(name);
    return frame.interpolate({ inputRange: [i - 1, i, i + 1], outputRange: [0, 1, 0], extrapolate: "clamp" });
  }), [look, frame]);
  return <>
    {LOOK_FRAMES[look].map((name, n) => <Animated.Image key={`${look}:${name}`} source={LOOK_FRAME_SOURCES[look][name]}
      fadeDuration={0} style={[place, { opacity: opacities[n] }]} />)}
  </>;
}

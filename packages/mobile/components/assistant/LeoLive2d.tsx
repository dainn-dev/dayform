import { requireNativeView, requireOptionalNativeModule } from "expo";
import { Animated, Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";
import type { AssistantState } from "../../lib/assistant-state";

type LeoProps = ViewProps & {
  motion: AssistantState;
  blink: number;
  /** -1 leaves the expression's mouth value alone. */
  mouth: number;
  reduceMotion: boolean;
  active: boolean;
  onRenderStatus: (event: NativeSyntheticEvent<{ ready: boolean }>) => void;
};

function getRenderer() {
  if (Platform.OS !== "android") return null;
  try {
    if (!requireOptionalNativeModule<{ isAvailable(): boolean }>("DayformLive2d")?.isAvailable()) return null;
    return Animated.createAnimatedComponent(requireNativeView<LeoProps>("DayformLive2d"));
  } catch {
    // Expo Go and older installed APKs still render Leo from WebP frames.
    return null;
  }
}

export const LeoLive2d = getRenderer();

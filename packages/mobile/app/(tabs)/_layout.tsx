import { StyleSheet } from "react-native";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLanguage } from "../../lib/language";
import { useTheme } from "../../hooks/use-theme";
import { TAB_BAR_PADDING_TOP, tabBarHeight } from "../../lib/shell-layout";

export default function TabLayout() {
  const { t } = useLanguage();
  const theme = useTheme();
  const colors = theme.colors;
  // The bordered styles draw a hairline over the tab bar instead of the default lift.
  const bordered = theme.elevation.card.borderWidth !== undefined;
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        // An explicit height replaces React Navigation's own (inset-aware) one, so the system navigation
        // inset (~24dp gesture bar, ~48dp 3-button nav, edge-to-edge) must be added here, not just padded.
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          height: tabBarHeight(insets.bottom),
          paddingTop: TAB_BAR_PADDING_TOP,
          paddingBottom: insets.bottom,
          ...(bordered ? { borderTopWidth: StyleSheet.hairlineWidth, elevation: 0, shadowOpacity: 0 } : null),
        },
        tabBarLabelStyle: { ...theme.type.caption, ...theme.font.bold },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("Timeline"),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "calendar" : "calendar-outline"} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: t("Tasks"),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "checkbox" : "checkbox-outline"} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="expenses"
        options={{
          title: t("Expenses"),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "wallet" : "wallet-outline"} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: t("Stats"),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "stats-chart" : "stats-chart-outline"} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="personal"
        options={{
          title: t("Personal"),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "person" : "person-outline"} size={size} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}

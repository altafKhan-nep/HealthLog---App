import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { spacing, typography, ThemeColors } from "../theme/tokens";
import { useTheme } from "../context/ThemeContext";

interface ProgressBarProps {
  current: number;
  total: number;
}

export function ProgressBar({ current, total }: ProgressBarProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const safeTotal = Math.max(0, Math.floor(total));
  const safeCurrent = Math.min(Math.max(0, Math.floor(current)), safeTotal);
  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${safeCurrent} of ${safeTotal}`}
      accessibilityValue={{ min: 0, max: safeTotal, now: safeCurrent }}
    >
      <Text style={styles.label}>
        {safeCurrent} of {safeTotal}
      </Text>
      <View style={styles.track}>
        {Array.from({ length: safeTotal }, (_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              i < safeCurrent ? styles.dotFilled : styles.dotEmpty,
              i === safeCurrent - 1 && styles.dotCurrent,
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    alignItems: "center",
    marginBottom: spacing.lg,
  },
  label: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  track: {
    flexDirection: "row",
    gap: 6,
  },
  dot: {
    width: 32,
    height: 4,
    borderRadius: 2,
  },
  dotFilled: {
    backgroundColor: colors.primary,
  },
  dotEmpty: {
    backgroundColor: colors.border,
  },
  dotCurrent: {
    width: 48,
  },
});

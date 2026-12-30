import React, { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, radius, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { Button } from "../../components/Button";
import { ProgressBar } from "../../components/ProgressBar";

function toVisitDateValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}T12:00:00.000Z`;
}

export default function Step3Date({ navigation, route }: any) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { visitData = {} } = route.params || {};
  const [selectedDate, setSelectedDate] = useState(
    visitData.visitDate && !Number.isNaN(new Date(visitData.visitDate).getTime())
      ? new Date(visitData.visitDate)
      : new Date()
  );

  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const daysInMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0).getDate();
  const firstDayOfWeek = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1).getDay();

  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const blanks = Array.from({ length: firstDayOfWeek }, (_, i) => i);

  const isCurrentMonth =
    selectedDate.getMonth() === today.getMonth() &&
    selectedDate.getFullYear() === today.getFullYear();

  const isToday = (day: number) => isCurrentMonth && day === today.getDate();
  const isSelected = (day: number) => day === selectedDate.getDate();
  const isFutureDay = (day: number) =>
    new Date(selectedDate.getFullYear(), selectedDate.getMonth(), day).getTime() > todayStart.getTime();

  const selectDay = (day: number) => {
    const candidate = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), day);
    if (candidate.getTime() > todayStart.getTime()) return;
    setSelectedDate(candidate);
  };

  const goToToday = () => setSelectedDate(new Date());

  const handleNext = () => {
    if (selectedDate.getTime() > todayStart.getTime()) return;
    navigation.navigate("Step4", {
      visitData: { ...visitData, visitDate: toVisitDateValue(selectedDate) },
    });
  };

  const monthName = selectedDate.toLocaleString("default", { month: "long", year: "numeric" });

  const canGoNext =
    selectedDate.getFullYear() < today.getFullYear() ||
    (selectedDate.getFullYear() === today.getFullYear() && selectedDate.getMonth() < today.getMonth());
  const canGoPrev =
    selectedDate.getFullYear() > 1900 || selectedDate.getMonth() > 0;

  const moveMonth = (delta: -1 | 1) => {
    if ((delta > 0 && !canGoNext) || (delta < 0 && !canGoPrev)) return;
    const targetYear = selectedDate.getFullYear();
    const targetMonth = selectedDate.getMonth() + delta;
    const firstOfTarget = new Date(targetYear, targetMonth, 1);
    const maxDay = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
    let day = Math.min(selectedDate.getDate(), maxDay);
    const targetIsCurrentMonth =
      firstOfTarget.getFullYear() === today.getFullYear() &&
      firstOfTarget.getMonth() === today.getMonth();
    if (targetIsCurrentMonth) day = Math.min(day, today.getDate());
    setSelectedDate(new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), Math.max(1, day)));
  };

  const prevMonth = () => moveMonth(-1);
  const nextMonth = () => moveMonth(1);

  return (
    <View style={styles.container}>
      <ProgressBar current={3} total={5} />
      <Text style={styles.title}>When was the visit?</Text>

      <TouchableOpacity
        style={[styles.todayChip, isToday(selectedDate.getDate()) && isCurrentMonth && styles.todayChipActive]}
        onPress={goToToday}
        accessibilityRole="button"
        accessibilityLabel="Select today's date"
      >
        <Text style={styles.todayText}>Today</Text>
      </TouchableOpacity>

      <View style={styles.calendar}>
        <View style={styles.monthNav}>
          <TouchableOpacity
            onPress={prevMonth}
            disabled={!canGoPrev}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            hitSlop={8}
          >
            <Ionicons
              name="chevron-back"
              size={22}
              color={canGoPrev ? colors.primary : colors.border}
            />
          </TouchableOpacity>
          <Text style={styles.monthName}>{monthName}</Text>
          <TouchableOpacity
            onPress={nextMonth}
            disabled={!canGoNext}
            accessibilityRole="button"
            accessibilityLabel="Next month"
            hitSlop={8}
          >
            <Ionicons
              name="chevron-forward"
              size={22}
              color={canGoNext ? colors.primary : colors.border}
            />
          </TouchableOpacity>
        </View>

        <View style={styles.weekdays}>
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
            <Text key={i} style={styles.weekday}>{d}</Text>
          ))}
        </View>

        <View style={styles.daysGrid}>
          {blanks.map((b) => (
            <View key={`blank-${b}`} style={styles.dayCell} />
          ))}
          {days.map((day) => {
            const future = isFutureDay(day);
            return (
              <TouchableOpacity
                key={day}
                style={[
                  styles.dayCell,
                  isSelected(day) && styles.daySelected,
                  isToday(day) && !isSelected(day) && styles.dayToday,
                ]}
                onPress={() => selectDay(day)}
                disabled={future}
                accessibilityRole="button"
                accessibilityLabel={`${monthName} ${day}${isToday(day) ? ", today" : ""}`}
                accessibilityState={{ selected: isSelected(day), disabled: future }}
              >
                <Text
                  style={[
                    styles.dayText,
                    isSelected(day) && styles.dayTextSelected,
                    isToday(day) && !isSelected(day) && styles.dayTextToday,
                    future && styles.dayTextDisabled,
                  ]}
                >
                  {day}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <Text style={styles.selectedDate}>
        {selectedDate.toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        })}
      </Text>

      <View style={styles.footer}>
        <Button title="Back" onPress={() => navigation.goBack()} variant="ghost" />
        <Button title="Next" onPress={handleNext} />
      </View>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, padding: spacing.md },
  title: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.md },
  todayChip: {
    alignSelf: "flex-start", backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full,
    marginBottom: spacing.md,
  },
  todayText: { ...typography.bodyMedium, color: colors.primary },
  calendar: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  monthNav: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.md },
  monthName: { ...typography.bodyMedium, color: colors.textPrimary },
  weekdays: { flexDirection: "row", marginBottom: spacing.sm },
  weekday: { flex: 1, textAlign: "center", ...typography.caption, color: colors.textSecondary, fontWeight: "600" },
  daysGrid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: { width: "14.28%", aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  daySelected: { backgroundColor: colors.primary, borderRadius: 20 },
  dayToday: { borderWidth: 1, borderColor: colors.primary, borderRadius: 20 },
  dayText: { ...typography.body, color: colors.textPrimary },
  dayTextSelected: { color: colors.textInverse, fontWeight: "600" },
  dayTextToday: { color: colors.primary },
  dayTextDisabled: { color: colors.border },
  selectedDate: { ...typography.bodyMedium, color: colors.primary, textAlign: "center", marginTop: spacing.md },
  todayChipActive: { opacity: 0.65 },
  footer: { marginTop: "auto", gap: spacing.sm },
});

import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, radius, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { apiClient, getApiErrorMessage } from "../../api/client";
import { Button } from "../../components/Button";
import { ProgressBar } from "../../components/ProgressBar";

export default function Step2Doctor({ navigation, route }: any) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { visitData = {} } = route.params || {};
  const [doctors, setDoctors] = useState<string[]>([]);
  const [selected, setSelected] = useState(visitData.doctorName || "");
  const [customDoctor, setCustomDoctor] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadDoctors = async () => {
    if (!visitData.hospitalId) {
      setDoctors([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiClient.get(`/api/hospitals/${visitData.hospitalId}/doctors`);
      const list = Array.isArray(res.data)
        ? res.data.filter((name: unknown): name is string => typeof name === "string" && name.trim().length > 0)
        : [];
      if (!Array.isArray(res.data)) throw new Error("Invalid doctors response");
      setDoctors(list);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, "Could not load previous doctors."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDoctors();
  }, [visitData.hospitalId]);

  const query = search.trim().toLowerCase();
  const filtered = doctors.filter((d) => d.toLowerCase().includes(query));

  const displayDoctor = selected || customDoctor;

  const handleNext = (doctorName = displayDoctor) => {
    navigation.navigate("Step3", {
      visitData: { ...visitData, doctorName: doctorName.trim() },
    });
  };

  return (
    <View style={styles.container}>
      <ProgressBar current={2} total={5} />
      <Text style={styles.title}>Which doctor did you see?</Text>
      <Text style={styles.optional}>(optional)</Text>

      <View style={styles.searchRow}>
        <Ionicons name="person-outline" size={20} color={colors.textSecondary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Type doctor name..."
          placeholderTextColor={colors.textSecondary}
          value={selected ? selected : customDoctor}
          onChangeText={(text) => {
            setSelected("");
            setCustomDoctor(text);
            setSearch(text);
          }}
          maxLength={120}
          autoCorrect={false}
          returnKeyType="done"
          accessibilityLabel="Doctor name"
        />
        {(selected || customDoctor) ? (
          <TouchableOpacity
            onPress={() => { setSelected(""); setCustomDoctor(""); setSearch(""); }}
            accessibilityRole="button"
            accessibilityLabel="Clear doctor name"
            hitSlop={8}
          >
            <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.stateContainer}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Loading previous doctors…</Text>
        </View>
      ) : loadError ? (
        <View style={styles.inlineError}>
          <Text style={styles.inlineErrorText}>{loadError}</Text>
          <TouchableOpacity
            onPress={() => void loadDoctors()}
            accessibilityRole="button"
            accessibilityLabel="Retry loading doctors"
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {filtered.length > 0 && (
            <Text style={styles.sectionTitle}>Previously visited doctors:</Text>
          )}
          <FlatList
            data={filtered}
            keyExtractor={(item) => item}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                {query
                  ? "No matching previous doctor. You can still continue with the name you typed."
                  : "No previous doctors at this hospital. Enter a name above or skip."}
              </Text>
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[styles.chip, selected === item && styles.chipSelected]}
                onPress={() => {
                  if (selected === item) {
                    setSelected("");
                  } else {
                    setSelected(item);
                    setCustomDoctor("");
                    setSearch(item);
                  }
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: selected === item }}
                accessibilityLabel={`Select ${item}`}
              >
                <Ionicons
                  name={selected === item ? "checkmark-circle" : "person-outline"}
                  size={18}
                  color={selected === item ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.chipText, selected === item && styles.chipTextSelected]}>
                  {item}
                </Text>
              </TouchableOpacity>
            )}
          />
        </>
      )}

      <View style={styles.footer}>
        <Button title="Skip" onPress={() => handleNext("")} variant="ghost" />
        <Button title="Next" onPress={() => handleNext()} disabled={!displayDoctor.trim()} />
      </View>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, padding: spacing.md },
  title: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.xs },
  optional: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.lg },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    marginLeft: spacing.sm,
    fontSize: 16,
    color: colors.textPrimary,
  },
  sectionTitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  list: { paddingBottom: spacing.md, flexGrow: 1 },
  stateContainer: {
    flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  stateText: { ...typography.caption, color: colors.textSecondary, textAlign: "center" },
  inlineError: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: colors.statusErrorBg, borderRadius: radius.sm,
    padding: spacing.sm, marginBottom: spacing.md,
  },
  inlineErrorText: { ...typography.caption, color: colors.statusError, flex: 1 },
  retryText: { ...typography.caption, color: colors.statusError, fontWeight: "700" },
  emptyText: {
    ...typography.body, color: colors.textSecondary, textAlign: "center",
    paddingVertical: spacing.lg, paddingHorizontal: spacing.md,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  chipSelected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  chipText: { ...typography.body, color: colors.textPrimary },
  chipTextSelected: { color: colors.primary, fontWeight: "600" },
  footer: { marginTop: "auto", gap: spacing.sm },
});

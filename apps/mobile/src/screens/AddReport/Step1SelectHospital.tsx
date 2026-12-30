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
import { Input } from "../../components/Input";

interface Hospital {
  _id: string;
  name: string;
  location: string;
  type: string;
}

export default function Step1SelectHospital({ navigation, route }: any) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { visitData } = route.params || {};
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [selectedId, setSelectedId] = useState(visitData?.hospitalId || null);
  const [search, setSearch] = useState("");
  const [showAddNew, setShowAddNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const fetchHospitals = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiClient.get("/api/hospitals");
      if (!Array.isArray(res.data)) throw new Error("Invalid hospital list");
      setHospitals(res.data);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, "Could not load hospitals."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchHospitals();
  }, []);

  const addNewHospital = async () => {
    const name = newName.trim();
    const location = newLocation.trim();
    if (!name) {
      setAddError("Hospital name is required.");
      return;
    }
    if (name.length > 120 || location.length > 200) {
      setAddError("Hospital name or location is too long.");
      return;
    }
    if (adding) return;
    setAdding(true);
    setAddError(null);
    try {
      const res = await apiClient.post("/api/hospitals", {
        name,
        location,
      });
      const created = res.data as Hospital;
      if (!created?._id) throw new Error("Invalid hospital response");
      setHospitals((prev) => [created, ...prev]);
      setSelectedId(created._id);
      setShowAddNew(false);
      setNewName("");
      setNewLocation("");
    } catch (err) {
      setAddError(getApiErrorMessage(err, "Failed to add hospital"));
    } finally {
      setAdding(false);
    }
  };

  const query = search.trim().toLowerCase();
  const filtered = hospitals.filter(
    (h) =>
      (h.name || "").toLowerCase().includes(query) ||
      (h.location || "").toLowerCase().includes(query)
  );

  const selectedHospital = hospitals.find((h) => h._id === selectedId);

  const handleNext = () => {
    if (!selectedId || !selectedHospital) return;
    navigation.navigate("Step2", {
      visitData: {
        ...visitData,
        hospitalId: selectedId,
        hospitalName: selectedHospital.name,
      },
    });
  };

  return (
    <View style={styles.container}>
      <ProgressBar current={1} total={5} />
      <Text style={styles.title}>Which hospital or clinic?</Text>

      <View style={styles.searchRow}>
        <Ionicons name="search" size={20} color={colors.textSecondary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search hospitals..."
          placeholderTextColor={colors.textSecondary}
          value={search}
          onChangeText={setSearch}
          maxLength={100}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel="Search hospitals"
        />
      </View>

      {loading ? (
        <View style={styles.stateContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.stateText}>Loading hospitals…</Text>
        </View>
      ) : loadError ? (
        <View style={styles.stateContainer}>
          <Ionicons name="cloud-offline-outline" size={40} color={colors.statusError} />
          <Text style={styles.stateText}>{loadError}</Text>
          <Button title="Retry" onPress={() => void fetchHospitals()} style={styles.retryButton} />
        </View>
      ) : (
      <FlatList
        data={filtered}
        keyExtractor={(item) => item._id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyList}>
            <Ionicons name="business-outline" size={32} color={colors.textSecondary} />
            <Text style={styles.emptyListText}>
              {query ? `No hospitals match "${search.trim()}"` : "No hospitals yet. Add one below."}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[
              styles.hospitalRow,
              selectedId === item._id && styles.hospitalRowSelected,
            ]}
            onPress={() => setSelectedId(item._id)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: selectedId === item._id }}
            accessibilityLabel={`Select ${item.name}${item.location ? `, ${item.location}` : ""}`}
          >
            <View style={styles.hospitalIcon}>
              <Ionicons name="business-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.hospitalInfo}>
              <Text style={styles.hospitalName}>{item.name}</Text>
              {item.location ? (
                <Text style={styles.hospitalLocation}>{item.location}</Text>
              ) : null}
            </View>
            {selectedId === item._id && (
              <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
            )}
          </TouchableOpacity>
        )}
        ListFooterComponent={
          showAddNew ? (
            <View style={styles.addNewForm}>
              {addError && (
                <View style={styles.inlineError}>
                  <Ionicons name="alert-circle-outline" size={16} color={colors.statusError} />
                  <Text style={styles.inlineErrorText}>{addError}</Text>
                </View>
              )}
              <Input
                label="Hospital Name"
                placeholder="Enter name"
                value={newName}
                onChangeText={(text) => {
                  setNewName(text);
                  if (addError) setAddError(null);
                }}
                maxLength={120}
                editable={!adding}
                autoCapitalize="words"
              />
              <Input
                label="Location (optional)"
                placeholder="City or address"
                value={newLocation}
                onChangeText={setNewLocation}
                maxLength={200}
                editable={!adding}
              />
              <View style={styles.addNewButtons}>
                <Button
                  title={adding ? "Adding..." : "Add"}
                  onPress={() => void addNewHospital()}
                  loading={adding}
                  disabled={adding || !newName.trim()}
                  style={styles.addBtn}
                />
                <Button
                  title="Cancel"
                  onPress={() => {
                    if (adding) return;
                    setShowAddNew(false);
                    setAddError(null);
                    setNewName("");
                    setNewLocation("");
                  }}
                  disabled={adding}
                  variant="ghost"
                  style={styles.cancelBtn}
                />
              </View>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.addRow}
              onPress={() => {
                setShowAddNew(true);
                setAddError(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Add a new hospital or clinic"
            >
              <Ionicons name="add-circle-outline" size={22} color={colors.primary} />
              <Text style={styles.addText}>Add a new hospital or clinic</Text>
            </TouchableOpacity>
          )
        }
      />
      )}

      <Button
        title="Next"
        onPress={handleNext}
        disabled={!selectedId || !selectedHospital || loading}
        style={styles.nextButton}
      />
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing.md,
  },
  title: {
    ...typography.heading,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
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
  list: {
    paddingBottom: spacing.md,
  },
  stateContainer: {
    flex: 1, alignItems: "center", justifyContent: "center",
    paddingVertical: spacing.xl, paddingHorizontal: spacing.lg,
  },
  stateText: {
    ...typography.body, color: colors.textSecondary, textAlign: "center",
    marginTop: spacing.sm,
  },
  retryButton: { marginTop: spacing.md, minWidth: 140 },
  emptyList: {
    alignItems: "center", justifyContent: "center", paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg, gap: spacing.sm,
  },
  emptyListText: {
    ...typography.body, color: colors.textSecondary, textAlign: "center",
  },
  inlineError: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    backgroundColor: colors.statusErrorBg, borderRadius: radius.sm,
    padding: spacing.sm, marginBottom: spacing.md,
  },
  inlineErrorText: { ...typography.caption, color: colors.statusError, flex: 1 },
  hospitalRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hospitalRowSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  hospitalIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  hospitalInfo: {
    flex: 1,
  },
  hospitalName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
  },
  hospitalLocation: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.md,
    gap: spacing.sm,
  },
  addText: {
    ...typography.bodyMedium,
    color: colors.primary,
  },
  addNewForm: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  addNewButtons: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  addBtn: {
    flex: 1,
  },
  cancelBtn: {
    flex: 1,
  },
  nextButton: {
    marginTop: "auto",
  },
});

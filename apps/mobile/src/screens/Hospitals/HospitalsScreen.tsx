import React, { useState, useCallback, useRef } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, Alert,
  Modal, TextInput, Pressable, ActivityIndicator, RefreshControl,
} from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, shadow, radius, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { apiClient, getApiErrorMessage } from "../../api/client";
import { EmptyState } from "../../components/EmptyState";
import { ScreenHeader } from "../../components/ScreenHeader";
import { Button } from "../../components/Button";

interface Hospital {
  _id: string;
  name: string;
  location: string;
  type: string;
  visitCount: number;
  lastVisitDate: string;
  isGlobal?: boolean;
}

interface HospitalVisit {
  _id: string;
  doctorName?: string;
  tag?: string;
  status?: "processing" | "ready" | "failed";
  visitDate: string;
  extractedFields?: {
    plainLanguageSummary?: string;
    testResults?: unknown[];
  };
}

const TAG_LABELS: Record<string, string> = {
  consultation: "Consultation",
  lab_test: "Lab Test",
  prescription: "Prescription",
  vaccination: "Vaccination",
  surgery: "Surgery",
  other: "Other",
};

const HOSPITAL_ICONS: Record<string, string> = {
  hospital: "medical-outline",
  clinic: "fitness-outline",
};

export default function HospitalsScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [visitedHospitals, setVisitedHospitals] = useState<Hospital[]>([]);
  const [selectedHospital, setSelectedHospital] = useState<Hospital | null>(null);
  const [hospitalVisits, setHospitalVisits] = useState<HospitalVisit[]>([]);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [visitsError, setVisitsError] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<Hospital | null>(null);
  const [editName, setEditName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);
  const visitsRequestRef = useRef(0);

  const fetchVisitedHospitals = async () => {
    const res = await apiClient.get("/api/hospitals/visited");
    if (!Array.isArray(res.data)) throw new Error("Invalid hospital list");
    setVisitedHospitals(res.data);
  };

  const loadHospitals = async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setLoadError(null);
    try {
      await fetchVisitedHospitals();
      hasLoadedRef.current = true;
    } catch (err) {
      setLoadError(getApiErrorMessage(err, "Could not load your hospitals."));
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      void loadHospitals(!hasLoadedRef.current);
    }, [])
  );

  const refreshHospitals = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await loadHospitals(false);
    setRefreshing(false);
  };

  const confirmDeleteHospital = (hospital: Hospital) => {
    if (deletingId) return;
    Alert.alert(
      "Delete this hospital?",
      `Delete "${hospital.name}"? This only works if the hospital has no reports and cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeletingId(hospital._id);
            try {
              await apiClient.delete(`/api/hospitals/${hospital._id}`);
              setVisitedHospitals((prev) => prev.filter((h) => h._id !== hospital._id));
              await loadHospitals(false);
            } catch (err) {
              Alert.alert("Cannot delete", getApiErrorMessage(err, "Failed to delete hospital"));
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  const openEdit = (hospital: Hospital) => {
    if (editSaving) return;
    setEditTarget(hospital);
    setEditName(hospital.name);
    setEditLocation(hospital.location || "");
    setEditError(null);
  };

  const closeEdit = () => {
    if (editSaving) return;
    setEditTarget(null);
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!editTarget || editSaving) return;
    const name = editName.trim();
    const location = editLocation.trim();
    if (!name) {
      setEditError("Hospital name is required.");
      return;
    }
    if (name.length > 120 || location.length > 200) {
      setEditError("Hospital name or location is too long.");
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      await apiClient.put(`/api/hospitals/${editTarget._id}`, {
        name,
        location,
      });
      setEditTarget(null);
      await loadHospitals(false);
    } catch (err) {
      setEditError(getApiErrorMessage(err, "Failed to update hospital"));
    } finally {
      setEditSaving(false);
    }
  };

  const closeHospitalView = () => {
    visitsRequestRef.current += 1;
    setSelectedHospital(null);
    setHospitalVisits([]);
    setVisitsError(null);
    setVisitsLoading(false);
  };

  const loadHospitalVisits = async (hospital: Hospital) => {
    const requestId = visitsRequestRef.current + 1;
    visitsRequestRef.current = requestId;
    setSelectedHospital(hospital);
    setHospitalVisits([]);
    setVisitsError(null);
    setVisitsLoading(true);
    try {
      const res = await apiClient.get(`/api/hospitals/${hospital._id}/visits`);
      if (visitsRequestRef.current !== requestId) return;
      const visits = res.data?.visits;
      if (!Array.isArray(visits)) throw new Error("Invalid visits response");
      setHospitalVisits(visits);
    } catch (err) {
      if (visitsRequestRef.current !== requestId) return;
      setVisitsError(getApiErrorMessage(err, "Could not load visits for this hospital."));
    } finally {
      if (visitsRequestRef.current === requestId) setVisitsLoading(false);
    }
  };

  const selectHospital = (hospital: Hospital) => {
    void loadHospitalVisits(hospital);
  };

  if (selectedHospital) {
    const groupedByMonth: Record<string, HospitalVisit[]> = {};
    const monthOrder: string[] = [];
    hospitalVisits.forEach((visit) => {
      const date = new Date(visit.visitDate);
      const monthKey = Number.isNaN(date.getTime())
        ? "Unknown date"
        : date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      if (!groupedByMonth[monthKey]) {
        groupedByMonth[monthKey] = [];
        monthOrder.push(monthKey);
      }
      groupedByMonth[monthKey].push(visit);
    });
    const recordCount = visitsLoading ? selectedHospital.visitCount : hospitalVisits.length;

    return (
      <View style={[styles.container, { paddingTop: insets.top + spacing.sm }]}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={closeHospitalView}
            accessibilityRole="button"
            accessibilityLabel="Back to hospitals"
            hitSlop={12}
          >
            <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle} numberOfLines={1}>{selectedHospital.name}</Text>
            {selectedHospital.location ? (
              <Text style={styles.headerSubtitle} numberOfLines={1}>{selectedHospital.location}</Text>
            ) : null}
          </View>
          <View style={styles.headerRight}>
            <Text style={styles.recordsCount}>
              {recordCount} {recordCount === 1 ? "Record" : "Records"}
            </Text>
          </View>
        </View>

        {visitsLoading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.stateText}>Loading visits…</Text>
          </View>
        ) : visitsError ? (
          <View style={styles.stateContainer}>
            <Ionicons name="cloud-offline-outline" size={38} color={colors.statusError} />
            <Text style={styles.stateText}>{visitsError}</Text>
            <Button
              title="Retry"
              onPress={() => loadHospitalVisits(selectedHospital)}
              style={styles.stateButton}
            />
          </View>
        ) : hospitalVisits.length === 0 ? (
          <EmptyState
            icon="document-text-outline"
            title="No visits at this hospital"
            message="Add a report from this hospital to see it here"
          />
        ) : (
          <FlatList
            data={monthOrder}
            keyExtractor={(month) => month}
            contentContainerStyle={styles.list}
            renderItem={({ item: month }) => (
              <View style={styles.monthSection}>
                <Text style={styles.monthHeader}>{month}</Text>
                {groupedByMonth[month].map((item) => {
                  const status = item.status || "ready";
                  const statusConfig =
                    status === "processing"
                      ? {
                          label: "Processing",
                          icon: "hourglass-outline" as const,
                          color: colors.statusProcessing,
                          bg: colors.statusProcessingBg,
                        }
                      : status === "failed"
                        ? {
                            label: "Processing failed",
                            icon: "alert-circle-outline" as const,
                            color: colors.statusError,
                            bg: colors.statusErrorBg,
                          }
                        : {
                            label: "Completed",
                            icon: "checkmark-circle-outline" as const,
                            color: colors.statusReady,
                            bg: colors.statusReadyBg,
                          };
                  const visitDate = new Date(item.visitDate);
                  const dateLabel = Number.isNaN(visitDate.getTime())
                    ? "Unknown date"
                    : `${visitDate.toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })} · ${visitDate.toLocaleTimeString("en-US", {
                        hour: "numeric",
                        minute: "2-digit",
                      })}`;
                  const resultCount = Array.isArray(item.extractedFields?.testResults)
                    ? item.extractedFields?.testResults?.length || 0
                    : 0;
                  return (
                    <TouchableOpacity
                      key={item._id}
                      style={[styles.visitCard, shadow.sm]}
                      onPress={() => navigation.navigate("VisitDetail", { visitId: item._id })}
                      accessibilityRole="button"
                      accessibilityLabel={`Open report from ${item.doctorName || "unknown provider"} on ${dateLabel}`}
                    >
                      <View style={styles.visitIconContainer}>
                        <Ionicons name="medical-outline" size={20} color={colors.textInverse} />
                      </View>
                      <View style={styles.visitContent}>
                        <Text style={styles.visitDoctorName}>{item.doctorName || "Unknown Provider"}</Text>
                        <Text style={styles.visitTag}>
                          {TAG_LABELS[item.tag || ""] || item.tag || "Other"}
                        </Text>
                        <View style={styles.visitDateBadge}>
                          <Ionicons name="calendar-outline" size={12} color={colors.textSecondary} />
                          <Text style={styles.visitDateText}>{dateLabel}</Text>
                        </View>
                        {item.extractedFields?.plainLanguageSummary && (
                          <Text style={styles.visitDescription} numberOfLines={2}>
                            {item.extractedFields.plainLanguageSummary}
                          </Text>
                        )}
                        <View style={styles.chipRow}>
                          <View style={[styles.chip, { backgroundColor: statusConfig.bg }]}>
                            <Ionicons name={statusConfig.icon} size={14} color={statusConfig.color} />
                            <Text style={[styles.chipText, { color: statusConfig.color }]}>
                              {statusConfig.label}
                            </Text>
                          </View>
                          {resultCount > 0 && (
                            <View style={[styles.chip, styles.chipNotes]}>
                              <Ionicons name="document-text-outline" size={14} color={colors.primary} />
                              <Text style={[styles.chipText, { color: colors.primary }]}>
                                {resultCount} {resultCount === 1 ? "Result" : "Results"}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          />
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenHeader title="My Hospitals" />

      <TouchableOpacity
        style={[styles.findProviderCard, shadow.sm]}
        onPress={() => navigation.navigate("AddReport")}
        accessibilityRole="button"
        accessibilityLabel="Add a new report"
      >
        <View style={styles.findProviderContent}>
          <Text style={styles.findProviderTitle}>Add a Report</Text>
          <Text style={styles.findProviderDesc}>Record a new visit and its documents.</Text>
        </View>
        <View style={styles.findProviderIcon}>
          <Ionicons name="add" size={26} color={colors.textInverse} />
        </View>
      </TouchableOpacity>

      {loading ? (
        <View style={styles.stateContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.stateText}>Loading your hospitals…</Text>
        </View>
      ) : loadError && visitedHospitals.length === 0 ? (
        <View style={styles.stateContainer}>
          <Ionicons name="cloud-offline-outline" size={40} color={colors.statusError} />
          <Text style={styles.stateText}>{loadError}</Text>
          <Button
            title="Retry"
            onPress={() => void loadHospitals(true)}
            style={styles.stateButton}
          />
        </View>
      ) : (
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refreshHospitals}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {loadError && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{loadError}</Text>
            <TouchableOpacity
              onPress={() => void loadHospitals(false)}
              accessibilityRole="button"
              accessibilityLabel="Retry loading hospitals"
            >
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}
        {visitedHospitals.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIcon}>
              <Ionicons name="business-outline" size={48} color={colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>No hospitals yet</Text>
            <Text style={styles.emptyMessage}>
              Your visited hospitals will appear here once you add your first report
            </Text>
            <TouchableOpacity
              style={[styles.addButton, shadow.sm]}
              onPress={() => navigation.navigate("AddReport")}
              accessibilityRole="button"
              accessibilityLabel="Add your first report"
            >
              <Ionicons name="add-circle-outline" size={20} color={colors.textInverse} />
              <Text style={styles.addButtonText}>Add Your First Report</Text>
            </TouchableOpacity>
          </View>
        ) : (
          visitedHospitals.map((item) => {
            const icon = HOSPITAL_ICONS[item.type] || "business-outline";
            const isOwned = !item.isGlobal;
            const isDeleting = deletingId === item._id;
            return (
              <View key={item._id} style={[styles.card, shadow.sm]}>
                <TouchableOpacity
                  style={styles.cardMain}
                  activeOpacity={0.7}
                  onPress={() => selectHospital(item)}
                  disabled={isDeleting}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${item.name}, ${item.visitCount || 0} reports`}
                >
                  <View style={styles.cardIcon}>
                    <Ionicons name={icon as any} size={24} color={colors.primary} />
                  </View>
                  <View style={styles.cardContent}>
                    <Text style={styles.cardName}>{item.name}</Text>
                    <Text style={styles.cardMeta}>
                      {`${item.visitCount || 0} Record${item.visitCount === 1 ? "" : "s"} Stored`}
                    </Text>
                    {item.location ? (
                      <Text style={styles.cardMeta} numberOfLines={1}>{item.location}</Text>
                    ) : null}
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
                {isOwned && (
                  <TouchableOpacity
                    style={styles.cardMenu}
                    disabled={isDeleting}
                    onPress={() => {
                      Alert.alert(item.name, "Choose an action", [
                        { text: "Edit", onPress: () => openEdit(item) },
                        { text: "Delete", style: "destructive", onPress: () => confirmDeleteHospital(item) },
                        { text: "Cancel", style: "cancel" },
                      ]);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Manage ${item.name}`}
                  >
                    {isDeleting ? (
                      <ActivityIndicator size="small" color={colors.textSecondary} />
                    ) : (
                      <Ionicons name="ellipsis-vertical" size={20} color={colors.textSecondary} />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
      )}

      <Modal
        visible={!!editTarget}
        transparent
        animationType="fade"
        onRequestClose={closeEdit}
      >
        <Pressable style={styles.modalOverlay} onPress={closeEdit}>
          <Pressable style={[styles.modalContent, shadow.lg]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Ionicons name="business-outline" size={22} color={colors.primary} />
              <Text style={styles.modalTitle}>Edit Hospital</Text>
            </View>
            {editError && (
              <View style={styles.modalError}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.statusError} />
                <Text style={styles.modalErrorText}>{editError}</Text>
              </View>
            )}
            <Text style={styles.modalLabel}>Name</Text>
            <TextInput
              style={styles.input}
              value={editName}
              onChangeText={setEditName}
              placeholder="Hospital name"
              placeholderTextColor={colors.textSecondary}
              maxLength={120}
              editable={!editSaving}
            />
            <Text style={styles.modalLabel}>Location</Text>
            <TextInput
              style={styles.input}
              value={editLocation}
              onChangeText={setEditLocation}
              placeholder="Area, City"
              placeholderTextColor={colors.textSecondary}
              maxLength={200}
              editable={!editSaving}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalCancel, editSaving && styles.modalSaveDisabled]}
                onPress={closeEdit}
                disabled={editSaving}
                accessibilityRole="button"
                accessibilityLabel="Cancel editing hospital"
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtn,
                  styles.modalSave,
                  (!editName.trim() || editSaving) && styles.modalSaveDisabled,
                ]}
                onPress={() => void saveEdit()}
                disabled={!editName.trim() || editSaving}
                accessibilityRole="button"
                accessibilityLabel="Save hospital changes"
              >
                {editSaving ? (
                  <ActivityIndicator color={colors.textInverse} size="small" />
                ) : (
                  <Text style={styles.modalSaveText}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, padding: spacing.md },
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.md,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  headerCenter: { flex: 1, marginHorizontal: spacing.md },
  headerRight: {},
  headerTitle: { ...typography.heading, color: colors.textPrimary },
  headerSubtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  title: { ...typography.heading, color: colors.textPrimary },
  recordsCount: { ...typography.label, color: colors.primary },
  bellButton: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border,
  },
  findProviderCard: {
    flexDirection: "row", alignItems: "center", backgroundColor: colors.surface,
    borderRadius: radius.card, padding: spacing.md, marginBottom: spacing.md,
    borderWidth: 1, borderColor: colors.border,
  },
  findProviderContent: { flex: 1 },
  findProviderTitle: { ...typography.subheading, color: colors.textPrimary },
  findProviderDesc: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  findProviderIcon: {
    width: 48, height: 48, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: "center", justifyContent: "center",
  },
  scrollContent: { paddingBottom: spacing.xxl },
  stateContainer: {
    flex: 1, alignItems: "center", justifyContent: "center",
    paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg,
  },
  stateText: {
    ...typography.body, color: colors.textSecondary, textAlign: "center",
    marginTop: spacing.sm,
  },
  stateButton: { marginTop: spacing.md, minWidth: 140 },
  errorBanner: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: colors.statusErrorBg, borderRadius: radius.sm,
    padding: spacing.sm, marginBottom: spacing.md,
  },
  errorBannerText: { ...typography.caption, color: colors.statusError, flex: 1 },
  retryText: { ...typography.caption, color: colors.statusError, fontWeight: "700" },
  list: { paddingBottom: spacing.xl },
  card: {
    flexDirection: "row", alignItems: "center", backgroundColor: colors.surface,
    borderRadius: radius.card, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border,
  },
  cardIcon: {
    width: 48, height: 48, borderRadius: 12, backgroundColor: colors.primaryLight,
    alignItems: "center", justifyContent: "center", marginRight: spacing.md,
  },
  cardContent: { flex: 1 },
  cardName: { ...typography.bodyMedium, color: colors.textPrimary },
  cardMeta: {
    ...typography.caption, color: colors.textSecondary, marginTop: 4,
    flexDirection: "row", alignItems: "center",
  },
  metaDot: { width: 6, height: 6, borderRadius: 3, marginRight: 4 },
  monthSection: { marginBottom: spacing.md },
  monthHeader: {
    ...typography.label, color: colors.textSecondary, textTransform: "uppercase",
    letterSpacing: 0.5, marginBottom: spacing.sm, paddingHorizontal: spacing.xs,
  },
  visitCard: {
    flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.card,
    padding: spacing.md, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.border,
  },
  visitIconContainer: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary,
    alignItems: "center", justifyContent: "center", marginRight: spacing.md,
  },
  visitContent: { flex: 1 },
  visitDoctorName: { ...typography.bodyMedium, color: colors.textPrimary, fontWeight: "600" },
  visitTag: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  visitDateBadge: {
    flexDirection: "row", alignItems: "center", gap: 4, marginTop: spacing.xs,
    backgroundColor: colors.divider, paddingHorizontal: spacing.sm, paddingVertical: 3,
    borderRadius: radius.full, alignSelf: "flex-start",
  },
  visitDateText: { ...typography.caption, color: colors.textSecondary, fontSize: 11 },
  visitDescription: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.sm },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.full,
  },
  chipCompleted: { backgroundColor: colors.statusReadyBg },
  chipNotes: { backgroundColor: colors.primaryLight },
  chipText: { ...typography.caption, fontWeight: "500" },
  statusBadge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.full,
  },
  statusReady: { backgroundColor: colors.statusReadyBg },
  statusProcessing: { backgroundColor: colors.statusProcessingBg },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  dotReady: { backgroundColor: colors.statusReady },
  dotProcessing: { backgroundColor: colors.statusProcessing },
  statusText: { ...typography.caption, fontWeight: "600" },
  textReady: { color: colors.statusReady },
  textProcessing: { color: colors.statusProcessing },
  emptyContainer: {
    alignItems: "center", justifyContent: "center", paddingTop: spacing.xxl * 2,
  },
  emptyIcon: {
    width: 96, height: 96, borderRadius: 48, backgroundColor: colors.primaryLight,
    alignItems: "center", justifyContent: "center", marginBottom: spacing.lg,
  },
  emptyTitle: { ...typography.subheading, color: colors.textPrimary, marginBottom: spacing.sm },
  emptyMessage: {
    ...typography.body, color: colors.textSecondary, textAlign: "center",
    marginBottom: spacing.lg, paddingHorizontal: spacing.xl,
  },
  addButton: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm,
    backgroundColor: colors.primary, borderRadius: radius.card, padding: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  addButtonText: { ...typography.button, color: colors.textInverse },
  cardMain: {
    flex: 1, flexDirection: "row", alignItems: "center",
    padding: spacing.md,
  },
  cardMenu: {
    paddingHorizontal: spacing.xs, paddingVertical: spacing.sm,
    alignItems: "center", justifyContent: "center",
  },
  modalOverlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.4)",
    alignItems: "center", justifyContent: "center", padding: spacing.lg,
  },
  modalContent: {
    width: "100%", maxWidth: 420, backgroundColor: colors.surface,
    borderRadius: radius.card, padding: spacing.lg,
  },
  modalHeader: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.lg,
  },
  modalTitle: { ...typography.subheading, color: colors.textPrimary },
  modalError: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    backgroundColor: colors.statusErrorBg, borderRadius: radius.sm,
    padding: spacing.sm, marginBottom: spacing.md,
  },
  modalErrorText: { ...typography.caption, color: colors.statusError, flex: 1 },
  modalLabel: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    padding: spacing.md, fontSize: 16, color: colors.textPrimary,
    backgroundColor: colors.background, marginBottom: spacing.md,
  },
  modalActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  modalBtn: {
    flex: 1, paddingVertical: spacing.md, borderRadius: radius.sm,
    alignItems: "center", justifyContent: "center",
  },
  modalCancel: { backgroundColor: colors.divider },
  modalCancelText: { ...typography.button, color: colors.textPrimary },
  modalSave: { backgroundColor: colors.primary },
  modalSaveDisabled: { opacity: 0.6 },
  modalSaveText: { ...typography.button, color: colors.textInverse },
});

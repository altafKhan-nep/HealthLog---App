import React, { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, radius, shadow, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { apiClient, getApiErrorMessage } from "../../api/client";
import { Button } from "../../components/Button";
import { ProgressBar } from "../../components/ProgressBar";

const TAGS = [
  { key: "consultation", label: "Consultation", icon: "chatbubble-ellipses-outline" as const },
  { key: "lab_test", label: "Lab Test", icon: "flask-outline" as const },
  { key: "prescription", label: "Prescription", icon: "medkit-outline" as const },
  { key: "vaccination", label: "Vaccination", icon: "shield-checkmark-outline" as const },
  { key: "surgery", label: "Surgery", icon: "medical-outline" as const },
  { key: "other", label: "Other", icon: "ellipsis-horizontal-outline" as const },
];

interface FileItem {
  id: string;
  uri: string;
  base64: string | null;
  mimeType?: string;
  name: string | null;
  type: "image" | "pdf";
  size: number;
}

export default function Step5Confirm({ navigation, route }: any) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { visitData = {} } = route.params || {};
  const [saving, setSaving] = useState(false);
  const [savedVisitId, setSavedVisitId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string>(visitData.tag || "other");
  const files: FileItem[] = Array.isArray(visitData.files) ? visitData.files : [];

  const openReport = (visitId: string) => {
    navigation.navigate("VisitDetail", { visitId });
  };

  const handleSave = async () => {
    if (saving || savedVisitId) return;
    if (!visitData.hospitalId) {
      Alert.alert("Missing hospital", "Go back and select a hospital before saving.");
      return;
    }
    if (!visitData.visitDate || Number.isNaN(new Date(visitData.visitDate).getTime())) {
      Alert.alert("Missing date", "Go back and select the visit date before saving.");
      return;
    }
    if (files.some((file) => !file.base64)) {
      Alert.alert(
        "Missing file data",
        "One or more files could not be read. Go back, remove those files, and add them again."
      );
      return;
    }

    setSaving(true);
    setSaveError(null);
    let visitId: string | null = null;
    try {
      const visitRes = await apiClient.post("/api/visits", {
        hospitalId: visitData.hospitalId,
        doctorName: (visitData.doctorName || "").trim(),
        visitDate: visitData.visitDate,
        reason: typeof visitData.reason === "string" ? visitData.reason.trim() : "",
        tag: selectedTag,
      });

      visitId = visitRes.data?._id;
      if (!visitId) throw new Error("The server did not return a saved report id.");

      let rejected: string[] = [];
      if (files.length > 0) {
        const batchFiles = files.map((file) => ({
          imageBase64: file.base64,
          mimeType:
            file.type === "pdf"
              ? "application/pdf"
              : file.mimeType || "image/jpeg",
          name: file.name || undefined,
          size: file.size || undefined,
        }));
        const batchRes = await apiClient.post(`/api/visits/${visitId}/attachments/batch`, {
          files: batchFiles,
        });
        if (Array.isArray(batchRes.data?.rejected)) {
          rejected = batchRes.data.rejected.filter((item: unknown): item is string => typeof item === "string");
        }
      }

      const savedId = visitId;
      Alert.alert(
        "Report Saved",
        rejected.length > 0
          ? `Your report was saved, but ${rejected.length} file${rejected.length === 1 ? "" : "s"} could not be uploaded. ${rejected.slice(0, 2).join(" ")}`
          : files.length > 0
            ? "Your report and files were saved. Processing may take a few moments."
            : "Your report was saved.",
        [
          {
            text: "View Report",
            onPress: () => openReport(savedId),
          },
        ],
        { cancelable: false }
      );
    } catch (err) {
      const message = getApiErrorMessage(err, "Failed to save report");
      if (visitId) {
        // The report was created but its files could not be uploaded. Try to
        // remove the incomplete report so the user can retry without duplicates.
        let removed = false;
        try {
          await apiClient.delete(`/api/visits/${visitId}`);
          removed = true;
        } catch {
          removed = false;
        }
        if (!removed) {
          setSavedVisitId(visitId);
          setSaveError(message);
          return;
        }
      }
      Alert.alert("Could not save report", message);
    } finally {
      setSaving(false);
    }
  };

  if (savedVisitId) {
    return (
      <View style={styles.container}>
        <ProgressBar current={5} total={5} />
        <View style={styles.savedState}>
          <Ionicons name="checkmark-circle" size={56} color={colors.statusReady} />
          <Text style={styles.savedTitle}>Report saved without files</Text>
          <Text style={styles.savedMessage}>
            Your visit details were saved, but the files could not be uploaded.{" "}
            {saveError ? `(${saveError})` : ""}
          </Text>
          <Button
            title="View Report"
            onPress={() => openReport(savedVisitId)}
            style={styles.savedButton}
          />
        </View>
      </View>
    );
  }

  const dateValue = visitData.visitDate ? new Date(visitData.visitDate) : null;
  const dateLabel =
    dateValue && !Number.isNaN(dateValue.getTime())
      ? dateValue.toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : "Not selected";
  const imageCount = files.filter((file) => file.type === "image").length;
  const pdfCount = files.filter((file) => file.type === "pdf").length;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <ProgressBar current={5} total={5} />
      <Text style={styles.title}>Review and save</Text>

      <View style={[styles.card, shadow.sm]}>
        <View style={styles.row}>
          <Ionicons name="business-outline" size={20} color={colors.primary} />
          <View style={styles.rowContent}>
            <Text style={styles.rowLabel}>Hospital</Text>
            <Text style={styles.rowValue}>{visitData.hospitalName || "Not selected"}</Text>
          </View>
        </View>
        <View style={styles.divider} />
        <View style={styles.row}>
          <Ionicons name="person-outline" size={20} color={colors.primary} />
          <View style={styles.rowContent}>
            <Text style={styles.rowLabel}>Doctor</Text>
            <Text style={styles.rowValue}>{visitData.doctorName || "Not specified"}</Text>
          </View>
        </View>
        <View style={styles.divider} />
        <View style={styles.row}>
          <Ionicons name="calendar-outline" size={20} color={colors.primary} />
          <View style={styles.rowContent}>
            <Text style={styles.rowLabel}>Date</Text>
            <Text style={styles.rowValue}>{dateLabel}</Text>
          </View>
        </View>
        <View style={styles.divider} />
        <View style={styles.row}>
          <Ionicons name="attach-outline" size={20} color={colors.primary} />
          <View style={styles.rowContent}>
            <Text style={styles.rowLabel}>Files</Text>
            <Text style={styles.rowValue}>
              {files.length > 0
                ? `${files.length} file${files.length === 1 ? "" : "s"} (${imageCount} photo${imageCount === 1 ? "" : "s"}, ${pdfCount} PDF${pdfCount === 1 ? "" : "s"})`
                : "No files attached"}
            </Text>
          </View>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Report Type</Text>
      <View style={styles.tagGrid}>
        {TAGS.map((tag) => {
          const isActive = selectedTag === tag.key;
          return (
            <TouchableOpacity
              key={tag.key}
              style={[styles.tagChip, isActive && styles.tagChipActive, saving && styles.disabled]}
              onPress={() => setSelectedTag(tag.key)}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={`Report type: ${tag.label}`}
            >
              <Ionicons name={tag.icon} size={18} color={isActive ? colors.textInverse : colors.primary} />
              <Text style={[styles.tagLabel, isActive && styles.tagLabelActive]}>{tag.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {files.length > 0 && (
        <Text style={styles.processingNote}>
          Reports with files are analyzed automatically. You can follow the status on the report page.
        </Text>
      )}

      <View style={styles.footer}>
        <Button
          title="Back"
          onPress={() => navigation.goBack()}
          variant="ghost"
          disabled={saving}
        />
        <Button
          title={saving ? "Saving..." : "Save Report"}
          onPress={() => void handleSave()}
          loading={saving}
          disabled={saving}
        />
      </View>
      {saving && (
        <View style={styles.savingHint}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <Text style={styles.savingHintText}>Uploading and saving your report. Please wait…</Text>
        </View>
      )}
    </ScrollView>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  title: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.lg },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md,
    borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg,
  },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.sm, gap: spacing.md },
  rowContent: { flex: 1 },
  rowLabel: { ...typography.caption, color: colors.textSecondary },
  rowValue: { ...typography.bodyMedium, color: colors.textPrimary, marginTop: 2 },
  divider: { height: 1, backgroundColor: colors.divider },
  sectionTitle: {
    ...typography.label, color: colors.textPrimary, marginBottom: spacing.sm,
  },
  tagGrid: {
    flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.lg,
  },
  tagChip: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderRadius: radius.full, borderWidth: 1.5, borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  tagChipActive: {
    backgroundColor: colors.primary, borderColor: colors.primary,
  },
  tagLabel: { ...typography.label, color: colors.primary },
  tagLabelActive: { color: colors.textInverse },
  disabled: { opacity: 0.5 },
  processingNote: {
    ...typography.caption, color: colors.textSecondary, lineHeight: 18,
    marginBottom: spacing.lg,
  },
  footer: { gap: spacing.sm },
  savingHint: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.xs, marginTop: spacing.md,
  },
  savingHintText: { ...typography.caption, color: colors.textSecondary },
  savedState: {
    flex: 1, alignItems: "center", justifyContent: "center",
    padding: spacing.xl,
  },
  savedTitle: {
    ...typography.subheading, color: colors.textPrimary, textAlign: "center",
    marginTop: spacing.md,
  },
  savedMessage: {
    ...typography.body, color: colors.textSecondary, textAlign: "center",
    marginTop: spacing.sm, lineHeight: 22,
  },
  savedButton: { marginTop: spacing.lg, alignSelf: "stretch" },
});

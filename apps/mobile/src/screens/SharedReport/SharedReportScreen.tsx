import React, { useState, useCallback, useEffect, useRef } from "react";
import {
  View, Text, StyleSheet, ScrollView, Image, ActivityIndicator,
  TouchableOpacity, Linking, Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, shadow, radius, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { API_BASE_URL } from "../../api/client";
import { classifyValue } from "../../utils/trends";

interface Visit {
  _id: string;
  hospitalId: { name: string; location: string };
  visitDate: string;
  doctorName: string;
  tag: string;
  status: string;
  attachments: Array<{ fileUrl: string; fileType: string; name?: string; size?: number }>;
  extractedFields: {
    diagnosis: string | null;
    medication: string | null;
    plainLanguageSummary: string | null;
    testResults: Array<{
      testName: string;
      value: number;
      unit: string;
      referenceRange: string;
    }>;
  };
}

interface SharedPayload {
  visits: Visit[];
  ownerName?: string;
  oneTimeUse?: boolean;
}

const tagLabels: Record<string, string> = {
  consultation: "Consultation",
  lab_test: "Lab Test",
  prescription: "Prescription",
  vaccination: "Vaccination",
  surgery: "Surgery",
  other: "Other",
};

function formatDate(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export default function SharedReportScreen({ route }: any) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const token = typeof route.params?.token === "string" ? route.params.token : "";
  const [visits, setVisits] = useState<Visit[]>([]);
  const [ownerName, setOwnerName] = useState<string>("");
  const [oneTimeUse, setOneTimeUse] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const fetchSharedVisits = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      if (!token) {
        setError("This share link is invalid.");
        return;
      }
      const res = await fetch(`${API_BASE_URL}/api/share-links/public/${encodeURIComponent(token)}`);
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (currentRequest !== requestId.current) return;
      if (!res.ok) {
        setError(
          data?.error === "Share link has expired"
            ? "This share link has expired."
            : data?.error === "This link has already been used"
            ? "This one-time link has already been used."
            : data?.error === "Share link not found or expired"
            ? "This share link is invalid or expired."
            : data?.error || "Failed to load the shared report."
        );
        return;
      }
      const payload = data as SharedPayload;
      setVisits(Array.isArray(payload.visits) ? payload.visits : []);
      setOwnerName(typeof payload.ownerName === "string" ? payload.ownerName : "");
      setOneTimeUse(payload.oneTimeUse !== false);
    } catch {
      if (currentRequest !== requestId.current) return;
      setError("Network error. Please check your connection and try again.");
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchSharedVisits();
    return () => {
      requestId.current += 1;
    };
  }, [fetchSharedVisits]);

  const openAttachment = async (url: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert("Unable to open", "No app is available to open this document.");
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert("Unable to open", "Could not open this attachment.");
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading shared report…</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.centered}>
        <View style={styles.errorIcon}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.statusError} />
        </View>
        <Text style={styles.errorTitle}>Unable to Load</Text>
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={fetchSharedVisits}>
          <Text style={styles.retryButtonText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (visits.length === 0) {
    return (
      <View style={styles.centered}>
        <Ionicons name="document-text-outline" size={44} color={colors.textSecondary} />
        <Text style={styles.errorTitle}>No visits found</Text>
        <Text style={styles.errorText}>There are no reports available in this share link.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.banner}>
        <Ionicons name="shield-checkmark-outline" size={20} color={colors.primary} />
        <Text style={styles.bannerText}>
          Shared Health Report{ownerName ? ` · ${ownerName}` : ""}
        </Text>
      </View>

      {visits.map((visit) => (
        <View key={visit._id} style={styles.visitSection}>
          <View style={styles.header}>
            <View style={styles.headerRow}>
              <Ionicons name="medical-outline" size={24} color={colors.primary} />
              <Text style={styles.hospitalName}>{visit.hospitalId?.name || "Health Report"}</Text>
            </View>
            {formatDate(visit.visitDate) ? <Text style={styles.date}>{formatDate(visit.visitDate)}</Text> : null}
            <View style={styles.badgeRow}>
              <View style={styles.tagBadge}>
                <Text style={styles.tagText}>{tagLabels[visit.tag] || visit.tag || "Other"}</Text>
              </View>
              {visit.doctorName ? (
                <View style={styles.doctorBadge}>
                  <Ionicons name="person-outline" size={12} color={colors.textSecondary} />
                  <Text style={styles.doctorText}>{visit.doctorName}</Text>
                </View>
              ) : null}
            </View>
          </View>

          {visit.extractedFields?.plainLanguageSummary ? (
            <View style={[styles.section, styles.summaryCard]}>
              <Text style={styles.sectionTitle}>What this report means</Text>
              <Text style={styles.summaryText}>{visit.extractedFields.plainLanguageSummary}</Text>
            </View>
          ) : null}

          {visit.extractedFields?.testResults?.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Test Results</Text>
              {visit.extractedFields.testResults.map((test, i) => {
                const status = classifyValue(test.value, test.referenceRange);
                const valueColor =
                  status === "low"
                    ? colors.statusProcessing
                    : status === "high"
                    ? colors.statusError
                    : status === "normal"
                    ? colors.statusReady
                    : colors.textPrimary;
                return (
                  <View key={i} style={[styles.testRow, shadow.sm]}>
                    <View style={styles.testInfo}>
                      <Text style={styles.testName}>{test.testName}</Text>
                      {test.referenceRange ? (
                        <Text style={styles.testRange}>Reference: {test.referenceRange}</Text>
                      ) : null}
                    </View>
                    <Text style={[styles.testValue, { color: valueColor }]}>
                      {test.value}{test.unit ? ` ${test.unit}` : ""}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {visit.extractedFields?.diagnosis ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Diagnosis</Text>
              <Text style={styles.bodyText}>{visit.extractedFields.diagnosis}</Text>
            </View>
          ) : null}

          {visit.extractedFields?.medication ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Medication</Text>
              <Text style={styles.bodyText}>{visit.extractedFields.medication}</Text>
            </View>
          ) : null}

          {visit.attachments?.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Attached Documents</Text>
              {visit.attachments.map((att, i) => {
                const isImage = typeof att.fileType === "string" && att.fileType.toLowerCase().startsWith("image/");
                const label = att.name || (att.fileType?.includes("pdf") ? `Document ${i + 1}` : `Attachment ${i + 1}`);
                if (isImage) {
                  return (
                    <Image
                      key={i}
                      source={{ uri: att.fileUrl }}
                      style={styles.attachment}
                      resizeMode="contain"
                      accessibilityLabel={label}
                    />
                  );
                }
                return (
                  <TouchableOpacity
                    key={i}
                    style={[styles.fileRow, shadow.sm]}
                    onPress={() => openAttachment(att.fileUrl)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${label}`}
                  >
                    <Ionicons name="document-text-outline" size={24} color={colors.primary} />
                    <Text style={styles.fileName} numberOfLines={1}>{label}</Text>
                    <Ionicons name="open-outline" size={18} color={colors.primary} />
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
      ))}

      <View style={styles.footer}>
        <Ionicons name="information-circle-outline" size={14} color={colors.textSecondary} />
        <Text style={styles.footerText}>
          {oneTimeUse
            ? "This is a one-time shared report from HealthLog"
            : "Shared report from HealthLog · Link expires automatically"}
        </Text>
      </View>
    </ScrollView>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  loadingText: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  errorIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.statusErrorBg,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  errorTitle: {
    ...typography.heading,
    color: colors.textPrimary,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    textAlign: "center",
  },
  errorText: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
  },
  retryButton: {
    marginTop: spacing.lg,
    backgroundColor: colors.primary,
    borderRadius: radius.card,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.xl,
  },
  retryButtonText: {
    ...typography.button,
    color: colors.textInverse,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: colors.primaryLight,
    padding: spacing.md,
    borderRadius: radius.card,
    marginBottom: spacing.lg,
  },
  bannerText: {
    ...typography.bodyMedium,
    color: colors.primary,
    fontWeight: "600",
    flexShrink: 1,
  },
  visitSection: {
    marginBottom: spacing.xl,
  },
  header: {
    marginBottom: spacing.lg,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  hospitalName: {
    ...typography.heading,
    color: colors.textPrimary,
    flex: 1,
  },
  date: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  badgeRow: {
    flexDirection: "row",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  tagBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.primaryLight,
  },
  tagText: {
    ...typography.caption,
    fontWeight: "600",
    color: colors.primary,
    textTransform: "capitalize",
  },
  doctorBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.divider,
  },
  doctorText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  section: {
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  summaryCard: {
    backgroundColor: colors.primaryLight,
    borderRadius: radius.card,
    padding: spacing.md,
    borderLeftWidth: 4,
    borderLeftColor: colors.primary,
  },
  summaryText: {
    ...typography.body,
    color: colors.textPrimary,
    lineHeight: 26,
  },
  testRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  testInfo: {
    flex: 1,
  },
  testName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
  },
  testRange: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  testValue: {
    fontSize: 20,
    fontWeight: "700",
    marginLeft: spacing.md,
  },
  bodyText: {
    ...typography.body,
    color: colors.textPrimary,
    lineHeight: 24,
  },
  attachment: {
    width: "100%",
    height: 300,
    borderRadius: radius.card,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fileName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    flex: 1,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  footerText: {
    ...typography.caption,
    color: colors.textSecondary,
    flexShrink: 1,
    textAlign: "center",
  },
});

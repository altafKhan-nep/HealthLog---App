import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Pressable,
  Alert,
  TextInput,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import { spacing, typography, shadow, radius, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { apiClient, getApiErrorMessage } from "../../api/client";
import { classifyValue } from "../../utils/trends";
import { Button } from "../../components/Button";
import { Badge } from "../../components/Badge";
import { copyToClipboard, shareContent } from "../../utils/platform";

interface VisitDetail {
  _id: string;
  userId: string;
  hospitalId: { name: string; location: string };
  visitDate: string;
  doctorName: string;
  tag: string;
  status: string;
  attachments: Array<{ fileUrl: string; fileType: string; name?: string; size?: number; createdAt?: string }>;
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

function SummaryBlock({ summary }: { summary: string }) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const bulletLines = summary
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const isBulletList = /^\s*[•*-]/m.test(summary) && bulletLines.length > 1;

  if (!isBulletList) {
    return <Text style={styles.summaryText}>{summary}</Text>;
  }

  return (
    <View style={styles.summaryList}>
      {bulletLines.map((line, index) => (
        <View key={index} style={styles.summaryBulletRow}>
          <View style={styles.summaryBulletDot} />
          <Text style={styles.summaryText}>{line.replace(/^[•*-]\s*/, "")}</Text>
        </View>
      ))}
    </View>
  );
}

function formatFileSize(bytes?: number): string {
  if (bytes === undefined || bytes === null) return "Size unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatLongDate(value?: string): string {
  const d = value ? new Date(value) : null;
  if (!d || isNaN(d.getTime())) return "Date unknown";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

export default function VisitDetailScreen({ route }: any) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const navigation = useNavigation<any>();
  const { visitId } = route.params;
  const [visit, setVisit] = useState<VisitDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [shareModalVisible, setShareModalVisible] = useState(false);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [expiryMinutes, setExpiryMinutes] = useState(1440); // 24h default
  const [editingDoctor, setEditingDoctor] = useState(false);
  const [doctorDraft, setDoctorDraft] = useState("");
  const [savingDoctor, setSavingDoctor] = useState(false);
  const [deletingVisit, setDeletingVisit] = useState(false);
  const [deletingAttachment, setDeletingAttachment] = useState<number | null>(null);

  const fetchVisit = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const res = await apiClient.get(`/api/visits/${visitId}`);
        setVisit(res.data);
        setLoadError(null);
      } catch (err) {
        setLoadError(getApiErrorMessage(err, "Failed to load this visit."));
        if (showSpinner) setVisit(null);
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [visitId]
  );

  useEffect(() => {
    setLoading(true);
    fetchVisit(true);
  }, [fetchVisit]);

  useEffect(() => {
    if (visit?.status !== "processing") return;
    const id = setInterval(() => {
      fetchVisit(false);
    }, 4000);
    return () => clearInterval(id);
  }, [visit?.status, fetchVisit]);

  const deleteAttachment = (index: number) => {
    if (deletingAttachment !== null) return;
    Alert.alert(
      "Delete this report?",
      "Are you sure you want to delete this document? This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeletingAttachment(index);
            try {
              await apiClient.delete(`/api/visits/${visitId}/attachments/${index}`);
              await fetchVisit();
            } catch (err) {
              Alert.alert("Error", getApiErrorMessage(err, "Failed to delete document"));
            } finally {
              setDeletingAttachment(null);
            }
          },
        },
      ]
    );
  };

  const deleteVisit = () => {
    if (deletingVisit) return;
    Alert.alert(
      "Delete this visit?",
      "Are you sure you want to delete this visit and all its documents? This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeletingVisit(true);
            try {
              await apiClient.delete(`/api/visits/${visitId}`);
              navigation.goBack();
            } catch (err) {
              setDeletingVisit(false);
              Alert.alert("Error", getApiErrorMessage(err, "Failed to delete visit"));
            }
          },
        },
      ]
    );
  };

  const saveDoctor = async () => {
    const trimmed = doctorDraft.trim();
    if (!trimmed || savingDoctor) return;
    setSavingDoctor(true);
    try {
      await apiClient.put(`/api/visits/${visitId}`, { doctorName: trimmed });
      await fetchVisit();
      setEditingDoctor(false);
    } catch (err) {
      Alert.alert("Error", getApiErrorMessage(err, "Failed to update doctor"));
    } finally {
      setSavingDoctor(false);
    }
  };

  const generateShareLink = async () => {
    setShareLoading(true);
    try {
      const res = await apiClient.post("/api/share-links/visit", {
        visitId,
        expiresInMinutes: expiryMinutes,
      });
      setShareLink(res.data.shareUrl);
    } catch (err) {
      Alert.alert("Error", getApiErrorMessage(err, "Failed to create share link"));
    } finally {
      setShareLoading(false);
    }
  };

  const formatExpiry = (mins: number) => {
    if (mins < 60) return `${mins}min`;
    if (mins < 1440) return `${mins / 60}h`;
    return `${mins / 1440}d`;
  };

  const copyLink = () => {
    if (shareLink) {
      copyToClipboard(shareLink);
    }
  };

  const shareLinkNative = async () => {
    if (shareLink) {
      await shareContent(
        `View this health report: ${shareLink}\n\nThis link expires in ${formatExpiry(expiryMinutes)} and can only be viewed once.`
      );
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading visit…</Text>
      </View>
    );
  }

  if (!visit) {
    return (
      <View style={styles.centered}>
        <Ionicons name="cloud-offline-outline" size={38} color={colors.statusError} />
        <Text style={styles.errorTitle}>{loadError ? "Couldn't load visit" : "Visit not found"}</Text>
        {loadError ? <Text style={styles.errorText}>{loadError}</Text> : null}
        <TouchableOpacity style={styles.retryButton} onPress={() => fetchVisit(true)}>
          <Text style={styles.retryButtonText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isOwner = Boolean(user?.id) && visit.userId === user?.id;
  const statusVariant = visit.status === "ready" ? "ready" : visit.status === "processing" ? "processing" : "error";
  const tagLabels: Record<string, string> = {
    consultation: "Consultation",
    lab_test: "Lab Test",
    prescription: "Prescription",
    vaccination: "Vaccination",
    surgery: "Surgery",
    other: "Other",
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
    >
      {loadError ? (
        <View style={styles.inlineError}>
          <Text style={styles.inlineErrorText}>{loadError}</Text>
        </View>
      ) : null}
      {!isOwner ? (
        <View style={styles.readOnlyBanner}>
          <Ionicons name="lock-closed-outline" size={14} color={colors.textSecondary} />
          <Text style={styles.readOnlyText}>Shared with you · View only</Text>
        </View>
      ) : null}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Ionicons name="medical-outline" size={24} color={colors.primary} />
          <Text style={styles.hospitalName}>{visit.hospitalId?.name}</Text>
        </View>
        <Text style={styles.date}>{formatLongDate(visit.visitDate)}</Text>
        <View style={styles.badgeRow}>
          <Badge
            variant={statusVariant}
            label={visit.status === "ready" ? "Reviewed" : visit.status === "processing" ? "Processing" : "Failed"}
          />
          <View style={styles.tagBadge}>
            <Text style={styles.tagText}>{tagLabels[visit.tag] || visit.tag}</Text>
          </View>
        </View>

        {editingDoctor && isOwner ? (
          <View style={styles.doctorEditRow}>
            <TextInput
              style={styles.doctorInput}
              value={doctorDraft}
              onChangeText={setDoctorDraft}
              placeholder="Doctor name"
              placeholderTextColor={colors.textSecondary}
              maxLength={150}
              accessibilityLabel="Doctor name"
              autoFocus
            />
            <TouchableOpacity
              style={styles.doctorSaveBtn}
              onPress={saveDoctor}
              disabled={savingDoctor || !doctorDraft.trim()}
              accessibilityRole="button"
              accessibilityLabel="Save doctor name"
              accessibilityState={{ disabled: savingDoctor || !doctorDraft.trim() }}
            >
              {savingDoctor ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.doctorSaveText}>Save</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.doctorCancelBtn}
              onPress={() => setEditingDoctor(false)}
              disabled={savingDoctor}
              accessibilityRole="button"
              accessibilityLabel="Cancel editing doctor"
            >
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.doctorRow}>
            <Ionicons name="person-outline" size={16} color={colors.textSecondary} />
            <Text style={styles.doctorText} numberOfLines={1}>
              {visit.doctorName || "Unknown Provider"}
            </Text>
            {isOwner ? (
              <TouchableOpacity
                style={styles.doctorEditBtn}
                onPress={() => {
                  setDoctorDraft(visit.doctorName || "");
                  setEditingDoctor(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Edit doctor name"
              >
                <Ionicons name="pencil" size={16} color={colors.primary} />
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </View>

      {visit.extractedFields?.plainLanguageSummary && (
        <View style={[styles.section, styles.summaryCard]}>
          <Text style={styles.sectionTitle}>What this report means</Text>
          <SummaryBlock summary={visit.extractedFields.plainLanguageSummary} />
        </View>
      )}

      {visit.extractedFields?.testResults?.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Test Results</Text>
          {visit.extractedFields.testResults.map((test, i) => {
            const resultStatus = classifyValue(test.value, test.referenceRange);
            const valueColor =
              resultStatus === "low"
                ? colors.statusProcessing
                : resultStatus === "high"
                ? colors.statusError
                : resultStatus === "normal"
                ? colors.statusReady
                : colors.textPrimary;
            return (
              <View key={i} style={[styles.testRow, shadow.sm]}>
                <View style={styles.testInfo}>
                  <Text style={styles.testName}>{test.testName}</Text>
                  {test.referenceRange && (
                    <Text style={styles.testRange}>Reference: {test.referenceRange}</Text>
                  )}
                </View>
                <Text style={[styles.testValue, { color: valueColor }]}>
                  {test.value}{test.unit ? ` ${test.unit}` : ""}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      {visit.extractedFields?.diagnosis && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Diagnosis</Text>
          <Text style={styles.bodyText}>{visit.extractedFields.diagnosis}</Text>
        </View>
      )}

      {visit.extractedFields?.medication && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Medication</Text>
          <Text style={styles.bodyText}>{visit.extractedFields.medication}</Text>
        </View>
      )}

      {visit.attachments?.length > 0 && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Attached Documents</Text>
            <Text style={styles.attachmentCount}>{visit.attachments.length} file{visit.attachments.length > 1 ? "s" : ""}</Text>
          </View>
          <View style={styles.attachmentList}>
            {visit.attachments.map((att, i) => {
              const isPDF = att.fileType?.includes("pdf");
              const attName = att.name || (isPDF ? `PDF ${i + 1}` : `Image ${i + 1}`);
              return (
                <View key={`${att.fileUrl}-${i}`} style={styles.attachmentRow}>
                  <TouchableOpacity
                    style={styles.attachmentMain}
                    activeOpacity={0.7}
                    onPress={() =>
                      navigation.navigate("ReportViewer", {
                        attachments: visit.attachments,
                        initialIndex: i,
                        visitId,
                        canDelete: isOwner,
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${attName}`}
                  >
                    {isPDF ? (
                      <View style={styles.attIconWrap}>
                        <Ionicons name="document-text" size={24} color={colors.primary} />
                      </View>
                    ) : (
                      <Image source={{ uri: att.fileUrl }} style={styles.attThumb} resizeMode="cover" />
                    )}
                    <View style={styles.attInfo}>
                      <Text style={styles.attName} numberOfLines={1}>
                        {attName}
                      </Text>
                      <Text style={styles.attMeta} numberOfLines={1}>
                        {isPDF ? "PDF document" : "Image"} · {formatFileSize(att.size)} · {formatDate(att.createdAt)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                  {isOwner ? (
                    <TouchableOpacity
                      style={styles.attDelete}
                      onPress={() => deleteAttachment(i)}
                      disabled={deletingAttachment !== null}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${attName}`}
                      accessibilityState={{ disabled: deletingAttachment !== null, busy: deletingAttachment === i }}
                    >
                      {deletingAttachment === i ? (
                        <ActivityIndicator size="small" color={colors.statusError} />
                      ) : (
                        <Ionicons name="trash-outline" size={20} color={colors.statusError} />
                      )}
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })}
          </View>
          {visit.attachments.length > 1 && (
            <TouchableOpacity
              style={styles.viewAllBtn}
              onPress={() =>
                navigation.navigate("ReportViewer", {
                  attachments: visit.attachments,
                  initialIndex: 0,
                  visitId,
                  canDelete: isOwner,
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`View all ${visit.attachments.length} files in full screen`}
            >
              <Ionicons name="expand-outline" size={16} color={colors.primary} />
              <Text style={styles.viewAllText}>
                View all {visit.attachments.length} files in full screen
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {isOwner ? (
        <TouchableOpacity
          style={styles.shareButton}
          onPress={() => {
            setShareLink(null);
            setShareModalVisible(true);
          }}
          disabled={visit.status === "processing"}
          accessibilityRole="button"
          accessibilityLabel="Share this report"
          accessibilityState={{ disabled: visit.status === "processing" }}
        >
          <Ionicons name="share-outline" size={20} color={colors.primary} />
          <Text style={styles.shareText}>Share this report</Text>
        </TouchableOpacity>
      ) : null}

      {isOwner ? (
        <TouchableOpacity
          style={styles.deleteVisitBtn}
          onPress={deleteVisit}
          disabled={deletingVisit}
          accessibilityRole="button"
          accessibilityLabel="Delete visit"
          accessibilityState={{ disabled: deletingVisit, busy: deletingVisit }}
        >
          {deletingVisit ? (
            <ActivityIndicator size="small" color={colors.statusError} />
          ) : (
            <Ionicons name="trash-outline" size={20} color={colors.statusError} />
          )}
          <Text style={styles.deleteVisitText}>{deletingVisit ? "Deleting…" : "Delete visit"}</Text>
        </TouchableOpacity>
      ) : null}

      <Modal
        visible={shareModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setShareModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setShareModalVisible(false)}>
          <Pressable style={[styles.modalContent, shadow.lg]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Ionicons name="qr-code-outline" size={24} color={colors.primary} />
              <Text style={styles.modalTitle}>Share Report</Text>
            </View>
            <Text style={styles.modalDesc}>
              Create a temporary QR code or shareable link. No lingering access.
            </Text>

            <Text style={styles.expiryLabel}>Expires in:</Text>
            <View style={styles.expiryOptions}>
              {[
                { mins: 15, label: "15m" },
                { mins: 30, label: "30m" },
                { mins: 60, label: "1h" },
                { mins: 360, label: "6h" },
                { mins: 720, label: "12h" },
                { mins: 1440, label: "24h" },
              ].map((opt) => (
                <TouchableOpacity
                  key={opt.mins}
                  style={[styles.expiryBtn, expiryMinutes === opt.mins && styles.expiryBtnActive]}
                  onPress={() => { setExpiryMinutes(opt.mins); setShareLink(null); }}
                >
                  <Text style={[styles.expiryBtnText, expiryMinutes === opt.mins && styles.expiryBtnTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {shareLink ? (
              <View style={styles.linkDisplay}>
                {/* QR Code */}
                <View style={styles.qrContainer}>
                  <View style={styles.qrCard}>
                    <QRCode
                      value={shareLink}
                      size={180}
                      backgroundColor="#fff"
                      color="#000"
                    />
                  </View>
                  <Text style={styles.qrExpiry}>
                    <Ionicons name="time-outline" size={12} color={colors.textSecondary} />{" "}
                    Expires in {formatExpiry(expiryMinutes)} · One-time use only
                  </Text>
                </View>

                {/* Link */}
                <View style={styles.linkBox}>
                  <Ionicons name="link-outline" size={14} color={colors.textSecondary} />
                  <Text style={styles.linkText} numberOfLines={1}>{shareLink}</Text>
                </View>

                {/* Actions */}
                <View style={styles.linkActions}>
                  <TouchableOpacity style={styles.linkActionBtn} onPress={copyLink}>
                    <Ionicons name="copy-outline" size={16} color={colors.primary} />
                    <Text style={styles.linkActionText}>Copy Link</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.linkActionBtn, styles.linkShareBtn]} onPress={shareLinkNative}>
                    <Ionicons name="share-outline" size={16} color={colors.textInverse} />
                    <Text style={[styles.linkActionText, { color: colors.textInverse }]}>Share</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.onetimeNotice}>
                  <Ionicons name="shield-checkmark-outline" size={14} color={colors.statusError} />
                  <Text style={styles.onetimeText}>One-time use · Auto-expires · No lingering access</Text>
                </View>
              </View>
            ) : (
              <Button
                title="Generate QR Code & Link"
                onPress={generateShareLink}
                loading={shareLoading}
                style={styles.generateBtn}
              />
            )}

            <Button
              title="Done"
              onPress={() => { setShareModalVisible(false); setShareLink(null); }}
              variant="ghost"
            />
          </Pressable>
        </Pressable>
      </Modal>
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
  },
  errorText: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  loadingText: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  errorTitle: { ...typography.subheading, color: colors.textPrimary, marginTop: spacing.md },
  retryButton: {
    marginTop: spacing.md, backgroundColor: colors.primary, borderRadius: radius.sm,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.lg,
  },
  retryButtonText: { ...typography.label, color: colors.textInverse },
  inlineError: {
    backgroundColor: colors.statusErrorBg, borderRadius: radius.sm, padding: spacing.sm,
    marginBottom: spacing.md,
  },
  inlineErrorText: { ...typography.caption, color: colors.statusError },
  readOnlyBanner: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    backgroundColor: colors.divider, borderRadius: radius.sm, padding: spacing.sm,
    marginBottom: spacing.md,
  },
  readOnlyText: { ...typography.caption, color: colors.textSecondary, fontWeight: "600" },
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
  },
  tagBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.primaryLight,
  },
  tagText: { ...typography.caption, fontWeight: "600", color: colors.primary, textTransform: "capitalize" },
  doctorRow: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: spacing.sm,
  },
  doctorText: { ...typography.body, color: colors.textSecondary, flex: 1 },
  doctorEditBtn: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primaryLight,
    alignItems: "center", justifyContent: "center",
  },
  doctorEditRow: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: spacing.sm,
  },
  doctorInput: {
    flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    paddingHorizontal: spacing.sm, paddingVertical: 8, fontSize: 15, color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  doctorSaveBtn: {
    paddingHorizontal: spacing.md, paddingVertical: 8, borderRadius: radius.sm,
    backgroundColor: colors.primary, alignItems: "center", justifyContent: "center",
  },
  doctorSaveText: { ...typography.button, color: colors.textInverse, fontSize: 13 },
  doctorCancelBtn: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: colors.divider,
    alignItems: "center", justifyContent: "center",
  },
  section: {
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  attachmentCount: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: "600",
  },
  attachmentList: {
    gap: spacing.sm,
  },
  attachmentRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm + spacing.xs,
    ...shadow.sm,
  },
  attachmentMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  attIconWrap: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  attThumb: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
  },
  attInfo: {
    flex: 1,
    gap: 2,
  },
  attName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
  },
  attMeta: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  attDelete: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  deleteVisitBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    marginTop: spacing.md,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: colors.statusError,
  },
  deleteVisitText: {
    ...typography.button,
    color: colors.statusError,
  },
  viewAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
  },
  viewAllText: {
    ...typography.bodyMedium,
    color: colors.primary,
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
  summaryList: {
    gap: spacing.sm,
  },
  summaryBulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  summaryBulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginTop: 8,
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
  testInfo: { flex: 1 },
  testName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
  },
  testValue: {
    fontSize: 20,
    fontWeight: "700",
    marginLeft: spacing.md,
  },
  testRange: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  bodyText: {
    ...typography.body,
    color: colors.textPrimary,
    lineHeight: 24,
  },
  shareButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.primary,
    marginTop: spacing.sm,
  },
  shareText: {
    ...typography.bodyMedium,
    color: colors.primary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "center",
    alignItems: "center",
  },
  modalContent: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    width: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  modalTitle: { ...typography.heading, color: colors.textPrimary },
  modalDesc: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.lg },
  expiryLabel: { ...typography.label, color: colors.textSecondary, marginBottom: spacing.sm },
  expiryOptions: { flexDirection: "row", gap: spacing.xs, marginBottom: spacing.lg, flexWrap: "wrap" },
  expiryBtn: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full,
    borderWidth: 1.5, borderColor: colors.border, alignItems: "center",
  },
  expiryBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  expiryBtnText: { ...typography.label, color: colors.textSecondary },
  expiryBtnTextActive: { color: colors.textInverse },
  linkDisplay: { marginBottom: spacing.lg, alignItems: "center" },
  qrContainer: { alignItems: "center", marginBottom: spacing.md },
  qrCard: {
    backgroundColor: "#fff", padding: spacing.md, borderRadius: radius.card,
    borderWidth: 2, borderColor: colors.border, marginBottom: spacing.sm,
  },
  qrExpiry: {
    ...typography.caption, color: colors.textSecondary, textAlign: "center",
  },
  linkBox: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    backgroundColor: colors.primaryLight, padding: spacing.sm,
    borderRadius: radius.sm, marginBottom: spacing.md, width: "100%",
  },
  linkText: {
    ...typography.caption, color: colors.primary, flex: 1, fontSize: 11,
  },
  linkActions: { flexDirection: "row", gap: spacing.sm, width: "100%" },
  linkActionBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.xs, padding: spacing.md, borderRadius: radius.card,
    borderWidth: 1.5, borderColor: colors.primary,
  },
  linkShareBtn: { backgroundColor: colors.primary },
  linkActionText: { ...typography.button, color: colors.primary },
  onetimeNotice: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    marginTop: spacing.md, justifyContent: "center",
    backgroundColor: colors.statusErrorBg, padding: spacing.sm,
    borderRadius: radius.sm, width: "100%",
  },
  onetimeText: { ...typography.caption, color: colors.statusError, fontWeight: "600" },
  generateBtn: { marginBottom: spacing.sm },
});

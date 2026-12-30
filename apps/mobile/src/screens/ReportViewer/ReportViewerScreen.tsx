import React, { useState, useRef } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, Animated,
  Linking, StatusBar, Alert, ActivityIndicator, useWindowDimensions,
} from "react-native";
import { WebView } from "react-native-webview";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, radius, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { apiClient, getApiErrorMessage } from "../../api/client";

interface Attachment {
  _id?: string;
  fileUrl: string;
  fileType: string;
  name?: string;
  size?: number;
  createdAt?: string;
  cloudinaryPublicId?: string;
  index?: number;
  _index?: number;
}

export default function ReportViewerScreen({ navigation, route }: any) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const {
    attachments = [],
    initialIndex = 0,
    visitId,
    canDelete = true,
  } = route.params || {};
  const initialAttachments: Attachment[] = Array.isArray(attachments) ? attachments : [];
  const safeInitialIndex: number =
    Number.isInteger(initialIndex) && initialIndex >= 0 && initialIndex < initialAttachments.length
      ? initialIndex
      : 0;
  const [currentIndex, setCurrentIndex] = useState<number>(safeInitialIndex);
  const [localAttachments, setLocalAttachments] = useState<Attachment[]>(initialAttachments);
  const [deleting, setDeleting] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    if (viewableItems.length > 0 && typeof viewableItems[0].index === "number") {
      setCurrentIndex(viewableItems[0].index);
    }
  }).current;

  const viewabilityConfig = useRef({ viewAreaCoveragePercentThreshold: 50 }).current;

  const handleDelete = (item: Attachment) => {
    if (deleting || !visitId || typeof item.index !== "number") return;
    Alert.alert(
      "Delete this report file?",
      "Are you sure you want to delete this document? This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            try {
              await apiClient.delete(`/api/visits/${visitId}/attachments/${item.index}`);
              const next = localAttachments.filter((_, idx) => idx !== item.index);
              setLocalAttachments(next);
              if (next.length === 0) {
                navigation.goBack();
              } else {
                setCurrentIndex((current) => Math.min(current, next.length - 1));
              }
            } catch (err) {
              Alert.alert("Error", getApiErrorMessage(err, "Failed to delete document"));
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  const openInSystem = async (url: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert("Cannot open", "No app is available to open this document.");
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert("Cannot open", "Could not open this document.");
    }
  };

  const filename = (item: Attachment) =>
    item.name || (item.fileType?.includes("pdf") ? "PDF Document" : "Report Image");

  const formatFileSize = (bytes?: number) => {
    if (!bytes && bytes !== 0) return "Unknown size";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const formatDate = (value?: string) => {
    if (!value) return "—";
    const d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };

  const renderItem = ({ item }: { item: Attachment; index: number }) => {
    const isPDF = item.fileType?.toLowerCase().includes("pdf");
    const canDeleteItem =
      canDelete && Boolean(visitId) && typeof item.index === "number" && !deleting;

    return (
      <View style={[styles.page, { width: screenW }]}>
        {isPDF ? (
          <View style={[styles.pdfContainer, { width: screenW }]}>
            <View style={styles.reportCard}>
              <View style={styles.reportCardHeader}>
                <View style={styles.reportIconWrap}>
                  <Ionicons name="document-text" size={24} color={colors.primary} />
                </View>
                <View style={styles.reportTitleWrap}>
                  <Text style={styles.reportTitle} numberOfLines={1}>
                    {filename(item)}
                  </Text>
                  <Text style={styles.reportSubtitle}>PDF document</Text>
                </View>
                {canDeleteItem && (
                  <TouchableOpacity
                    onPress={() => handleDelete({ ...item, index: item.index })}
                    style={styles.deleteBtn}
                    disabled={deleting}
                    accessibilityRole="button"
                    accessibilityLabel="Delete this PDF"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    {deleting ? (
                      <ActivityIndicator size="small" color={colors.statusError} />
                    ) : (
                      <Ionicons name="trash-outline" size={22} color={colors.statusError} />
                    )}
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.reportMetaRow}>
                <View style={styles.reportMetaItem}>
                  <Ionicons name="document-outline" size={14} color={colors.darkText} />
                  <Text style={styles.reportMetaText}>{formatFileSize(item.size)}</Text>
                </View>
                <View style={styles.reportMetaItem}>
                  <Ionicons name="calendar-outline" size={14} color={colors.darkText} />
                  <Text style={styles.reportMetaText}>{formatDate(item.createdAt)}</Text>
                </View>
              </View>
            </View>
            <WebView
              source={{ uri: item.fileUrl }}
              originWhitelist={["http://*", "https://*"]}
              javaScriptEnabled={false}
              domStorageEnabled={false}
              allowFileAccess={false}
              allowFileAccessFromFileURLs={false}
              allowUniversalAccessFromFileURLs={false}
              style={styles.webview}
              startInLoadingState
              renderLoading={() => (
                <View style={styles.pdfLoading}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={styles.pdfLoadingText}>Loading PDF…</Text>
                </View>
              )}
              renderError={() => (
                <View style={styles.pdfLoading}>
                  <Ionicons name="document-text-outline" size={32} color={colors.textSecondary} />
                  <Text style={styles.pdfLoadingText}>
                    This PDF cannot be shown inline. Open it using the button below.
                  </Text>
                </View>
              )}
            />
            <TouchableOpacity
              style={styles.pdfOpenBrowser}
              onPress={() => void openInSystem(item.fileUrl)}
              accessibilityRole="button"
              accessibilityLabel="Open PDF in another app"
            >
              <Ionicons name="open-outline" size={16} color={colors.primary} />
              <Text style={styles.pdfOpenBrowserText}>Open PDF</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {canDeleteItem && (
              <View style={styles.imageActions}>
                <TouchableOpacity
                  onPress={() => handleDelete({ ...item, index: item.index })}
                  style={styles.deleteBtn}
                  disabled={deleting}
                  accessibilityRole="button"
                  accessibilityLabel="Delete this image"
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color={colors.statusError} />
                  ) : (
                    <Ionicons name="trash-outline" size={22} color={colors.statusError} />
                  )}
                </TouchableOpacity>
              </View>
            )}
            <ZoomableImage
              uri={item.fileUrl}
              width={screenW}
              height={Math.max(240, screenH * 0.68)}
            />
          </>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />

      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel="Close report viewer"
        >
          <Ionicons name="close" size={28} color={colors.textInverse} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {localAttachments.length > 0 ? `${Math.min(currentIndex + 1, localAttachments.length)} / ${localAttachments.length}` : "Report files"}
        </Text>
        <View style={styles.closeBtn} />
      </View>

      {localAttachments.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="document-outline" size={48} color={colors.darkTextMuted} />
          <Text style={styles.emptyText}>No report files to display.</Text>
        </View>
      ) : (
        <View style={styles.viewerBody}>
          <FlatList
            key={`viewer-${screenW}-${localAttachments.length}`}
            ref={flatListRef}
            data={localAttachments.map((a, i) => ({ ...a, _index: i }))}
            renderItem={renderItem}
            keyExtractor={(item, i) => `${item._index}-${i}`}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            initialScrollIndex={Math.min(currentIndex, localAttachments.length - 1)}
            getItemLayout={(_, index) => ({
              length: screenW,
              offset: screenW * index,
              index,
            })}
            onScrollToIndexFailed={(info) => {
              setTimeout(() => {
                flatListRef.current?.scrollToIndex({
                  index: info.index,
                  animated: false,
                });
              }, 100);
            }}
          />

          {localAttachments.length > 1 && (
            <View style={[styles.dots, { paddingBottom: insets.bottom + spacing.md }]}>
              {localAttachments.map((_: any, i: number) => (
                <View
                  key={i}
                  style={[styles.dot, i === currentIndex && styles.dotActive]}
                />
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function ZoomableImage({ uri, width, height }: { uri: string; width: number; height: number }) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const scale = useRef(new Animated.Value(1)).current;
  const lastTap = useRef(0);
  const isZoomed = useRef(false);

  const handleDoubleTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      const target = isZoomed.current ? 1 : 2.5;
      isZoomed.current = !isZoomed.current;
      Animated.spring(scale, { toValue: target, useNativeDriver: true }).start();
    }
    lastTap.current = now;
  };

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPress={handleDoubleTap}
      style={styles.zoomContainer}
      accessibilityRole="imagebutton"
      accessibilityLabel="Report image. Double tap to zoom."
    >
      <Animated.Image
        source={{ uri }}
        style={[styles.zoomImage, { width, height, transform: [{ scale }] }]}
        resizeMode="contain"
      />
    </TouchableOpacity>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.darkBackground },
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: spacing.md, paddingBottom: spacing.sm,
  },
  closeBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: { ...typography.bodyMedium, color: colors.darkText, fontWeight: "600" },
  viewerBody: { flex: 1 },
  page: { flex: 1, alignItems: "center", justifyContent: "center" },
  zoomContainer: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center" },
  zoomImage: {},
  imageActions: {
    position: "absolute", top: spacing.sm, right: spacing.md, zIndex: 10,
    backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 22,
  },
  pdfContainer: { flex: 1, padding: spacing.sm, gap: spacing.sm },
  emptyState: {
    flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md,
    padding: spacing.xl,
  },
  emptyText: { ...typography.body, color: colors.darkTextSecondary, textAlign: "center" },
  reportCard: {
    backgroundColor: colors.darkSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.darkBorder,
    padding: spacing.md,
    gap: spacing.md,
  },
  reportCardHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  reportIconWrap: {
    width: 44, height: 44, borderRadius: 12, backgroundColor: colors.darkSurfaceAlt,
    alignItems: "center", justifyContent: "center",
  },
  reportTitleWrap: { flex: 1 },
  reportTitle: { ...typography.bodyMedium, color: colors.darkText, fontWeight: "600" },
  reportSubtitle: { ...typography.caption, color: colors.darkTextSecondary },
  reportMetaRow: { flexDirection: "row", gap: spacing.lg },
  reportMetaItem: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  reportMetaText: { ...typography.caption, color: colors.darkText },
  deleteBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  webview: { flex: 1, backgroundColor: colors.darkSurfaceAlt, borderRadius: radius.card },
  pdfLoading: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: spacing.sm },
  pdfLoadingText: { ...typography.caption, color: colors.darkTextSecondary },
  pdfOpenBrowser: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  pdfOpenBrowserText: { ...typography.button, color: colors.primary },
  dots: {
    flexDirection: "row", justifyContent: "center", gap: spacing.sm, paddingVertical: spacing.md,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.darkTextMuted },
  dotActive: { backgroundColor: colors.darkText, width: 24 },
});

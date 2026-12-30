import React, { useState } from "react";
import {
  View, Text, StyleSheet, Image, Alert, TouchableOpacity, ScrollView, ActivityIndicator,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, radius, shadow, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { Button } from "../../components/Button";
import { ProgressBar } from "../../components/ProgressBar";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 30 * 1024 * 1024;
const MAX_FILES = 20;
const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic"]);

interface FileItem {
  id: string;
  uri: string;
  base64: string | null;
  mimeType: string;
  name: string | null;
  type: "image" | "pdf";
  size: number;
}

let _fileId = 0;
function nextFileId() {
  return `file_${Date.now()}_${++_fileId}`;
}

function base64Size(base64: string): number {
  const trimmed = base64.replace(/\s/g, "");
  const padding = trimmed.endsWith("==") ? 2 : trimmed.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((trimmed.length * 3) / 4) - padding);
}

async function readUriAsBase64(uri: string): Promise<string> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error("Could not read selected file");
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read selected file"));
    reader.readAsDataURL(blob);
  });
  const comma = dataUrl.indexOf(",");
  if (comma === -1) throw new Error("Could not read selected file");
  return dataUrl.slice(comma + 1);
}

export default function Step4Upload({ navigation, route }: any) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { visitData = {} } = route.params || {};
  const [files, setFiles] = useState<FileItem[]>(visitData.files || []);
  const [picking, setPicking] = useState(false);

  const addFiles = (candidates: Omit<FileItem, "id">[]) => {
    if (candidates.length === 0) return;
    if (files.length + candidates.length > MAX_FILES) {
      Alert.alert(
        "Too many files",
        `You can attach up to ${MAX_FILES} files to one report.`
      );
      return;
    }
    let total = files.reduce((sum, file) => sum + file.size, 0);
    const accepted: FileItem[] = [];
    const skipped: string[] = [];

    for (const candidate of candidates) {
      if (candidate.size <= 0 || !candidate.base64) {
        skipped.push("A file could not be read.");
        continue;
      }
      if (candidate.size > MAX_FILE_BYTES) {
        skipped.push(`"${candidate.name || "File"}" is larger than 10MB.`);
        continue;
      }
      if (total + candidate.size > MAX_TOTAL_BYTES) {
        skipped.push("The combined attachments exceed the 30MB report limit.");
        break;
      }
      total += candidate.size;
      accepted.push({ ...candidate, id: nextFileId() });
    }

    if (accepted.length > 0) {
      setFiles((prev) => [...prev, ...accepted]);
    }
    if (skipped.length > 0) {
      Alert.alert(
        accepted.length > 0 ? "Some files were skipped" : "Could not add file",
        skipped.slice(0, 3).join("\n")
      );
    }
  };

  const pickImage = async (useCamera: boolean) => {
    if (picking) return;
    setPicking(true);
    try {
      const permission = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.status !== "granted") {
        Alert.alert("Permission needed", `${useCamera ? "Camera" : "Photo library"} access is required.`);
        return;
      }

      const method = useCamera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await method({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.7,
        base64: true,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        let base64 = asset.base64 || null;
        if (!base64) {
          base64 = await readUriAsBase64(asset.uri);
        }
        const mimeType = asset.mimeType && ALLOWED_IMAGE_MIME_TYPES.has(asset.mimeType.toLowerCase())
          ? asset.mimeType.toLowerCase()
          : "image/jpeg";
        addFiles([
          {
            uri: asset.uri,
            base64,
            mimeType,
            name: null,
            type: "image",
            size: base64Size(base64),
          },
        ]);
      }
    } catch (err) {
      Alert.alert("Could not add image", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setPicking(false);
    }
  };

  const pickDocument = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "application/pdf",
        copyToCacheDirectory: true,
        base64: true,
        multiple: false,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        const isPdf =
          asset.mimeType === "application/pdf" ||
          (typeof asset.name === "string" && asset.name.toLowerCase().endsWith(".pdf"));
        if (!isPdf) {
          Alert.alert("Unsupported file", "Please select a PDF document.");
          return;
        }
        let base64 = asset.base64 || null;
        if (!base64) {
          base64 = await readUriAsBase64(asset.uri);
        }
        addFiles([
          {
            uri: asset.uri,
            base64,
            mimeType: "application/pdf",
            name: typeof asset.name === "string" ? asset.name.slice(0, 200) : "Document.pdf",
            type: "pdf",
            size: base64Size(base64),
          },
        ]);
      }
    } catch (err) {
      Alert.alert("Could not add PDF", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setPicking(false);
    }
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const moveFile = (index: number, direction: -1 | 1) => {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= files.length) return;
    setFiles((prev) => {
      const arr = [...prev];
      [arr[index], arr[newIndex]] = [arr[newIndex], arr[index]];
      return arr;
    });
  };

  const handleNext = () => {
    if (files.some((file) => !file.base64)) {
      Alert.alert(
        "File read error",
        "One or more attachments could not be read. Remove them and add them again."
      );
      return;
    }
    navigation.navigate("Step5", {
      visitData: { ...visitData, files },
    });
  };

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const totalLabel =
    totalBytes >= 1024 * 1024
      ? `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(totalBytes / 1024))} KB`;

  return (
    <View style={styles.container}>
      <ProgressBar current={4} total={5} />
      <Text style={styles.title}>Add report files</Text>
      <Text style={styles.optional}>
        {files.length > 0
          ? `${files.length} of ${MAX_FILES} file${files.length > 1 ? "s" : ""} selected · ${totalLabel}`
          : "Optional — you can always add files later"}
      </Text>

      {files.length > 0 ? (
        <ScrollView style={styles.thumbnailScroll} showsVerticalScrollIndicator={false}>
          <View style={styles.thumbnailGrid}>
            {files.map((file, index) => (
              <View key={file.id} style={[styles.thumbnailCard, shadow.sm]}>
                <View style={styles.thumbnailHeader}>
                  <Text style={styles.thumbnailIndex}>{index + 1}</Text>
                  <TouchableOpacity
                    onPress={() => removeFile(file.id)}
                    style={styles.removeBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove file ${index + 1}`}
                    hitSlop={8}
                  >
                    <Ionicons name="close-circle" size={22} color={colors.statusError} />
                  </TouchableOpacity>
                </View>
                {file.type === "pdf" ? (
                  <View style={styles.pdfThumb}>
                    <Ionicons name="document-text" size={32} color={colors.primary} />
                    <Text style={styles.pdfThumbName} numberOfLines={2}>{file.name || "PDF"}</Text>
                  </View>
                ) : (
                  <Image source={{ uri: file.uri }} style={styles.thumbnail} resizeMode="cover" />
                )}
                <View style={styles.reorderRow}>
                  <TouchableOpacity
                    onPress={() => moveFile(index, -1)}
                    disabled={index === 0}
                    style={[styles.reorderBtn, index === 0 && styles.reorderBtnDisabled]}
                    accessibilityRole="button"
                    accessibilityLabel={`Move file ${index + 1} earlier`}
                    accessibilityState={{ disabled: index === 0 }}
                  >
                    <Ionicons name="chevron-back" size={16} color={index === 0 ? colors.border : colors.primary} />
                  </TouchableOpacity>
                  <Text style={styles.reorderLabel}>{file.type === "pdf" ? "PDF" : "Photo"}</Text>
                  <TouchableOpacity
                    onPress={() => moveFile(index, 1)}
                    disabled={index === files.length - 1}
                    style={[styles.reorderBtn, index === files.length - 1 && styles.reorderBtnDisabled]}
                    accessibilityRole="button"
                    accessibilityLabel={`Move file ${index + 1} later`}
                    accessibilityState={{ disabled: index === files.length - 1 }}
                  >
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={index === files.length - 1 ? colors.border : colors.primary}
                    />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      ) : null}

      <View style={styles.addSection}>
        <TouchableOpacity
          style={[styles.addCamera, picking && styles.addCameraDisabled]}
          onPress={() => void pickImage(true)}
          disabled={picking}
          accessibilityRole="button"
          accessibilityLabel="Add photo from camera"
        >
          {picking ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Ionicons name="camera" size={28} color={colors.primary} />
          )}
          <Text style={styles.addLabel}>Camera</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.addCamera, picking && styles.addCameraDisabled]}
          onPress={() => void pickImage(false)}
          disabled={picking}
          accessibilityRole="button"
          accessibilityLabel="Add photo from gallery"
        >
          {picking ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Ionicons name="images-outline" size={28} color={colors.primary} />
          )}
          <Text style={styles.addLabel}>Gallery</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.addCamera, picking && styles.addCameraDisabled]}
          onPress={() => void pickDocument()}
          disabled={picking}
          accessibilityRole="button"
          accessibilityLabel="Add PDF document"
        >
          {picking ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Ionicons name="document-text-outline" size={28} color={colors.primary} />
          )}
          <Text style={styles.addLabel}>PDF</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.footer}>
        <Button title="Skip" onPress={handleNext} variant="ghost" disabled={picking} />
        <Button title="Back" onPress={() => navigation.goBack()} variant="ghost" disabled={picking} />
        <Button title="Next" onPress={handleNext} disabled={picking} />
      </View>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, padding: spacing.md },
  title: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.xs },
  optional: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.md },
  thumbnailScroll: { flex: 1 },
  thumbnailGrid: {
    flexDirection: "row", flexWrap: "wrap", gap: spacing.sm,
  },
  thumbnailCard: {
    width: 110, backgroundColor: colors.surface, borderRadius: radius.card,
    borderWidth: 1, borderColor: colors.border, overflow: "hidden",
  },
  thumbnailHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: spacing.sm, paddingTop: spacing.xs,
  },
  thumbnailIndex: {
    ...typography.caption, fontWeight: "700", color: colors.primary,
    backgroundColor: colors.primaryLight, width: 20, height: 20, borderRadius: 10,
    textAlign: "center", lineHeight: 20, overflow: "hidden",
  },
  removeBtn: { padding: 0 },
  thumbnail: { width: "100%", height: 90 },
  pdfThumb: {
    width: "100%", height: 90, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.primaryLight,
  },
  pdfThumbName: {
    ...typography.caption, color: colors.textPrimary, textAlign: "center",
    paddingHorizontal: spacing.xs, marginTop: 2,
  },
  reorderRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: spacing.sm, paddingVertical: spacing.xs,
  },
  reorderBtn: {
    width: 32, height: 32, alignItems: "center", justifyContent: "center",
    borderRadius: radius.sm, backgroundColor: colors.primaryLight,
  },
  reorderBtnDisabled: { backgroundColor: colors.divider },
  reorderLabel: { ...typography.caption, color: colors.textSecondary },
  addSection: {
    flexDirection: "row", justifyContent: "center", gap: spacing.md,
    paddingVertical: spacing.md,
  },
  addCamera: {
    width: 80, height: 80, borderRadius: radius.card, backgroundColor: colors.surface,
    borderWidth: 1, borderStyle: "dashed", borderColor: colors.primary,
    alignItems: "center", justifyContent: "center", gap: spacing.xs,
  },
  addCameraDisabled: { opacity: 0.5 },
  addLabel: { ...typography.caption, color: colors.primary, fontWeight: "600" },
  footer: { gap: spacing.sm },
});

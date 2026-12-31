import React, { useState, useEffect } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Alert, Image, Platform,
  ActivityIndicator, Modal, Share,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { spacing, typography, radius, shadow, ThemeColors } from "../../theme/tokens";
import { apiClient, getApiErrorMessage } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Button } from "../../components/Button";

interface UserProfile {
  name: string;
  email: string;
  profilePicture: string;
  phone: string;
  dateOfBirth: string;
  gender: string;
  bloodType: string;
  emergencyContact: {
    name: string;
    phone: string;
    relationship: string;
  };
}

const BLOOD_TYPES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const GENDERS = ["Male", "Female", "Other", "Prefer not to say"];
const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

function emptyProfile(user?: { name?: string; email?: string; profilePicture?: string } | null): UserProfile {
  return {
    name: user?.name || "",
    email: user?.email || "",
    profilePicture: user?.profilePicture || "",
    phone: "",
    dateOfBirth: "",
    gender: "",
    bloodType: "",
    emergencyContact: { name: "", phone: "", relationship: "" },
  };
}

function normalizeProfile(data: any): UserProfile {
  const base = emptyProfile();
  return {
    ...base,
    ...data,
    dateOfBirth: typeof data?.dateOfBirth === "string" ? data.dateOfBirth.slice(0, 10) : "",
    emergencyContact: {
      ...base.emergencyContact,
      ...(data?.emergencyContact || {}),
    },
  };
}

function isValidBirthDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return false;
  }
  return year >= 1900 && date.getTime() <= Date.now();
}

export default function ProfileScreen() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { signOut, updateUser } = useAuth();
  const { colors, mode, setMode } = useTheme();
  const styles = makeStyles(colors);
  const [profile, setProfile] = useState<UserProfile>(() => emptyProfile());
  const [savedProfile, setSavedProfile] = useState<UserProfile>(() => emptyProfile());
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPicture, setUploadingPicture] = useState(false);
  const [showBloodType, setShowBloodType] = useState(false);
  const [showGender, setShowGender] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  const fetchProfile = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiClient.get("/api/user/profile");
      const normalized = normalizeProfile(res.data);
      setProfile(normalized);
      setSavedProfile(normalized);
      updateUser({
        name: normalized.name,
        email: normalized.email,
        profilePicture: normalized.profilePicture,
      });
    } catch (err) {
      setLoadError(getApiErrorMessage(err, "Failed to load your profile."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const startEditing = () => {
    setProfile(savedProfile);
    setShowBloodType(false);
    setShowGender(false);
    setEditing(true);
  };

  const cancelEditing = () => {
    setProfile(savedProfile);
    setShowBloodType(false);
    setShowGender(false);
    setEditing(false);
  };

  const saveProfile = async () => {
    if (!profile.name.trim()) {
      Alert.alert("Name required", "Please enter your full name.");
      return;
    }
    if (profile.dateOfBirth && !isValidBirthDate(profile.dateOfBirth.trim())) {
      Alert.alert("Invalid date", "Enter date of birth as YYYY-MM-DD. It must be a real date in the past.");
      return;
    }
    setSaving(true);
    try {
      const res = await apiClient.put("/api/user/profile", {
        name: profile.name.trim(),
        phone: profile.phone.trim(),
        dateOfBirth: profile.dateOfBirth.trim() || null,
        gender: profile.gender,
        bloodType: profile.bloodType,
        emergencyContact: profile.emergencyContact,
      });
      const normalized = normalizeProfile(res.data);
      setProfile(normalized);
      setSavedProfile(normalized);
      updateUser({ name: normalized.name, profilePicture: normalized.profilePicture });
      setEditing(false);
      Alert.alert("Success", "Profile updated");
    } catch (err) {
      Alert.alert("Error", getApiErrorMessage(err, "Failed to update profile"));
    } finally {
      setSaving(false);
    }
  };

  const uploadPicture = async (asset: ImagePicker.ImagePickerAsset) => {
    setUploadingPicture(true);
    try {
      let base64 = asset.base64 || null;
      if (!base64) {
        const response = await fetch(asset.uri);
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(new Error("Could not read image"));
          reader.readAsDataURL(blob);
        });
        base64 = dataUrl.split(",")[1] || null;
      }
      if (!base64) throw new Error("Could not read selected image");

      const estimatedBytes = Math.floor((base64.length * 3) / 4);
      if (estimatedBytes > MAX_PICTURE_BYTES) {
        Alert.alert("Image too large", "Please choose an image smaller than 5MB.");
        return;
      }

      const mimeType =
        asset.mimeType && /^image\/(jpeg|jpg|png|webp)$/i.test(asset.mimeType)
          ? asset.mimeType.toLowerCase()
          : "image/jpeg";

      const res = await apiClient.post("/api/user/profile/picture", {
        imageBase64: base64,
        mimeType,
      });
      const newPicture = res.data?.profilePicture || "";
      setProfile((prev) => ({ ...prev, profilePicture: newPicture }));
      setSavedProfile((prev) => ({ ...prev, profilePicture: newPicture }));
      updateUser({ profilePicture: newPicture });
    } catch (err) {
      Alert.alert("Error", getApiErrorMessage(err, "Failed to upload picture"));
    } finally {
      setUploadingPicture(false);
    }
  };

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Please allow access to your photos");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadPicture(result.assets[0]);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Please allow access to your camera");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadPicture(result.assets[0]);
    }
  };

  const handleExportData = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await apiClient.get("/api/user/export", { timeout: 60000 });
      const json = JSON.stringify(res.data, null, 2);
      const fileName = `healthlog-export-${new Date().toISOString().slice(0, 10)}.json`;
      if (Platform.OS === "web") {
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        Alert.alert("Export ready", "Your health data has been downloaded as a JSON file.");
      } else {
        await Share.share({ title: "HealthLog data export", message: json });
      }
    } catch (err) {
      Alert.alert("Export failed", getApiErrorMessage(err, "Could not export your data. Please try again."));
    } finally {
      setExporting(false);
    }
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteModalVisible(false);
    setDeletePassword("");
  };

  const confirmDeleteAccount = async () => {
    if (!deletePassword) {
      Alert.alert("Password required", "Enter your password to delete your account.");
      return;
    }
    setDeleting(true);
    try {
      await apiClient.delete("/api/user/account", { data: { password: deletePassword } });
      setDeleteModalVisible(false);
      setDeletePassword("");
      Alert.alert(
        "Account deleted",
        "Your HealthLog account and all associated data have been permanently deleted.",
        [{ text: "OK", onPress: () => void signOut() }]
      );
    } catch (err) {
      Alert.alert("Could not delete account", getApiErrorMessage(err, "Please try again."));
    } finally {
      setDeleting(false);
    }
  };

  const handleLogout = () => {
    if (editing) {
      Alert.alert("Discard changes?", "Your unsaved profile edits will be lost.", [
        { text: "Keep Editing", style: "cancel" },
        {
          text: "Logout",
          style: "destructive",
          onPress: () => {
            cancelEditing();
            void signOut();
          },
        },
      ]);
      return;
    }
    Alert.alert("Logout", "Are you sure you want to logout?", [
      { text: "Cancel", style: "cancel" },
      { text: "Logout", style: "destructive", onPress: () => void signOut() },
    ]);
  };

  const initials = profile.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "U";

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + spacing.xxl },
      ]}
    >
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => {
            if (editing) {
              if (saving || uploadingPicture) return;
              Alert.alert("Discard changes?", "Your unsaved profile edits will be lost.", [
                { text: "Keep Editing", style: "cancel" },
                { text: "Discard", style: "destructive", onPress: cancelEditing },
              ]);
            } else {
              navigation.goBack();
            }
          }}
          disabled={saving || uploadingPicture}
          accessibilityRole="button"
          accessibilityLabel={editing ? "Discard edits and go back" : "Go back"}
        >
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>My Profile</Text>
        <TouchableOpacity
          onPress={() => (editing ? cancelEditing() : startEditing())}
          disabled={saving || uploadingPicture}
          accessibilityRole="button"
          accessibilityLabel={editing ? "Cancel editing" : "Edit profile"}
        >
          <Text style={[styles.editButton, (saving || uploadingPicture) && { opacity: 0.4 }]}>
            {editing ? "Cancel" : "Edit"}
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.stateContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.stateText}>Loading profile…</Text>
        </View>
      ) : loadError ? (
        <View style={styles.stateContainer}>
          <Ionicons name="alert-circle-outline" size={40} color={colors.statusError} />
          <Text style={styles.stateText}>{loadError}</Text>
          <Button title="Retry" onPress={fetchProfile} style={{ marginTop: spacing.md }} />
        </View>
      ) : (
        <>
      <View style={styles.avatarSection}>
        <TouchableOpacity
          onPress={editing ? pickImage : undefined}
          disabled={!editing || uploadingPicture || saving}
          style={styles.avatarContainer}
          accessibilityRole="button"
          accessibilityLabel={editing ? "Change profile picture" : "Profile picture"}
        >
          {profile.profilePicture ? (
            <Image source={{ uri: profile.profilePicture }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
          )}
          {editing && !uploadingPicture && (
            <View style={styles.cameraIcon}>
              <Ionicons name="camera" size={20} color={colors.textInverse} />
            </View>
          )}
          {uploadingPicture && (
            <View style={styles.avatarOverlay}>
              <ActivityIndicator color={colors.textInverse} />
            </View>
          )}
        </TouchableOpacity>
        {editing && (
          <View style={styles.photoOptions}>
            <TouchableOpacity
              onPress={pickImage}
              disabled={uploadingPicture || saving}
              style={styles.photoOption}
            >
              <Ionicons name="images-outline" size={20} color={colors.primary} />
              <Text style={styles.photoOptionText}>Gallery</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={takePhoto}
              disabled={uploadingPicture || saving}
              style={styles.photoOption}
            >
              <Ionicons name="camera-outline" size={20} color={colors.primary} />
              <Text style={styles.photoOptionText}>Camera</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <View style={[styles.section, shadow.sm]}>
        <Text style={styles.sectionTitle}>Personal Information</Text>
        
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Full Name</Text>
          {editing ? (
            <TextInput
              style={styles.input}
              value={profile.name}
              onChangeText={(t) => setProfile((p) => ({ ...p, name: t }))}
              maxLength={80}
              autoCapitalize="words"
            />
          ) : (
            <Text style={styles.fieldValue}>{profile.name || "Not set"}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Email</Text>
          <Text style={styles.fieldValue}>{profile.email}</Text>
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Phone</Text>
          {editing ? (
            <TextInput
              style={styles.input}
              value={profile.phone}
              onChangeText={(t) => setProfile((p) => ({ ...p, phone: t }))}
              keyboardType="phone-pad"
              placeholder="Enter phone number"
              placeholderTextColor={colors.textSecondary}
              maxLength={30}
            />
          ) : (
            <Text style={styles.fieldValue}>{profile.phone || "Not set"}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Date of Birth</Text>
          {editing ? (
            <TextInput
              style={styles.input}
              value={profile.dateOfBirth}
              onChangeText={(t) => setProfile((p) => ({ ...p, dateOfBirth: t }))}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textSecondary}
              maxLength={10}
              keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"}
            />
          ) : (
            <Text style={styles.fieldValue}>
              {profile.dateOfBirth
                ? new Date(profile.dateOfBirth).toLocaleDateString("en-US", {
                    month: "long", day: "numeric", year: "numeric",
                  })
                : "Not set"}
            </Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Gender</Text>
          {editing ? (
            <TouchableOpacity
              style={styles.input}
              onPress={() => setShowGender(!showGender)}
            >
              <Text style={profile.gender ? styles.inputText : styles.placeholderText}>
                {profile.gender || "Select gender"}
              </Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.fieldValue}>{profile.gender || "Not set"}</Text>
          )}
          {showGender && editing && (
            <View style={styles.optionsList}>
              {GENDERS.map((g) => (
                <TouchableOpacity
                  key={g}
                  style={[styles.option, profile.gender === g && styles.optionSelected]}
                  onPress={() => { setProfile((p) => ({ ...p, gender: g })); setShowGender(false); }}
                >
                  <Text style={[styles.optionText, profile.gender === g && styles.optionTextSelected]}>{g}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Blood Type</Text>
          {editing ? (
            <TouchableOpacity
              style={styles.input}
              onPress={() => setShowBloodType(!showBloodType)}
            >
              <Text style={profile.bloodType ? styles.inputText : styles.placeholderText}>
                {profile.bloodType || "Select blood type"}
              </Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.fieldValue}>{profile.bloodType || "Not set"}</Text>
          )}
          {showBloodType && editing && (
            <View style={styles.optionsGrid}>
              {BLOOD_TYPES.map((bt) => (
                <TouchableOpacity
                  key={bt}
                  style={[styles.option, profile.bloodType === bt && styles.optionSelected]}
                  onPress={() => { setProfile((p) => ({ ...p, bloodType: bt })); setShowBloodType(false); }}
                >
                  <Text style={[styles.optionText, profile.bloodType === bt && styles.optionTextSelected]}>{bt}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={[styles.section, shadow.sm]}>
        <Text style={styles.sectionTitle}>Emergency Contact</Text>
        
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Contact Name</Text>
          {editing ? (
            <TextInput
              style={styles.input}
              value={profile.emergencyContact.name}
              onChangeText={(t) => setProfile((p) => ({
                ...p, emergencyContact: { ...p.emergencyContact, name: t },
              }))}
              placeholder="Emergency contact name"
              placeholderTextColor={colors.textSecondary}
            />
          ) : (
            <Text style={styles.fieldValue}>{profile.emergencyContact.name || "Not set"}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Contact Phone</Text>
          {editing ? (
            <TextInput
              style={styles.input}
              value={profile.emergencyContact.phone}
              onChangeText={(t) => setProfile((p) => ({
                ...p, emergencyContact: { ...p.emergencyContact, phone: t },
              }))}
              keyboardType="phone-pad"
              placeholder="Emergency contact phone"
              placeholderTextColor={colors.textSecondary}
            />
          ) : (
            <Text style={styles.fieldValue}>{profile.emergencyContact.phone || "Not set"}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Relationship</Text>
          {editing ? (
            <TextInput
              style={styles.input}
              value={profile.emergencyContact.relationship}
              onChangeText={(t) => setProfile((p) => ({
                ...p, emergencyContact: { ...p.emergencyContact, relationship: t },
              }))}
              placeholder="e.g. Spouse, Parent, Child"
              placeholderTextColor={colors.textSecondary}
            />
          ) : (
            <Text style={styles.fieldValue}>{profile.emergencyContact.relationship || "Not set"}</Text>
          )}
        </View>
      </View>

      <View style={[styles.section, shadow.sm]}>
        <Text style={styles.sectionTitle}>Appearance</Text>
        <Text style={styles.appearanceSub}>Choose how HealthLog looks</Text>
        <View style={styles.themeOptions}>
          {[
            { key: "light", label: "Light", icon: "sunny-outline" },
            { key: "dark", label: "Dark", icon: "moon-outline" },
            { key: "system", label: "Follow Device", icon: "phone-portrait-outline" },
            { key: "auto", label: "Auto by Time", icon: "time-outline" },
          ].map((opt) => {
            const active = mode === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[styles.themeOption, active && styles.themeOptionActive]}
                onPress={() => setMode(opt.key as any)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={opt.icon as any}
                  size={20}
                  color={active ? colors.textInverse : colors.textSecondary}
                />
                <Text style={[styles.themeOptionText, active && styles.themeOptionTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {mode === "system" && (
          <Text style={styles.appearanceHint}>Follows your device's light / dark setting</Text>
        )}
        {mode === "auto" && (
          <Text style={styles.appearanceHint}>Light after sunrise (6 AM), dark after sunset (8 PM)</Text>
        )}
      </View>

      <View style={[styles.section, shadow.sm]}>
        <Text style={styles.sectionTitle}>Data & Privacy</Text>
        <Text style={styles.privacyHint}>
          Download a copy of your HealthLog data, or permanently delete your account and all of its records.
        </Text>
        <TouchableOpacity
          style={styles.dataButton}
          onPress={handleExportData}
          disabled={exporting || deleting}
          accessibilityRole="button"
          accessibilityLabel="Export my data"
        >
          {exporting ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="download-outline" size={20} color={colors.primary} />
          )}
          <Text style={styles.dataButtonText}>
            {exporting ? "Preparing export..." : "Export My Data"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.dataButton, styles.deleteButton]}
          onPress={() => setDeleteModalVisible(true)}
          disabled={exporting || deleting}
          accessibilityRole="button"
          accessibilityLabel="Delete my account"
        >
          <Ionicons name="trash-outline" size={20} color={colors.statusError} />
          <Text style={[styles.dataButtonText, styles.deleteButtonText]}>Delete Account</Text>
        </TouchableOpacity>
      </View>

      {editing && (
        <Button
          title={saving ? "Saving..." : uploadingPicture ? "Uploading photo..." : "Save Profile"}
          onPress={saveProfile}
          disabled={saving || uploadingPicture}
          style={styles.saveButton}
        />
      )}

      <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
        <Ionicons name="log-out-outline" size={20} color={colors.statusError} />
        <Text style={styles.logoutText}>Logout</Text>
      </TouchableOpacity>

      <Text style={styles.version}>HealthLog v1.0.0</Text>
        </>
      )}

      <Modal
        visible={deleteModalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeDeleteModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Delete your account?</Text>
            <Text style={styles.modalBody}>
              This permanently deletes your profile, visits, uploaded reports, share links, and care-circle
              connections. This action cannot be undone.
            </Text>
            <TextInput
              style={styles.input}
              value={deletePassword}
              onChangeText={setDeletePassword}
              placeholder="Enter your password to confirm"
              placeholderTextColor={colors.textSecondary}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              editable={!deleting}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={closeDeleteModal}
                disabled={deleting}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalDeleteButton, deleting && { opacity: 0.6 }]}
                onPress={confirmDeleteAccount}
                disabled={deleting}
              >
                <Text style={styles.modalDeleteText}>
                  {deleting ? "Deleting..." : "Delete Account"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    marginBottom: spacing.lg,
  },
  headerTitle: { ...typography.heading, color: colors.textPrimary },
  editButton: { ...typography.bodyMedium, color: colors.primary },
  avatarSection: { alignItems: "center", marginBottom: spacing.lg },
  avatarContainer: { position: "relative" },
  avatarImage: {
    width: 100, height: 100, borderRadius: 50, borderWidth: 3, borderColor: colors.primary,
  },
  avatarPlaceholder: {
    width: 100, height: 100, borderRadius: 50, backgroundColor: colors.primary,
    alignItems: "center", justifyContent: "center", borderWidth: 3, borderColor: colors.primaryDark,
  },
  avatarInitials: { fontSize: 36, fontWeight: "700", color: colors.textInverse },
  avatarOverlay: {
    position: "absolute", top: 0, left: 0, width: 100, height: 100, borderRadius: 50,
    backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center",
  },
  stateContainer: {
    alignItems: "center", justifyContent: "center", paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  stateText: {
    ...typography.body, color: colors.textSecondary, textAlign: "center",
    marginTop: spacing.sm,
  },
  cameraIcon: {
    position: "absolute", bottom: 0, right: 0,
    width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary,
    alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.surface,
  },
  photoOptions: {
    flexDirection: "row", gap: spacing.lg, marginTop: spacing.md,
  },
  photoOption: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    backgroundColor: colors.primaryLight, borderRadius: radius.sm,
  },
  photoOptionText: { ...typography.bodyMedium, color: colors.primary },
  section: {
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md,
    marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  sectionTitle: {
    ...typography.label, color: colors.textSecondary, marginBottom: spacing.md,
    textTransform: "uppercase", letterSpacing: 0.5,
  },
  field: {
    marginBottom: spacing.md, paddingBottom: spacing.md,
    borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  fieldLabel: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs },
  fieldValue: { ...typography.bodyMedium, color: colors.textPrimary },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    padding: 12, fontSize: 16, color: colors.textPrimary, backgroundColor: colors.background,
  },
  inputText: { fontSize: 16, color: colors.textPrimary },
  placeholderText: { fontSize: 16, color: colors.textSecondary },
  optionsList: { marginTop: spacing.sm, gap: spacing.xs },
  optionsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.sm },
  option: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.background,
  },
  optionSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  optionText: { ...typography.bodyMedium, color: colors.textPrimary },
  optionTextSelected: { color: colors.textInverse },
  privacyHint: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.md, lineHeight: 18 },
  dataButton: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm,
    padding: spacing.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.background, marginBottom: spacing.sm,
  },
  dataButtonText: { ...typography.bodyMedium, color: colors.primary, fontWeight: "600" },
  deleteButton: { borderColor: colors.statusError, backgroundColor: colors.statusErrorBg, marginBottom: 0 },
  deleteButtonText: { color: colors.statusError },
  modalBackdrop: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center", justifyContent: "center", padding: spacing.lg,
  },
  modalCard: {
    width: "100%", maxWidth: 420, backgroundColor: colors.surface, borderRadius: radius.card,
    padding: spacing.lg, borderWidth: 1, borderColor: colors.border,
  },
  modalTitle: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.sm },
  modalBody: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.md, lineHeight: 20 },
  modalActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  modalCancelButton: {
    flex: 1, paddingVertical: spacing.md, borderRadius: radius.sm, alignItems: "center",
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
  },
  modalCancelText: { ...typography.bodyMedium, color: colors.textPrimary },
  modalDeleteButton: {
    flex: 1, paddingVertical: spacing.md, borderRadius: radius.sm, alignItems: "center",
    backgroundColor: colors.statusError,
  },
  modalDeleteText: { ...typography.bodyMedium, color: colors.textInverse, fontWeight: "600" },
  saveButton: { marginTop: spacing.md },
  logoutButton: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, padding: spacing.md, marginTop: spacing.lg,
    backgroundColor: colors.statusErrorBg, borderRadius: radius.card,
    borderWidth: 1, borderColor: colors.statusError,
  },
  logoutText: { ...typography.bodyMedium, color: colors.statusError, fontWeight: "600" },
  version: {
    ...typography.caption, color: colors.textSecondary, textAlign: "center",
    marginTop: spacing.xl,
  },
  appearanceSub: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.md },
  themeOptions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  themeOption: {
    flexGrow: 1, flexBasis: "45%", alignItems: "center", gap: spacing.xs,
    paddingVertical: spacing.md, borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.border,
    backgroundColor: colors.background,
  },
  themeOptionActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  themeOptionText: { ...typography.label, color: colors.textSecondary },
  themeOptionTextActive: { color: colors.textInverse },
  appearanceHint: {
    ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm, textAlign: "center",
  },
});

import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, TextInput,
  Modal, Pressable, ScrollView, ActivityIndicator, RefreshControl,
} from "react-native";
import { useFocusEffect, useNavigation, useRoute } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, radius, shadow, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { apiClient, getApiErrorMessage } from "../../api/client";
import { Avatar } from "../../components/Avatar";
import { ScreenHeader } from "../../components/ScreenHeader";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { useAuth } from "../../context/AuthContext";
import { copyToClipboard, shareContent } from "../../utils/platform";

interface Member {
  _id: string;
  name: string;
  email: string;
  role?: string;
  profilePicture?: string;
}

interface PendingRequest {
  _id: string;
  requesterId: { _id?: string; name: string; email: string; profilePicture?: string };
  role: string;
  createdAt: string;
}

interface MemberVisit {
  _id: string;
  doctorName?: string;
  tag?: string;
  status?: "processing" | "ready" | "failed";
  visitDate: string;
  hospitalId?: { name?: string };
  extractedFields?: { plainLanguageSummary?: string };
}

interface InviteCode {
  code: string;
  shareUrl: string;
  expiresAt: string;
  expiresInDays: number;
}

const INVITE_CODE_PATTERN = /^HL-[A-Z2-9]{8}$/;
const EXPIRY_OPTIONS = [
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

const TAG_COLORS: Record<string, { bg: string; text: string }> = {
  lab_test: { bg: "#E8F4F6", text: "#1B7A8C" },
  consultation: { bg: "#F0E8F6", text: "#7B3FA0" },
  prescription: { bg: "#E8F6ED", text: "#2E7D4F" },
  vaccination: { bg: "#FDF3E0", text: "#D89B2A" },
  surgery: { bg: "#FDECEB", text: "#C9483C" },
  other: { bg: "#EDF2F4", text: "#5B6E75" },
};

const tagLabels: Record<string, string> = {
  consultation: "Consultation",
  lab_test: "Lab Test",
  prescription: "Prescription",
  vaccination: "Vaccination",
  surgery: "Surgery",
  other: "Other",
};

export default function CareCircleScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingRequest[]>([]);
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [memberVisits, setMemberVisits] = useState<MemberVisit[]>([]);
  const [viewingLoading, setViewingLoading] = useState(false);
  const [viewingError, setViewingError] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState<InviteCode | null>(null);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joinLoading, setJoinLoading] = useState(false);
  const [codeExpiry, setCodeExpiry] = useState(7);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [busyRequests, setBusyRequests] = useState<Record<string, boolean>>({});
  const [removingId, setRemovingId] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);
  const viewingRequestRef = useRef(0);

  const fetchMembers = async () => {
    const res = await apiClient.get("/api/care-circle");
    if (!Array.isArray(res.data)) throw new Error("Invalid member list");
    setMembers(res.data);
  };

  const fetchPendingRequests = async () => {
    const res = await apiClient.get("/api/care-circle/requests");
    if (!Array.isArray(res.data)) throw new Error("Invalid request list");
    setPendingRequests(res.data);
  };

  const loadCircle = async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setLoadError(null);
    const [membersResult, requestsResult] = await Promise.allSettled([
      fetchMembers(),
      fetchPendingRequests(),
    ]);
    if (membersResult.status === "rejected" || requestsResult.status === "rejected") {
      setLoadError(
        getApiErrorMessage(
          membersResult.status === "rejected"
            ? membersResult.reason
            : requestsResult.status === "rejected"
              ? requestsResult.reason
              : null,
          "Could not refresh your care circle."
        )
      );
    }
    hasLoadedRef.current = true;
    setLoading(false);
  };

  useFocusEffect(
    useCallback(() => {
      void loadCircle(!hasLoadedRef.current);
    }, [])
  );

  useEffect(() => {
    const incoming = route.params?.inviteCode;
    if (typeof incoming !== "string") return;
    const normalized = incoming.trim().toUpperCase();
    if (INVITE_CODE_PATTERN.test(normalized)) {
      closeMemberView();
      setJoinCode(normalized);
      setShowJoinModal(true);
    }
    navigation.setParams({ inviteCode: undefined });
  }, [route.params?.inviteCode]);

  const generateCode = async () => {
    if (generatingCode) return;
    setGeneratingCode(true);
    try {
      const res = await apiClient.post("/api/care-circle/generate-code", {
        expiresInDays: codeExpiry,
      });
      setInviteCode(res.data);
    } catch (err) {
      Alert.alert("Error", getApiErrorMessage(err, "Failed to generate code"));
    } finally {
      setGeneratingCode(false);
    }
  };

  const copyCode = () => {
    if (inviteCode) {
      void copyToClipboard(inviteCode.code).catch(() => {
        Alert.alert("Copy failed", "Could not copy the code. Please copy it manually.");
      });
    }
  };

  const shareCode = async () => {
    if (!inviteCode) return;
    try {
      await shareContent(
        `Join my HealthLog care circle!\n\nUse code: ${inviteCode.code}\n\nOr open: ${inviteCode.shareUrl}\n\nExpires in ${inviteCode.expiresInDays} day${inviteCode.expiresInDays === 1 ? "" : "s"}.`
      );
    } catch {
      Alert.alert("Share failed", "Could not open the share sheet.");
    }
  };

  const closeJoinModal = () => {
    if (joinLoading) return;
    setShowJoinModal(false);
    setJoinCode("");
  };

  const joinCircle = async () => {
    const normalized = joinCode.trim().toUpperCase();
    if (!normalized) return;
    if (!INVITE_CODE_PATTERN.test(normalized)) {
      Alert.alert("Invalid code", "Invite codes look like HL-ABCD2345.");
      return;
    }
    setJoinLoading(true);
    try {
      const res = await apiClient.post("/api/care-circle/join", {
        code: normalized,
      });
      const ownerName = res.data?.ownerName || "this user";
      setShowJoinModal(false);
      setJoinCode("");
      Alert.alert(
        "Request Sent",
        `Your request to join ${ownerName}'s care circle has been sent. They'll need to approve it before you can view each other's records.`
      );
    } catch (err) {
      Alert.alert("Error", getApiErrorMessage(err, "Failed to join care circle"));
    } finally {
      setJoinLoading(false);
    }
  };

  const handleRequest = async (requestId: string, action: "approve" | "decline") => {
    if (busyRequests[requestId]) return;
    setBusyRequests((prev) => ({ ...prev, [requestId]: true }));
    try {
      await apiClient.post(`/api/care-circle/requests/${requestId}/${action}`);
      setPendingRequests((prev) => prev.filter((r) => r._id !== requestId));
      if (action === "approve") {
        await fetchMembers().catch(() => {
          setLoadError("Request approved, but the member list could not refresh. Pull Retry to reload.");
        });
      }
    } catch (err) {
      Alert.alert("Error", getApiErrorMessage(err, "Failed to process request"));
    } finally {
      setBusyRequests((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
    }
  };

  const removeMember = (member: Member) => {
    if (removingId) return;
    Alert.alert(
      "Remove Member",
      `Remove ${member.name} from your care circle? You will both lose access to each other's shared records.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            setRemovingId(member._id);
            try {
              await apiClient.delete(`/api/care-circle/${member._id}`);
              setMembers((prev) => prev.filter((m) => m._id !== member._id));
              if (selectedMember?._id === member._id) closeMemberView();
            } catch (err) {
              Alert.alert("Error", getApiErrorMessage(err, "Failed to remove member"));
            } finally {
              setRemovingId(null);
            }
          },
        },
      ]
    );
  };

  const closeMemberView = () => {
    viewingRequestRef.current += 1;
    setSelectedMember(null);
    setMemberVisits([]);
    setViewingError(null);
    setViewingLoading(false);
  };

  const loadMemberTimeline = async (member: Member) => {
    const requestId = viewingRequestRef.current + 1;
    viewingRequestRef.current = requestId;
    setSelectedMember(member);
    setMemberVisits([]);
    setViewingError(null);
    setViewingLoading(true);
    if (member._id === user?.id) {
      setViewingError("You cannot view your own record as a care circle member.");
      setViewingLoading(false);
      return;
    }
    try {
      const res = await apiClient.get(`/api/care-circle/${member._id}/timeline`);
      if (viewingRequestRef.current !== requestId) return;
      if (!Array.isArray(res.data)) throw new Error("Invalid timeline response");
      setMemberVisits(res.data);
    } catch (err) {
      if (viewingRequestRef.current !== requestId) return;
      setViewingError(getApiErrorMessage(err, `Could not load ${member.name}'s reports.`));
    } finally {
      if (viewingRequestRef.current === requestId) setViewingLoading(false);
    }
  };

  const selectMember = (member: Member) => {
    void loadMemberTimeline(member);
  };

  const refreshCircle = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await loadCircle(false);
    setRefreshing(false);
  };

  if (selectedMember) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + spacing.xs }]}>
        <View style={styles.viewingBanner}>
          <Ionicons name="eye-outline" size={18} color={colors.primary} />
          <Text style={styles.viewingText}>Viewing: {selectedMember.name}'s health record</Text>
          <TouchableOpacity
            onPress={closeMemberView}
            accessibilityRole="button"
            accessibilityLabel={`Stop viewing ${selectedMember.name}'s record`}
            hitSlop={12}
          >
            <Ionicons name="close-circle" size={24} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <View style={styles.avatarRow}>
          <TouchableOpacity
            onPress={closeMemberView}
            accessibilityRole="button"
            accessibilityLabel="Back to your record"
          >
            <Avatar name={user?.name || "You"} size={48} isYou />
          </TouchableOpacity>
          <View style={styles.avatarSelected}>
            <Avatar name={selectedMember.name} size={48} imageUri={selectedMember.profilePicture} />
            <View style={styles.selectedDot} />
          </View>
          {members.filter((m) => m._id !== selectedMember._id).slice(0, 3).map((m) => (
            <TouchableOpacity
              key={m._id}
              onPress={() => selectMember(m)}
              accessibilityRole="button"
              accessibilityLabel={`View ${m.name}'s reports`}
            >
              <Avatar name={m.name} size={48} imageUri={m.profilePicture} />
            </TouchableOpacity>
          ))}
        </View>

        {viewingLoading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.stateText}>Loading {selectedMember.name}'s reports…</Text>
          </View>
        ) : viewingError ? (
          <View style={styles.stateContainer}>
            <Ionicons name="cloud-offline-outline" size={38} color={colors.statusError} />
            <Text style={styles.stateText}>{viewingError}</Text>
            {selectedMember._id !== user?.id ? (
              <Button
                title="Retry"
                onPress={() => selectMember(selectedMember)}
                style={styles.stateButton}
              />
            ) : null}
          </View>
        ) : memberVisits.length === 0 ? (
          <EmptyState
            icon="document-text-outline"
            title="No reports yet"
            message={`${selectedMember.name} hasn't added any reports that you can view`}
          />
        ) : (
          <FlatList
            data={memberVisits}
            keyExtractor={(item) => item._id}
            contentContainerStyle={styles.list}
            renderItem={({ item }) => {
              const tagStyle = TAG_COLORS[item.tag || "other"] || TAG_COLORS.other;
              const visitStatus = item.status || "ready";
              const statusConfig =
                visitStatus === "processing"
                  ? {
                      label: "Processing",
                      icon: "hourglass-outline" as const,
                      color: colors.statusProcessing,
                      bg: colors.statusProcessingBg,
                    }
                  : visitStatus === "failed"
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
              return (
                <TouchableOpacity
                  style={[styles.visitCard, shadow.sm]}
                  onPress={() => navigation.navigate("VisitDetail", { visitId: item._id })}
                  accessibilityRole="button"
                  accessibilityLabel={`Open report from ${item.doctorName || "unknown provider"} on ${
                    Number.isNaN(visitDate.getTime()) ? "unknown date" : visitDate.toLocaleDateString()
                  }`}
                >
                  <View style={[styles.visitIconContainer, { backgroundColor: tagStyle.bg }]}>
                    <Ionicons name="medical-outline" size={20} color={tagStyle.text} />
                  </View>
                  <View style={styles.visitContent}>
                    <Text style={styles.visitDoctorName}>{item.doctorName || "Unknown Provider"}</Text>
                    <Text style={styles.visitTag}>{tagLabels[item.tag || ""] || item.tag || "Other"}</Text>
                    <View style={styles.visitDateBadge}>
                      <Ionicons name="calendar-outline" size={12} color={colors.textSecondary} />
                      <Text style={styles.visitDateText}>
                        {Number.isNaN(visitDate.getTime())
                          ? "Unknown date"
                          : visitDate.toLocaleDateString("en-US", {
                              month: "short", day: "numeric", year: "numeric",
                            })}
                      </Text>
                    </View>
                    <Text style={styles.visitHospital}>{item.hospitalId?.name || "Unknown hospital"}</Text>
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
                    </View>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenHeader title="Care Circle" />

      {loading ? (
        <View style={styles.stateContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.stateText}>Loading your care circle…</Text>
        </View>
      ) : loadError && members.length === 0 && pendingRequests.length === 0 ? (
        <View style={styles.stateContainer}>
          <Ionicons name="cloud-offline-outline" size={40} color={colors.statusError} />
          <Text style={styles.stateText}>{loadError}</Text>
          <Button title="Retry" onPress={() => void loadCircle(true)} style={styles.stateButton} />
        </View>
      ) : (
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refreshCircle}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {loadError && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{loadError}</Text>
            <TouchableOpacity
              onPress={() => void loadCircle(false)}
              accessibilityRole="button"
              accessibilityLabel="Retry loading care circle"
            >
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {pendingRequests.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>PENDING REQUESTS</Text>
              <View style={styles.badgeCount}>
                <Text style={styles.badgeText}>{pendingRequests.length}</Text>
              </View>
            </View>
            {pendingRequests.map((req) => {
              const isBusy = Boolean(busyRequests[req._id]);
              const requesterName = req.requesterId?.name || "HealthLog user";
              return (
                <View key={req._id} style={[styles.requestCard, shadow.sm]}>
                  <Avatar
                    name={requesterName}
                    size={44}
                    imageUri={req.requesterId?.profilePicture}
                  />
                  <View style={styles.requestInfo}>
                    <Text style={styles.requestName}>{requesterName}</Text>
                    <Text style={styles.requestRole}>{req.role || "Family Member"}</Text>
                  </View>
                  <View style={styles.requestActions}>
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.approveBtn, isBusy && styles.disabledBtn]}
                      onPress={() => void handleRequest(req._id, "approve")}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={`Approve ${requesterName}'s request`}
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color={colors.statusReady} />
                      ) : (
                        <Ionicons name="checkmark" size={18} color={colors.statusReady} />
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.declineBtn, isBusy && styles.disabledBtn]}
                      onPress={() => void handleRequest(req._id, "decline")}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={`Decline ${requesterName}'s request`}
                    >
                      <Ionicons name="close" size={18} color={colors.statusError} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <View style={[styles.descriptionCard, shadow.sm]}>
          <View style={styles.descriptionIcon}>
            <Ionicons name="people-outline" size={32} color={colors.primary} />
          </View>
          <Text style={styles.descriptionText}>
            Approved members can view each other's health records. You can remove access at any time.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>INVITE TO YOUR CIRCLE</Text>
          <View style={styles.expiryRow}>
            <Text style={styles.expiryLabel}>Invite valid for</Text>
            <View style={styles.expiryOptions}>
              {EXPIRY_OPTIONS.map((option) => {
                const active = codeExpiry === option.days;
                return (
                  <TouchableOpacity
                    key={option.days}
                    style={[styles.expiryChip, active && styles.expiryChipActive]}
                    onPress={() => setCodeExpiry(option.days)}
                    disabled={generatingCode}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Invite valid for ${option.label}`}
                  >
                    <Text style={[styles.expiryChipText, active && styles.expiryChipTextActive]}>
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          {inviteCode ? (
            <View style={[styles.codeCard, shadow.sm]}>
              <View style={styles.codeHeader}>
                <Ionicons name="key-outline" size={20} color={colors.primary} />
                <Text style={styles.codeHeaderText}>Share this code</Text>
              </View>
              <View style={styles.codeDisplay}>
                <Text style={styles.codeText} selectable>{inviteCode.code}</Text>
              </View>
              <Text style={styles.codeExpiry}>
                {new Date(inviteCode.expiresAt).getTime() <= Date.now()
                  ? "This code has expired. Generate a new one."
                  : `Expires in ${inviteCode.expiresInDays} day${inviteCode.expiresInDays === 1 ? "" : "s"}`}
              </Text>
              <View style={styles.codeActions}>
                <TouchableOpacity
                  style={styles.codeActionBtn}
                  onPress={copyCode}
                  accessibilityRole="button"
                  accessibilityLabel="Copy invite code"
                >
                  <Ionicons name="copy-outline" size={18} color={colors.primary} />
                  <Text style={styles.codeActionText}>Copy Code</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.codeActionBtn, styles.shareActionBtn]}
                  onPress={() => void shareCode()}
                  accessibilityRole="button"
                  accessibilityLabel="Share invite link"
                >
                  <Ionicons name="share-outline" size={18} color={colors.textInverse} />
                  <Text style={[styles.codeActionText, { color: colors.textInverse }]}>Share Link</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                onPress={() => void generateCode()}
                style={styles.regenerateLink}
                disabled={generatingCode}
                accessibilityRole="button"
                accessibilityLabel="Generate a new invite code"
              >
                <Text style={[styles.regenerateText, generatingCode && styles.disabledText]}>
                  {generatingCode ? "Generating…" : "Generate New Code"}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={[styles.generateCard, shadow.sm]}>
              <Text style={styles.generateDesc}>
                Generate a code to invite family members or caregivers to your circle.
              </Text>
              <Button
                title="Generate Invite Code"
                onPress={() => void generateCode()}
                loading={generatingCode}
              />
            </View>
          )}
        </View>

        {members.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>ACTIVE MEMBERS</Text>
            {members.map((item) => {
              const isRemoving = removingId === item._id;
              return (
                <View key={item._id} style={[styles.memberCard, shadow.sm]}>
                  <TouchableOpacity
                    style={styles.memberMain}
                    onPress={() => selectMember(item)}
                    disabled={isRemoving}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${item.name}'s reports`}
                  >
                    <Avatar name={item.name} size={48} imageUri={item.profilePicture} />
                    <View style={styles.memberInfo}>
                      <Text style={styles.memberName}>{item.name}</Text>
                      <Text style={styles.memberRole}>{item.role || "Family Member"}</Text>
                    </View>
                  </TouchableOpacity>
                  <View style={styles.memberActions}>
                    <Ionicons name="lock-closed-outline" size={18} color={colors.textSecondary} />
                    <TouchableOpacity
                      onPress={() => removeMember(item)}
                      style={styles.removeBtn}
                      disabled={isRemoving}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${item.name} from care circle`}
                    >
                      {isRemoving ? (
                        <ActivityIndicator size="small" color={colors.statusError} />
                      ) : (
                        <Ionicons name="trash-outline" size={16} color={colors.statusError} />
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {members.length === 0 && (
          <EmptyState
            icon="people-outline"
            title="No members yet"
            message="Generate an invite code and share it with family members to get started"
          />
        )}

        <TouchableOpacity
          style={styles.joinLink}
          onPress={() => setShowJoinModal(true)}
          accessibilityRole="button"
          accessibilityLabel="Join a care circle with an invite code"
        >
          <Ionicons name="enter-outline" size={20} color={colors.primary} />
          <Text style={styles.joinLinkText}>Join a Care Circle</Text>
        </TouchableOpacity>

        <View style={styles.securityNotice}>
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.textSecondary} />
          <Text style={styles.securityText}>
            You control who can see your reports and can remove members at any time.
          </Text>
        </View>
      </ScrollView>
      )}

      <Modal
        visible={showJoinModal}
        transparent
        animationType="fade"
        onRequestClose={closeJoinModal}
      >
        <Pressable style={styles.modalOverlay} onPress={closeJoinModal}>
          <Pressable style={[styles.modalContent, shadow.lg]} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Join a Care Circle</Text>
            <Text style={styles.modalDesc}>
              Enter the invite code shared with you by the circle owner.
            </Text>
            <TextInput
              style={styles.codeInput}
              placeholder="e.g. HL-AB3F7K2X"
              placeholderTextColor={colors.textSecondary}
              value={joinCode}
              onChangeText={(text) => setJoinCode(text.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              maxLength={11}
              editable={!joinLoading}
              returnKeyType="done"
              onSubmitEditing={() => void joinCircle()}
            />
            <View style={styles.modalButtons}>
              <Button
                title="Join Circle"
                onPress={() => void joinCircle()}
                disabled={!joinCode.trim() || joinLoading}
                loading={joinLoading}
                style={styles.modalJoinBtn}
              />
              <Button
                title="Cancel"
                onPress={closeJoinModal}
                disabled={joinLoading}
                variant="ghost"
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: spacing.md, paddingBottom: spacing.xxl },
  section: { marginBottom: spacing.lg },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  sectionTitle: {
    ...typography.label, color: colors.textSecondary, letterSpacing: 0.5,
  },
  badgeCount: {
    backgroundColor: colors.statusError, borderRadius: radius.full,
    width: 20, height: 20, alignItems: "center", justifyContent: "center",
  },
  badgeText: { color: colors.textInverse, fontSize: 11, fontWeight: "700" },
  requestCard: {
    flexDirection: "row", alignItems: "center", backgroundColor: colors.surface,
    borderRadius: radius.card, padding: spacing.md, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border,
  },
  requestInfo: { flex: 1, marginLeft: spacing.sm },
  requestName: { ...typography.bodyMedium, color: colors.textPrimary },
  requestRole: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  requestActions: { flexDirection: "row", gap: spacing.xs },
  actionBtn: {
    width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center",
    borderWidth: 1,
  },
  approveBtn: { backgroundColor: colors.statusReadyBg, borderColor: colors.statusReady },
  declineBtn: { backgroundColor: colors.statusErrorBg, borderColor: colors.statusError },
  descriptionCard: {
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg,
    marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.border, alignItems: "center",
  },
  descriptionIcon: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primaryLight,
    alignItems: "center", justifyContent: "center", marginBottom: spacing.md,
  },
  descriptionText: {
    ...typography.body, color: colors.textSecondary, textAlign: "center", lineHeight: 22,
  },
  generateCard: {
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg,
    borderWidth: 1, borderColor: colors.border,
  },
  generateDesc: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.md, textAlign: "center" },
  codeCard: {
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg,
    borderWidth: 1, borderColor: colors.primary,
  },
  codeHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.md },
  codeHeaderText: { ...typography.bodyMedium, color: colors.primary },
  codeDisplay: {
    backgroundColor: colors.primaryLight, borderRadius: radius.sm, padding: spacing.md,
    alignItems: "center", marginBottom: spacing.sm,
  },
  codeText: { fontSize: 24, fontWeight: "700", color: colors.primary, letterSpacing: 2, fontFamily: "Courier" },
  codeExpiry: { ...typography.caption, color: colors.textSecondary, textAlign: "center", marginBottom: spacing.md },
  codeActions: { flexDirection: "row", gap: spacing.sm },
  codeActionBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs,
    padding: spacing.md, borderRadius: radius.card, borderWidth: 1, borderColor: colors.primary,
  },
  shareActionBtn: { backgroundColor: colors.primary },
  codeActionText: { ...typography.button, color: colors.primary },
  regenerateLink: { alignItems: "center", marginTop: spacing.md },
  regenerateText: { ...typography.caption, color: colors.textSecondary, textDecorationLine: "underline" },
  memberCard: {
    flexDirection: "row", alignItems: "center", backgroundColor: colors.surface,
    borderRadius: radius.card, padding: spacing.md, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border,
  },
  memberMain: { flex: 1, flexDirection: "row", alignItems: "center" },
  memberInfo: { flex: 1, marginLeft: spacing.sm },
  memberName: { ...typography.bodyMedium, color: colors.textPrimary },
  memberRole: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  memberActions: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  removeBtn: { padding: spacing.xs, minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" },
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
  disabledBtn: { opacity: 0.5 },
  disabledText: { opacity: 0.5 },
  expiryRow: { marginBottom: spacing.sm },
  expiryLabel: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs },
  expiryOptions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  expiryChip: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
    borderRadius: radius.full, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  expiryChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  expiryChipText: { ...typography.caption, color: colors.textSecondary },
  expiryChipTextActive: { color: colors.textInverse, fontWeight: "600" },
  joinLink: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm,
    padding: spacing.md, marginTop: spacing.sm,
  },
  joinLinkText: { ...typography.bodyMedium, color: colors.primary },
  securityNotice: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, marginTop: spacing.lg, paddingVertical: spacing.sm,
  },
  securityText: {
    ...typography.caption, color: colors.textSecondary, flex: 1, textAlign: "center",
  },
  list: { paddingBottom: spacing.xl },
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
  chipText: { ...typography.caption, fontWeight: "500" },
  visitHospital: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  viewingBanner: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.primaryLight,
    padding: spacing.md, borderRadius: radius.card, marginBottom: spacing.md, marginHorizontal: spacing.md,
  },
  viewingText: { ...typography.bodyMedium, color: colors.primary, fontWeight: "500", flex: 1 },
  avatarRow: {
    flexDirection: "row", alignItems: "flex-start", gap: spacing.md,
    paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider,
    marginBottom: spacing.md, marginHorizontal: spacing.md,
  },
  avatarSelected: { position: "relative" },
  selectedDot: {
    position: "absolute", bottom: -2, left: "50%", marginLeft: -4,
    width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary,
  },
  modalOverlay: {
    flex: 1, backgroundColor: colors.overlay, justifyContent: "center", alignItems: "center",
  },
  modalContent: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.xl,
    width: "85%",
  },
  modalTitle: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.sm },
  modalDesc: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.lg },
  codeInput: {
    borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.sm, padding: 16,
    fontSize: 20, color: colors.textPrimary, textAlign: "center", letterSpacing: 2,
    fontFamily: "Courier", marginBottom: spacing.lg,
  },
  modalButtons: { gap: spacing.sm },
  modalJoinBtn: { marginBottom: spacing.sm },
});

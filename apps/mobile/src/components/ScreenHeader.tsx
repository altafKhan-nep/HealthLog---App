import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Image } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spacing, typography, ThemeColors } from "../theme/tokens";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

interface ScreenHeaderProps {
  title: string;
  showBell?: boolean;
}

export function ScreenHeader({ title }: ScreenHeaderProps) {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const initials = user?.name
    ? user.name.trim().split(/\s+/).filter(Boolean).map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "U"
    : "U";

  return (
    <View style={[styles.header, { paddingTop: insets.top + spacing.xs }]}>
      <View style={styles.headerLeft}>
        <TouchableOpacity
          onPress={() => navigation.navigate("Profile")}
          style={styles.avatarButton}
          accessibilityRole="button"
          accessibilityLabel="Open profile"
          hitSlop={6}
        >
          {user?.profilePicture ? (
            <Image source={{ uri: user.profilePicture }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
          )}
        </TouchableOpacity>
        <Image
          source={require("../../assets/logo.png")}
          style={styles.headerLogo}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
      </View>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    marginBottom: spacing.md, paddingHorizontal: spacing.md,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flex: 1 },
  avatarButton: {},
  avatarImage: {
    width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: colors.primary,
  },
  avatarPlaceholder: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary,
    alignItems: "center", justifyContent: "center",
  },
  avatarInitials: { fontSize: 16, fontWeight: "600", color: colors.textInverse },
  headerLogo: { width: 28, height: 28 },
  title: { ...typography.heading, color: colors.textPrimary },
  bellButton: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border,
  },
});

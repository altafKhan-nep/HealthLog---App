import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Image } from "react-native";
import { typography, ThemeColors } from "../theme/tokens";
import { useTheme } from "../context/ThemeContext";

interface AvatarProps {
  name: string;
  size?: number;
  isYou?: boolean;
  imageUri?: string;
}

function getDisplayName(name: string): string {
  return (name || "").trim().replace(/\s+/g, " ") || "User";
}

function getInitials(name: string): string {
  const initials = getDisplayName(name)
    .split(" ")
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
  return initials || "U";
}

export function Avatar({ name, size = 48, isYou = false, imageUri }: AvatarProps) {
  const { colors } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const styles = makeStyles(colors);
  const displayName = getDisplayName(name);
  const bgColors = [colors.primary, "#7C5CBF", colors.statusError, colors.statusReady, colors.statusProcessing];
  const bgColor = bgColors[displayName.length % bgColors.length];
  const showImage = Boolean(imageUri) && !imageFailed;

  useEffect(() => {
    setImageFailed(false);
  }, [imageUri]);

  return (
    <View style={styles.wrapper}>
      {showImage ? (
        <Image
          source={{ uri: imageUri }}
          onError={() => setImageFailed(true)}
          style={[
            styles.avatar,
            styles.imageAvatar,
            { width: size, height: size, borderRadius: size / 2 },
          ]}
          accessibilityLabel={`${displayName}'s profile photo`}
        />
      ) : (
        <View
          style={[
            styles.avatar,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: bgColor,
            },
          ]}
          accessible
          accessibilityLabel={displayName}
        >
          <Text style={[styles.initials, { fontSize: size * 0.38 }]}>{getInitials(displayName)}</Text>
        </View>
      )}
      <Text style={styles.label} numberOfLines={1}>
        {isYou ? "You" : displayName.split(" ")[0]}
      </Text>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  wrapper: {
    alignItems: "center",
    marginRight: 12,
  },
  avatar: {
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  imageAvatar: {
    overflow: "hidden",
  },
  initials: {
    color: colors.textInverse,
    fontWeight: "600",
  },
  label: {
    ...typography.caption,
    color: colors.textSecondary,
    maxWidth: 56,
  },
});

import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { spacing, typography, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { Input } from "../../components/Input";
import { Button } from "../../components/Button";
import { useAuth } from "../../context/AuthContext";

export default function LoginScreen({ navigation }: any) {
  const { signIn } = useAuth();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();

  const handleLogin = async () => {
    if (loading) return;
    const normalizedEmail = email.trim().toLowerCase();
    let invalid = false;
    if (!normalizedEmail) {
      setEmailError("Email is required.");
      invalid = true;
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError("Enter a valid email address.");
      invalid = true;
    } else {
      setEmailError(undefined);
    }
    if (!password) {
      setPasswordError("Password is required.");
      invalid = true;
    } else {
      setPasswordError(undefined);
    }
    if (invalid) return;

    setLoading(true);
    try {
      const result = await signIn(normalizedEmail, password);
      if (result.error) {
        Alert.alert("Login Failed", result.error);
      }
    } catch {
      Alert.alert("Login Failed", "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.container}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.back}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>

          <View style={styles.iconCircle}>
            <Ionicons name="log-in-outline" size={36} color={colors.primary} />
          </View>

          <Text style={styles.title}>Welcome Back</Text>
          <Text style={styles.subtitle}>Sign in to your HealthLog account</Text>

          <View style={styles.form}>
            <Input
              label="Email"
              placeholder="you@example.com"
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                if (emailError) setEmailError(undefined);
              }}
              error={emailError}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              maxLength={254}
              editable={!loading}
            />
            <Input
              label="Password"
              placeholder="Your password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (passwordError) setPasswordError(undefined);
              }}
              error={passwordError}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="password"
              textContentType="password"
              maxLength={128}
              editable={!loading}
              returnKeyType="done"
              onSubmitEditing={() => void handleLogin()}
            />
            <Button
              title="Sign In"
              onPress={() => void handleLogin()}
              loading={loading}
              style={styles.submit}
            />
          </View>

          <TouchableOpacity
            style={styles.signupLink}
            onPress={() => navigation.navigate("SignUp")}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel="Create a new account"
          >
            <Text style={styles.signupText}>
              Don't have an account? <Text style={styles.signupBold}>Create one</Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
  },
  back: {
    marginBottom: spacing.lg,
    padding: spacing.xs,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.heading,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: spacing.xl,
  },
  form: {
    gap: spacing.xs,
  },
  submit: {
    marginTop: spacing.sm,
  },
  signupLink: {
    marginTop: spacing.xl,
    alignItems: "center",
  },
  signupText: {
    ...typography.body,
    color: colors.textSecondary,
  },
  signupBold: {
    color: colors.primary,
    fontWeight: "600",
  },
});

import AsyncStorage from "@react-native-async-storage/async-storage";

const PENDING_INVITE_KEY = "healthlog_pending_care_circle_invite";
const INVITE_CODE_PATTERN = /^HL-[A-Z2-9]{8}$/;

export async function savePendingInvite(code: string): Promise<void> {
  const normalized = code.trim().toUpperCase();
  if (!INVITE_CODE_PATTERN.test(normalized)) return;
  try {
    await AsyncStorage.setItem(PENDING_INVITE_KEY, normalized);
  } catch {
    // Deep-link invite can still be shown for the current app session.
  }
}

export async function consumePendingInvite(): Promise<string | null> {
  try {
    const stored = await AsyncStorage.getItem(PENDING_INVITE_KEY);
    if (!stored) return null;
    await AsyncStorage.removeItem(PENDING_INVITE_KEY);
    const normalized = stored.trim().toUpperCase();
    return INVITE_CODE_PATTERN.test(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function normalizeInviteCode(raw: string): string | null {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const normalized = decoded.trim().toUpperCase();
  return INVITE_CODE_PATTERN.test(normalized) ? normalized : null;
}

import axios from "axios";
import { Platform } from "react-native";

const configuredBaseUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, "");

const fallbackBaseUrl = Platform.select({
  web: "http://localhost:4000",
  android: "http://10.0.2.2:4000",
  default: "http://localhost:4000",
});

export const API_BASE_URL = configuredBaseUrl || fallbackBaseUrl || "http://localhost:4000";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

export function setAuthToken(token: string) {
  apiClient.defaults.headers.common.Authorization = `Bearer ${token}`;
}

export function clearAuthToken() {
  delete apiClient.defaults.headers.common.Authorization;
}

export function getApiErrorMessage(err: unknown, fallback: string): string {
  const error = err as { response?: { data?: { error?: unknown }; status?: number }; message?: string };
  const serverMessage = error?.response?.data?.error;
  if (typeof serverMessage === "string" && serverMessage.trim()) return serverMessage;
  if (error?.message === "Network Error") return "Cannot reach HealthLog. Check your connection and API URL.";
  if (error?.message) return error.message;
  return fallback;
}

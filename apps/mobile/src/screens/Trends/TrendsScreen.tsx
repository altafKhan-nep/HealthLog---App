import React, { useState, useCallback, useRef } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, Modal, Pressable,
  ActivityIndicator, Alert,
} from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Path, Circle, Line, Text as SvgText, G } from "react-native-svg";
import { spacing, typography, radius, shadow, ThemeColors } from "../../theme/tokens";
import { useTheme } from "../../context/ThemeContext";
import { apiClient, getApiErrorMessage } from "../../api/client";
import { ScreenHeader } from "../../components/ScreenHeader";
import { TrendCard } from "../../components/TrendCard";
import {
  classifyValue,
  parseReferenceRange,
  statusLabelFor,
  TrendStatus,
} from "../../utils/trends";

interface TestName {
  name: string;
  count: number;
}

interface TrendSummary {
  testName: string;
  value: number;
  unit: string;
  referenceRange: string;
  statusLabel: string;
  statusType: TrendStatus;
  sparklineData: number[];
  readingCount: number;
}

interface TrendPoint {
  date: string;
  value: number;
  unit: string;
  referenceRange: string;
  hospitalName: string;
  hospitalId: string;
}

const HOSPITAL_COLORS = [
  "#1B7A8C", "#C9483C", "#2E7D4F", "#D89B2A", "#7B3FA0",
  "#3B82F6", "#8B5CF6", "#10B981", "#F59E0B", "#EF4444",
];

const TEST_ICONS: Record<string, string> = {
  "blood pressure": "heart-outline",
  "glucose": "water-outline",
  "cholesterol": "heart-outline",
  "hemoglobin": "water-outline",
  "vitamin d": "sunny-outline",
  "resting hr": "heart-outline",
};

function getTestIcon(testName: string) {
  const lower = testName.toLowerCase();
  for (const [key, val] of Object.entries(TEST_ICONS)) {
    if (lower.includes(key)) return val;
  }
  return "pulse-outline";
}

function getStatusStyle(
  status: TrendStatus,
  palette: ThemeColors
): { label: string; color: string; bg: string } {
  switch (status) {
    case "normal":
      return { label: statusLabelFor(status), color: palette.statusReady, bg: palette.statusReadyBg };
    case "high":
      return { label: statusLabelFor(status), color: palette.statusError, bg: palette.statusErrorBg };
    case "low":
      return { label: statusLabelFor(status), color: palette.statusProcessing, bg: palette.statusProcessingBg };
    default:
      return { label: statusLabelFor(status), color: palette.textSecondary, bg: palette.divider };
  }
}

function formatDate(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatTick(value: number): string {
  if (Math.abs(value) >= 100) return String(Math.round(value));
  const rounded = Number(value.toFixed(2));
  return String(rounded);
}

function FullChart({ data, hospitalColors }: { data: TrendPoint[]; hospitalColors: Map<string, string> }) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const [availableWidth, setAvailableWidth] = useState(0);
  const chartWidth = Math.max(availableWidth, 240);
  const chartHeight = 200;
  const padding = { top: 20, right: 25, bottom: 35, left: 50 };
  const plotWidth = Math.max(chartWidth - padding.left - padding.right, 1);
  const plotHeight = chartHeight - padding.top - padding.bottom;

  const values = data.map((d) => d.value).filter(Number.isFinite);
  if (values.length === 0) {
    return (
      <View style={styles.chartContainer} onLayout={(e) => setAvailableWidth(e.nativeEvent.layout.width)}>
        <Text style={styles.noReadings}>No plottable readings</Text>
      </View>
    );
  }
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const spread = rawMax - rawMin || Math.max(Math.abs(rawMax) * 0.2, 1);
  const minVal = rawMin - spread * 0.15;
  const maxVal = rawMax + spread * 0.15;
  const range = maxVal - minVal || 1;

  const points = data.map((d, i) => ({
    x: padding.left + (i / Math.max(data.length - 1, 1)) * plotWidth,
    y: padding.top + plotHeight - ((d.value - minVal) / range) * plotHeight,
    color: hospitalColors.get(d.hospitalId) || colors.primary,
  }));
  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");

  const yTicks = 4;
  const yLines = Array.from({ length: yTicks + 1 }, (_, i) => {
    const val = minVal + (i / yTicks) * range;
    const y = padding.top + plotHeight - (i / yTicks) * plotHeight;
    return { val, y };
  });

  const parsedRange = parseReferenceRange(data[data.length - 1]?.referenceRange);
  const refLow = parsedRange?.min;
  const refHigh = parsedRange?.max;
  const inPlot = (v: number) => {
    const y = padding.top + plotHeight - ((v - minVal) / range) * plotHeight;
    return y >= padding.top && y <= padding.top + plotHeight ? y : null;
  };
  const refLowY = refLow !== undefined ? inPlot(refLow) : null;
  const refHighY = refHigh !== undefined ? inPlot(refHigh) : null;

  const labelStep = Math.max(1, Math.ceil(data.length / 6));
  const labels = data.map((d, i) => ({
    text: new Date(d.date).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    x: points[i].x,
    show: i === 0 || i === data.length - 1 || i % labelStep === 0,
  }));

  return (
    <View
      style={styles.chartContainer}
      onLayout={(e) => setAvailableWidth(e.nativeEvent.layout.width)}
    >
      {availableWidth > 0 && (
        <Svg width={chartWidth} height={chartHeight}>
          {yLines.map((tick, i) => (
            <G key={i}>
              <Line
                x1={padding.left} y1={tick.y}
                x2={chartWidth - padding.right} y2={tick.y}
                stroke={colors.border} strokeWidth={1} strokeDasharray="4,4"
              />
              <SvgText
                x={padding.left - 10} y={tick.y + 4}
                fontSize={11} fill={colors.textSecondary} textAnchor="end"
              >
                {formatTick(tick.val)}
              </SvgText>
            </G>
          ))}

          {refLowY !== null && (
            <Line
              x1={padding.left} y1={refLowY}
              x2={chartWidth - padding.right} y2={refLowY}
              stroke={colors.statusProcessing} strokeWidth={1} strokeDasharray="6,4" opacity={0.6}
            />
          )}
          {refHighY !== null && (
            <Line
              x1={padding.left} y1={refHighY}
              x2={chartWidth - padding.right} y2={refHighY}
              stroke={colors.statusError} strokeWidth={1} strokeDasharray="6,4" opacity={0.6}
            />
          )}

          <Path d={pathD} fill="none" stroke={colors.primary} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />

          {points.map((p, i) => (
            <Circle key={i} cx={p.x} cy={p.y} r={5} fill={p.color} stroke={colors.surface} strokeWidth={2} />
          ))}

          {labels.map((label, i) =>
            label.show ? (
              <SvgText
                key={`label-${i}`}
                x={label.x} y={chartHeight - 10}
                fontSize={10} fill={colors.textSecondary} textAnchor="middle"
              >
                {label.text}
              </SvgText>
            ) : null
          )}
        </Svg>
      )}
    </View>
  );
}

export default function TrendsScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const navigation = useNavigation<any>();
  const [summaries, setSummaries] = useState<TrendSummary[]>([]);
  const [testNames, setTestNames] = useState<TestName[]>([]);
  const [selectedTest, setSelectedTest] = useState<string | null>(null);
  const [trendData, setTrendData] = useState<TrendPoint[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailRequest = useRef(0);

  const fetchSummaries = useCallback(async () => {
    try {
      const res = await apiClient.get("/api/trends/summary");
      setSummaries(Array.isArray(res.data) ? res.data : []);
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load trends."));
    }
  }, []);

  const fetchTestNames = useCallback(async () => {
    try {
      const res = await apiClient.get("/api/trends");
      setTestNames(Array.isArray(res.data) ? res.data : []);
    } catch {
      // The summaries list is sufficient to populate the selector.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      Promise.all([fetchSummaries(), fetchTestNames()]).finally(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }, [fetchSummaries, fetchTestNames])
  );

  const selectTest = async (name: string) => {
    const requestId = ++detailRequest.current;
    setSelectedTest(name);
    setShowDropdown(false);
    setDetailError(null);
    setDetailLoading(true);
    setTrendData([]);
    try {
      const res = await apiClient.get(`/api/trends/${encodeURIComponent(name)}`);
      if (requestId !== detailRequest.current) return;
      setTrendData(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      if (requestId !== detailRequest.current) return;
      setDetailError(getApiErrorMessage(err, "Failed to load readings."));
    } finally {
      if (requestId === detailRequest.current) setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    detailRequest.current += 1;
    setSelectedTest(null);
    setTrendData([]);
    setDetailError(null);
    setDetailLoading(false);
  };

  const retryDetail = () => {
    if (selectedTest) void selectTest(selectedTest);
  };

  const getHospitalColor = (hospitalId: string) => {
    const uniqueIds = [...new Set(trendData.map((d) => d.hospitalId))];
    const idx = uniqueIds.indexOf(hospitalId);
    return HOSPITAL_COLORS[(idx >= 0 ? idx : 0) % HOSPITAL_COLORS.length];
  };

  const hospitalColorMap = new Map(
    [...new Set(trendData.map((d) => d.hospitalId))].map((id, i) => [id, HOSPITAL_COLORS[i % HOSPITAL_COLORS.length]])
  );
  const uniqueHospitals = [...new Set(trendData.map((d) => d.hospitalId))];
  const hospitalNameMap = new Map(trendData.map((d) => [d.hospitalId, d.hospitalName]));

  const latest = trendData[trendData.length - 1];
  const latestStatus = latest ? classifyValue(latest.value, latest.referenceRange) : "unknown";
  const status = latest ? getStatusStyle(latestStatus, colors) : null;
  const dateSpan =
    trendData.length >= 2
      ? `${formatDate(trendData[0].date)} – ${formatDate(trendData[trendData.length - 1].date)}`
      : null;

  const dropdownOptions = testNames.length > 0 ? testNames : summaries.map((s) => ({ name: s.testName, count: s.readingCount }));

  if (selectedTest) {
    return (
      <View style={styles.container}>
        <View style={styles.detailHeader}>
          <TouchableOpacity
            onPress={closeDetail}
            accessibilityRole="button"
            accessibilityLabel="Back to trends"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.detailTitle}>HealthLog</Text>
          <TouchableOpacity
            onPress={() =>
              Alert.alert(
                "About trends",
                "Trends are generated only from your processed reports. Reference ranges are informational; discuss abnormal results with your doctor."
              )
            }
            accessibilityRole="button"
            accessibilityLabel="About trends"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="help-circle-outline" size={26} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.fieldLabel}>Selected Metric</Text>
          <TouchableOpacity
            style={[styles.dropdown, shadow.sm]}
            onPress={() => setShowDropdown(true)}
            accessibilityRole="button"
            accessibilityLabel={`Selected metric ${selectedTest}. Change metric`}
          >
            <Text style={styles.dropdownText}>{selectedTest}</Text>
            <Ionicons name="chevron-down" size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          {detailLoading && (
            <View style={styles.stateBox}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.stateText}>Loading readings…</Text>
            </View>
          )}

          {!detailLoading && detailError && (
            <View style={styles.stateBox}>
              <Text style={styles.errorText}>{detailError}</Text>
              <TouchableOpacity style={styles.retryButton} onPress={retryDetail}>
                <Text style={styles.retryButtonText}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {!detailLoading && !detailError && latest && status && (
            <View style={[styles.trendSummaryCard, shadow.sm]}>
              <View style={styles.trendSummaryHeader}>
                <View style={styles.trendSummaryLeft}>
                  <Text style={styles.trendSummaryTitle}>Trend Over Time</Text>
                  {dateSpan ? <Text style={styles.trendSummaryRange}>{dateSpan}</Text> : null}
                  {latest.referenceRange ? (
                    <Text style={styles.trendSummaryRange}>
                      Reference: {latest.referenceRange}{latest.unit ? ` ${latest.unit}` : ""}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.trendSummaryRight}>
                  <Text style={[styles.trendSummaryValue, { color: status.color }]}>
                    {latest.value}
                  </Text>
                  <Text style={[styles.trendSummaryStatus, { color: status.color }]}>
                    {status.label} - Latest
                  </Text>
                </View>
              </View>

              {trendData.length >= 2 ? (
                <FullChart data={trendData} hospitalColors={hospitalColorMap} />
              ) : (
                <View style={styles.singleReading}>
                  <View style={styles.singleReadingIcon}>
                    <Ionicons name="analytics-outline" size={40} color={colors.primary} />
                  </View>
                  <Text style={styles.singleReadingText}>1 reading recorded</Text>
                </View>
              )}

              {uniqueHospitals.length > 1 && (
                <View style={styles.legend}>
                  {uniqueHospitals.map((hId, i) => (
                    <View key={hId} style={styles.legendItem}>
                      <View style={[styles.legendDot, { backgroundColor: HOSPITAL_COLORS[i % HOSPITAL_COLORS.length] }]} />
                      <Text style={styles.legendText}>{hospitalNameMap.get(hId)}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {!detailLoading && !detailError && (
            <View style={styles.readingsSection}>
              <Text style={styles.sectionTitle}>Recent Readings</Text>
              {trendData.length === 0 ? (
                <Text style={styles.noReadings}>No readings available</Text>
              ) : (
                trendData.slice().reverse().map((item, i) => {
                  const dotColor = getHospitalColor(item.hospitalId);
                  const itemStatus = classifyValue(item.value, item.referenceRange);
                  const itemStyle = getStatusStyle(itemStatus, colors);
                  const testIcon = getTestIcon(selectedTest || "");
                  return (
                    <View key={`${item.date}-${i}`} style={[styles.readingRow, shadow.sm]}>
                      <View style={[styles.readingIcon, { backgroundColor: itemStyle.bg }]}>
                        <Ionicons name={testIcon as any} size={20} color={itemStyle.color} />
                      </View>
                      <View style={styles.readingContent}>
                        <Text style={styles.readingDate}>{formatDate(item.date)}</Text>
                        <View style={styles.readingHospitalRow}>
                          <View style={[styles.readingHospitalDot, { backgroundColor: dotColor }]} />
                          <Text style={styles.readingHospital} numberOfLines={1}>{item.hospitalName}</Text>
                        </View>
                      </View>
                      <View style={styles.readingRight}>
                        <Text style={styles.readingValue}>
                          {item.value}{item.unit ? ` ${item.unit}` : ""}
                        </Text>
                        <View style={[styles.statusBadgeSmall, { backgroundColor: itemStyle.bg }]}>
                          <Text style={[styles.statusTextSmall, { color: itemStyle.color }]}>{itemStyle.label}</Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          )}
        </ScrollView>

        <Modal
          visible={showDropdown}
          transparent
          animationType="fade"
          onRequestClose={() => setShowDropdown(false)}
        >
          <Pressable style={styles.modalOverlay} onPress={() => setShowDropdown(false)}>
            <Pressable style={[styles.modalContent, shadow.lg]} onPress={() => {}}>
              <Text style={styles.modalTitle}>Select Metric</Text>
              <ScrollView>
                {dropdownOptions.map((item) => (
                  <TouchableOpacity
                    key={item.name}
                    style={[styles.modalItem, selectedTest === item.name && styles.modalItemSelected]}
                    onPress={() => selectTest(item.name)}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.modalItemText, selectedTest === item.name && styles.modalItemTextSelected]}>
                      {item.name}
                    </Text>
                    {selectedTest === item.name && (
                      <Ionicons name="checkmark" size={20} color={colors.primary} />
                    )}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenHeader title="HealthLog" />

      <View style={styles.trendHeader}>
        <View style={styles.trendHeaderIcon}>
          <Ionicons name="trending-up" size={22} color={colors.primary} />
        </View>
        <Text style={styles.trendTitle}>My Trends</Text>
      </View>

      {loading && summaries.length === 0 ? (
        <View style={styles.emptyContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.stateText}>Loading your trends…</Text>
        </View>
      ) : error && summaries.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconContainer}>
              <Ionicons name="cloud-offline-outline" size={44} color={colors.statusError} />
            </View>
            <Text style={styles.emptyTitle}>Couldn't load trends</Text>
            <Text style={styles.emptyMessage}>{error}</Text>
            <TouchableOpacity
              style={styles.addReadingButton}
              onPress={() => {
                setLoading(true);
                Promise.all([fetchSummaries(), fetchTestNames()]).finally(() => setLoading(false));
              }}
            >
              <Text style={styles.addReadingText}>Try Again</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : summaries.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconContainer}>
              <Ionicons name="bar-chart" size={48} color={colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>No Trends Yet</Text>
            <Text style={styles.emptyMessage}>
              Add a report with test results and HealthLog will chart your measurements over time.
            </Text>
            <TouchableOpacity
              style={styles.addReadingButton}
              onPress={() => navigation.navigate("AddReport")}
            >
              <Ionicons name="add" size={20} color={colors.textInverse} />
              <Text style={styles.addReadingText}>Add Report</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <FlatList
          data={summaries}
          keyExtractor={(item) => item.testName}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            error ? (
              <View style={styles.banner}>
                <Text style={styles.bannerText}>{error}</Text>
              </View>
            ) : null
          }
          renderItem={({ item }) => (
            <TrendCard
              icon={getTestIcon(item.testName)}
              label={item.testName}
              value={item.value}
              unit={item.unit}
              subtitle={item.readingCount > 1 ? `Latest of ${item.readingCount}` : "Latest"}
              statusLabel={item.statusLabel}
              statusType={item.statusType}
              sparklineData={item.sparklineData}
              onPress={() => selectTest(item.testName)}
            />
          )}
        />
      )}
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: spacing.md, paddingBottom: spacing.xxl },
  detailHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: spacing.md, paddingTop: spacing.xxl + spacing.md, paddingBottom: spacing.md,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  detailTitle: { ...typography.heading, color: colors.primary },
  fieldLabel: { ...typography.label, color: colors.textSecondary, marginBottom: spacing.sm, marginTop: spacing.sm },
  dropdown: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md,
    marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.border,
  },
  dropdownText: { ...typography.bodyMedium, color: colors.textPrimary, flex: 1 },
  stateBox: {
    alignItems: "center", justifyContent: "center", padding: spacing.lg,
    backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border,
  },
  stateText: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  errorText: { ...typography.body, color: colors.statusError, textAlign: "center" },
  retryButton: {
    marginTop: spacing.md, backgroundColor: colors.primary, borderRadius: radius.sm,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.lg,
  },
  retryButtonText: { ...typography.label, color: colors.textInverse },
  trendSummaryCard: {
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg,
    marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.border,
  },
  trendSummaryHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start",
    marginBottom: spacing.md,
  },
  trendSummaryLeft: { flex: 1, paddingRight: spacing.sm },
  trendSummaryTitle: { ...typography.subheading, color: colors.textPrimary },
  trendSummaryRange: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  trendSummaryRight: { alignItems: "flex-end" },
  trendSummaryValue: { fontSize: 36, fontWeight: "700", color: colors.textPrimary },
  trendSummaryStatus: { ...typography.caption, fontWeight: "600", marginTop: 2 },
  chartContainer: { alignItems: "stretch", marginTop: spacing.sm },
  singleReading: { alignItems: "center", paddingVertical: spacing.xl },
  singleReadingIcon: {
    width: 80, height: 80, borderRadius: 40, backgroundColor: colors.primaryLight,
    alignItems: "center", justifyContent: "center", marginBottom: spacing.md,
  },
  singleReadingText: { ...typography.body, color: colors.textSecondary },
  legend: {
    flexDirection: "row", flexWrap: "wrap", gap: spacing.md,
    marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { ...typography.caption, color: colors.textSecondary },
  readingsSection: { marginTop: spacing.sm },
  sectionTitle: { ...typography.subheading, color: colors.textPrimary, marginBottom: spacing.md },
  noReadings: { ...typography.body, color: colors.textSecondary, textAlign: "center", paddingVertical: spacing.lg },
  readingRow: {
    flexDirection: "row", alignItems: "center", backgroundColor: colors.surface,
    borderRadius: radius.card, padding: spacing.md, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border,
  },
  readingIcon: {
    width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    marginRight: spacing.md,
  },
  readingContent: { flex: 1, paddingRight: spacing.sm },
  readingDate: { ...typography.bodyMedium, color: colors.textPrimary, fontWeight: "600" },
  readingHospitalRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  readingHospitalDot: { width: 6, height: 6, borderRadius: 3 },
  readingHospital: { ...typography.caption, color: colors.textSecondary, flexShrink: 1 },
  readingRight: { alignItems: "flex-end", gap: 4 },
  readingValue: { fontSize: 18, fontWeight: "700", color: colors.textPrimary },
  statusBadgeSmall: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: spacing.sm + 2, paddingVertical: 4, borderRadius: radius.full,
  },
  statusTextSmall: { ...typography.caption, fontWeight: "600", fontSize: 12 },
  trendHeader: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    paddingHorizontal: spacing.md, marginBottom: spacing.md,
  },
  trendHeaderIcon: {
    width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primaryLight,
    alignItems: "center", justifyContent: "center",
  },
  trendTitle: { ...typography.heading, color: colors.textPrimary },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
  banner: {
    backgroundColor: colors.statusErrorBg, borderRadius: radius.sm, padding: spacing.sm,
    marginBottom: spacing.md,
  },
  bannerText: { ...typography.caption, color: colors.statusError },
  emptyContainer: {
    flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.xl,
  },
  emptyCard: {
    backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.xl,
    alignItems: "center", borderWidth: 1, borderColor: colors.border,
  },
  emptyIconContainer: {
    width: 80, height: 80, borderRadius: 40, backgroundColor: colors.primaryLight,
    alignItems: "center", justifyContent: "center", marginBottom: spacing.md,
  },
  emptyTitle: { ...typography.subheading, color: colors.textPrimary, marginBottom: spacing.sm },
  emptyMessage: { ...typography.body, color: colors.textSecondary, textAlign: "center", marginBottom: spacing.lg },
  addReadingButton: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: colors.primary, borderRadius: radius.card, paddingVertical: spacing.md, paddingHorizontal: spacing.lg,
  },
  addReadingText: { ...typography.button, color: colors.textInverse },
  modalOverlay: {
    flex: 1, backgroundColor: colors.overlay, justifyContent: "center", alignItems: "center",
  },
  modalContent: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg,
    width: "80%", maxHeight: "60%",
  },
  modalTitle: { ...typography.subheading, color: colors.textPrimary, marginBottom: spacing.md },
  modalItem: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  modalItemSelected: { backgroundColor: colors.primaryLight, marginHorizontal: -spacing.md, paddingHorizontal: spacing.md, borderRadius: radius.sm },
  modalItemText: { ...typography.body, color: colors.textPrimary },
  modalItemTextSelected: { color: colors.primary, fontWeight: "600" },
});

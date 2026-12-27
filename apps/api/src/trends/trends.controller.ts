import { Response } from "express";
import mongoose from "mongoose";
import { Visit } from "../visits/visit.model";
import { AuthedRequest } from "../middleware/requireAuth";
import { classifyValue, isNonEmptyString } from "../utils/validation";

/** Canonicalize a biomarker name so equivalent names merge (e.g. "SGOT / AST" -> "AST"). */
function normalizeTestName(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const last = raw.toLowerCase().split(/[/,;&|]/).pop() || "";
  return last
    .replace(/[()]/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b(hb%|hb)\b/g, "hemoglobin")
    .replace(/\b(sgpt|sgot|alat|asat)\b/g, (m: string) =>
      m === "sgot" || m === "asat" ? "ast" : "alt"
    );
}

function numericValue(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** GET /api/trends — list all test names the user has data for */
export async function listTestNames(req: AuthedRequest, res: Response) {
  try {
    const userId = new mongoose.Types.ObjectId(req.userId);

    const rows = await Visit.aggregate([
      { $match: { userId, status: "ready" } },
      { $unwind: "$extractedFields.testResults" },
      { $project: { _id: 0, testName: "$extractedFields.testResults.testName" } },
    ]);

    const countMap = new Map<string, number>();
    for (const r of rows) {
      const name = normalizeTestName(r.testName);
      if (!name) continue;
      countMap.set(name, (countMap.get(name) || 0) + 1);
    }

    const names = Array.from(countMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    return res.json(names);
  } catch (err) {
    console.error("[trends] list error:", err);
    return res.status(500).json({ error: "Failed to fetch test names" });
  }
}

/** GET /api/trends/summary — all test summaries with latest value, status, sparkline */
export async function getTrendsSummary(req: AuthedRequest, res: Response) {
  try {
    const userId = new mongoose.Types.ObjectId(req.userId);

    const result = await Visit.aggregate([
      { $match: { userId, status: "ready" } },
      { $unwind: "$extractedFields.testResults" },
      {
        $project: {
          _id: 0,
          testName: "$extractedFields.testResults.testName",
          value: "$extractedFields.testResults.value",
          unit: "$extractedFields.testResults.unit",
          referenceRange: "$extractedFields.testResults.referenceRange",
          date: "$visitDate",
          createdAt: "$createdAt",
          visitId: "$_id",
          hospitalId: "$hospitalId",
        },
      },
      { $sort: { date: -1, createdAt: -1, visitId: -1 } },
      {
        $lookup: {
          from: "hospitals",
          localField: "hospitalId",
          foreignField: "_id",
          as: "hospital",
          pipeline: [{ $project: { _id: 0, name: 1 } }],
        },
      },
      { $unwind: { path: "$hospital", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          testName: 1,
          value: 1,
          unit: 1,
          referenceRange: 1,
          date: 1,
          hospitalName: { $ifNull: ["$hospital.name", "Unknown"] },
        },
      },
    ]);

    const testMap = new Map<string, any[]>();
    for (const item of result) {
      if (!item.testName) continue;
      const key = normalizeTestName(item.testName);
      if (!key) continue;
      if (!testMap.has(key)) testMap.set(key, []);
      testMap.get(key)!.push(item);
    }

    const summaries = Array.from(testMap.entries())
      .map(([testName, readings]) => {
        const numericReadings = readings
          .map((r) => ({ ...r, numeric: numericValue(r.value) }))
          .filter((r) => r.numeric !== null);
        if (numericReadings.length === 0) return null;

        const latest = numericReadings[0];
        const sparklineData = numericReadings.slice(0, 10).reverse().map((r) => r.numeric as number);
        const statusType = classifyValue(latest.numeric as number, latest.referenceRange);
        const statusLabel =
          statusType === "normal" ? "Normal" : statusType === "high" ? "High" : statusType === "low" ? "Low" : "Unknown";

        return {
          testName,
          value: latest.numeric,
          unit: latest.unit || "",
          referenceRange: latest.referenceRange || "",
          statusLabel,
          statusType,
          sparklineData,
          readingCount: numericReadings.length,
        };
      })
      .filter(Boolean);

    return res.json(summaries);
  } catch (err) {
    console.error("[trends] summary error:", err);
    return res.status(500).json({ error: "Failed to fetch trends summary" });
  }
}

/** GET /api/trends/:testName — time series for a specific test */
export async function getTrendData(req: AuthedRequest, res: Response) {
  try {
    const { testName } = req.params;
    if (!isNonEmptyString(testName) || testName.length > 150) {
      return res.status(400).json({ error: "Invalid test name" });
    }

    const userId = new mongoose.Types.ObjectId(req.userId);
    const normalizedTarget = normalizeTestName(testName);
    if (!normalizedTarget) return res.status(400).json({ error: "Invalid test name" });

    const visits = await Visit.aggregate([
      { $match: { userId, status: "ready" } },
      {
        $project: {
          _id: 0,
          visitDate: 1,
          createdAt: 1,
          hospitalId: 1,
          testResults: { $ifNull: ["$extractedFields.testResults", []] },
        },
      },
      { $unwind: "$testResults" },
      { $sort: { visitDate: 1, createdAt: 1 } },
      {
        $lookup: {
          from: "hospitals",
          localField: "hospitalId",
          foreignField: "_id",
          as: "hospital",
          pipeline: [{ $project: { _id: 1, name: 1 } }],
        },
      },
      { $unwind: { path: "$hospital", preserveNullAndEmptyArrays: true } },
    ]);

    const result: any[] = [];
    for (const v of visits) {
      const tr = v.testResults;
      if (!tr || normalizeTestName(tr.testName) !== normalizedTarget) continue;
      const value = numericValue(tr.value);
      if (value === null) continue;
      result.push({
        date: v.visitDate,
        value,
        unit: tr.unit || "",
        referenceRange: tr.referenceRange || "",
        hospitalName: v.hospital?.name || "Unknown",
        hospitalId: v.hospital?._id,
      });
    }

    return res.json(result);
  } catch (err) {
    console.error("[trends] data error:", err);
    return res.status(500).json({ error: "Failed to fetch trend data" });
  }
}

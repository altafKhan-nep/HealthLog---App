import mongoose from "mongoose";
// @ts-expect-error - pdf-parse ships without bundled TypeScript types
import pdfParse from "pdf-parse";
import { Visit } from "./visit.model";
import {
  extractTextFromImage,
  extractReportFields,
  generatePlainLanguageSummary,
} from "../careCircle/config/groq";

const OWNER_FETCH_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;
const MAX_CONCURRENCY = Math.max(
  1,
  Math.min(4, Number(process.env.REPORT_WORKER_CONCURRENCY) || 2)
);

export interface ReportJob {
  visitId: string;
  fileUrl: string;
  fileType: string;
  version: number;
  fileBuffer?: Buffer;
}

const queue: ReportJob[] = [];
const activeKeys = new Set<string>();
let activeCount = 0;

function jobKey(job: ReportJob): string {
  return `${job.visitId}:${job.version}:${job.fileUrl}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchFileBuffer(url: string): Promise<Buffer> {
  if (!/^https:\/\//i.test(url) && !/^http:\/\//i.test(url)) {
    throw new Error("Unsupported attachment URL");
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(OWNER_FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Failed to fetch attachment (${response.status})`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function writeResult(
  visitId: string,
  version: number,
  set: Record<string, unknown>
): Promise<boolean> {
  const result = await Visit.updateOne(
    { _id: visitId, processingVersion: version },
    { $set: { ...set, status: "ready" } }
  );
  return result.matchedCount > 0;
}

async function processReportOnce(job: ReportJob): Promise<void> {
  const visit = await Visit.findOne({ _id: job.visitId, processingVersion: job.version })
    .select("doctorName")
    .lean();
  if (!visit) return; // Deleted or superseded by a newer upload/delete.

  let ocrText = "";

  if (job.fileType === "application/pdf" || job.fileType === "pdf") {
    console.log("[pipeline] processing PDF...");
    const buffer = job.fileBuffer ?? (await fetchFileBuffer(job.fileUrl));
    const pdfData = await pdfParse(buffer);
    ocrText = pdfData.text || "";
    console.log("[pipeline] PDF text extracted:", ocrText.length, "chars");
  } else {
    const buffer = job.fileBuffer ?? (await fetchFileBuffer(job.fileUrl));
    const base64 = buffer.toString("base64");
    ocrText = await extractTextFromImage(base64, job.fileType);
  }

  if (!ocrText.trim()) {
    await writeResult(job.visitId, job.version, {
      extractedFields: {
        diagnosis: null,
        medication: null,
        plainLanguageSummary: job.fileType.includes("pdf")
          ? "PDF uploaded successfully. Text extraction returned no content. You can view the PDF in the visit details."
          : "Report photo uploaded successfully. AI text extraction is not available for this image type. You can view the photo in the visit details.",
        testResults: [],
      },
    });
    console.log("[pipeline] no text extracted, saved as ready");
    return;
  }

  const extractedFields = await extractReportFields(ocrText);
  const plainLanguageSummary = await generatePlainLanguageSummary(ocrText, extractedFields);

  const set: Record<string, unknown> = {
    extractedFields: {
      diagnosis: extractedFields.diagnosis,
      medication: extractedFields.medication,
      plainLanguageSummary,
      testResults: extractedFields.testResults,
    },
  };
  if (!visit.doctorName && extractedFields.doctorName) {
    set.doctorName = extractedFields.doctorName.slice(0, 150);
  }

  await writeResult(job.visitId, job.version, set);
  console.log("[pipeline] processing complete, status: ready");
}

async function processJob(job: ReportJob): Promise<void> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await processReportOnce(job);
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[pipeline] attempt ${attempt}/${MAX_ATTEMPTS} failed:`, message);
      if (attempt < MAX_ATTEMPTS) {
        await delay(1000 * 2 ** (attempt - 1));
      }
    }
  }

  // All attempts failed: leave a friendly fallback only if this job is still
  // the latest version for the visit (never overwrite a newer upload).
  try {
    await writeResult(job.visitId, job.version, {
      extractedFields: {
        diagnosis: null,
        medication: null,
        plainLanguageSummary:
          "Report uploaded. AI processing encountered an error. Please consult your doctor for interpretation.",
        testResults: [],
      },
    });
  } catch (err) {
    console.error("[pipeline] failed to persist fallback result:", err);
  }
}

function pump(): void {
  while (activeCount < MAX_CONCURRENCY && queue.length > 0) {
    const job = queue.shift()!;
    activeCount++;
    void processJob(job)
      .catch((err) => console.error("[pipeline] unexpected job error:", err))
      .finally(() => {
        activeCount--;
        activeKeys.delete(jobKey(job));
        pump();
      });
  }
}

/**
 * Queue AI processing for a visit report. Jobs are de-duplicated by
 * visit/version/attachment and limited to a small in-process concurrency so a
 * burst of uploads cannot exhaust memory or Groq rate limits. Stale jobs are
 * harmless: every write is guarded by the visit's processingVersion.
 */
export function enqueueReportProcessing(job: ReportJob): void {
  const key = jobKey(job);
  if (activeKeys.has(key)) return;
  activeKeys.add(key);
  queue.push({ ...job });
  pump();
}

/**
 * Re-enqueue visits left in "processing" after a restart/crash so users are
 * not stuck on a spinner forever. Uses the stored attachment URL (works
 * because it is a public secure_url; files are fetched lazily per job).
 */
export async function recoverPendingReports(): Promise<number> {
  const stuck = await Visit.find({
    status: "processing",
    "attachments.0": { $exists: true },
  })
    .select("_id processingVersion attachments")
    .lean();

  let enqueued = 0;
  for (const visit of stuck) {
    if (!mongoose.isValidObjectId(visit._id)) continue;
    const attachments = visit.attachments || [];
    const attachment = attachments[attachments.length - 1];
    if (!attachment?.fileUrl || !attachment?.fileType) continue;
    enqueueReportProcessing({
      visitId: String(visit._id),
      fileUrl: attachment.fileUrl,
      fileType: attachment.fileType,
      version: visit.processingVersion ?? 0,
    });
    enqueued++;
  }
  if (enqueued > 0) console.log(`[pipeline] re-queued ${enqueued} pending report(s)`);
  return enqueued;
}

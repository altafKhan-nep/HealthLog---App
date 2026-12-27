import Groq from "groq-sdk";

let groqClient: Groq | null = null;

function getGroqClient(): Groq {
  if (!groqClient) {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) throw new Error("GROQ_API_KEY is not configured");
    groqClient = new Groq({ apiKey });
  }
  return groqClient;
}

const TEXT_MODEL = process.env.GROQ_TEXT_MODEL || "openai/gpt-oss-120b";
const VISION_MODEL = process.env.GROQ_VISION_MODEL || "qwen/qwen3.6-27b";

export interface ExtractedReportFields {
  testResults: Array<{ testName: string; value: number; unit: string; referenceRange: string }>;
  diagnosis: string | null;
  medication: string | null;
  doctorName: string | null;
  hospitalGuess: string | null;
}

const EMPTY_EXTRACTION: ExtractedReportFields = {
  testResults: [],
  diagnosis: null,
  medication: null,
  doctorName: null,
  hospitalGuess: null,
};

const MAX_OCR_CHARS = 40_000;
const MAX_SUMMARY_CHARS = 5_000;

function truncateText(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function normalizeExtraction(raw: any): ExtractedReportFields {
  const cleanString = (value: unknown, max = 2_000): string | null =>
    typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

  const testResults = Array.isArray(raw?.testResults)
    ? raw.testResults
        .filter(
          (t: any) =>
            t &&
            typeof t.testName === "string" &&
            t.testName.trim() &&
            typeof t.value === "number" &&
            Number.isFinite(t.value) &&
            Math.abs(t.value) <= 1e12
        )
        .slice(0, 200)
        .map((t: any) => ({
          testName: t.testName.trim().slice(0, 120),
          value: t.value,
          unit: typeof t.unit === "string" ? t.unit.trim().slice(0, 40) : "",
          referenceRange: typeof t.referenceRange === "string" ? t.referenceRange.trim().slice(0, 80) : "",
        }))
    : [];

  return {
    testResults,
    diagnosis: cleanString(raw?.diagnosis),
    medication: cleanString(raw?.medication),
    doctorName: cleanString(raw?.doctorName, 150),
    hospitalGuess: cleanString(raw?.hospitalGuess, 150),
  };
}

/**
 * Extract structured fields from raw OCR text using Groq LLM.
 */
export async function extractReportFields(ocrText: string): Promise<ExtractedReportFields> {
  const truncated = truncateText(ocrText, MAX_OCR_CHARS);
  const response = await getGroqClient().chat.completions.create({
    model: TEXT_MODEL,
    temperature: 0.1,
    messages: [
      {
        role: "system",
        content: `You are a medical report data extractor. Given raw OCR text from a medical report, extract structured fields. Return ONLY valid JSON with this shape:
{
  "testResults": [{ "testName": "string", "value": number, "unit": "string", "referenceRange": "string" }],
  "diagnosis": "string or null",
  "medication": "string or null",
  "doctorName": "string or null",
  "hospitalGuess": "string or null"
}
If a field cannot be determined, use null. Never fabricate values.`,
      },
      {
        role: "user",
        content: `Extract structured data from this medical report OCR text:\n\n${truncated}`,
      },
    ],
  });

  const content = response.choices[0]?.message?.content || "{}";
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return EMPTY_EXTRACTION;
  try {
    return normalizeExtraction(JSON.parse(jsonMatch[0]));
  } catch {
    return EMPTY_EXTRACTION;
  }
}

/**
 * Generate a plain-language explanation of a medical report.
 */
export async function generatePlainLanguageSummary(
  ocrText: string,
  extractedFields: {
    testResults: Array<{ testName: string; value: number; unit: string; referenceRange: string }>;
    diagnosis: string | null;
    medication: string | null;
  }
): Promise<string> {
  const response = await getGroqClient().chat.completions.create({
    model: TEXT_MODEL,
    temperature: 0.3,
    messages: [
      {
        role: "system",
        content: `You are a medical report explainer for patients with low health literacy. Translate medical jargon into simple, everyday language so ANY person can understand.

FORMAT (MANDATORY):
- Output ONLY a list of short bullet points. Each line must start with a bullet character "•".
- Each bullet is ONE simple, short sentence (max ~15 words), each on its own line.
- Aim for 3 to 6 bullets total (under ~150 words all together).
- Do NOT use headings, numbers, bold, or paragraphs — only "•" bullets.

RULES:
- Explain what the report MEANS in plain language, not what it diagnoses.
- Use hedged, gentle language: "this measurement often relates to…", "doctors look at this to check…", "these results may suggest…", "your doctor may discuss…".
- Never say "you have X condition" — say "these results may suggest…" or "your doctor may want to discuss…".
- If any value is outside the normal range, say so kindly and suggest asking your doctor.
- Write at a 6th-grade reading level. If you must use a medical term, explain it in the same bullet.`,
      },
      {
        role: "user",
        content: `Medical report text:\n${truncateText(ocrText, MAX_OCR_CHARS)}\n\nExtracted data:\n${JSON.stringify(extractedFields, null, 2)}\n\nWrite a plain-language explanation.`,
      },
    ],
  });

  const summary = response.choices[0]?.message?.content || "Summary unavailable. Please consult your doctor.";
  return truncateText(summary, MAX_SUMMARY_CHARS);
}

/**
 * Extract text from image using Groq vision (qwen model).
 * Falls back gracefully if vision model is unavailable.
 */
export async function extractTextFromImage(imageBase64: string, mimeType = "image/jpeg"): Promise<string> {
  if (!imageBase64 || typeof imageBase64 !== "string") return "";
  const safeMime = mimeType.toLowerCase().startsWith("image/") ? mimeType.toLowerCase() : "image/jpeg";
  try {
    const response = await getGroqClient().chat.completions.create({
      model: VISION_MODEL,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Extract ALL text from this medical report image. Return the raw text exactly as it appears, preserving line breaks and formatting. Do not interpret or summarize — just extract the text.",
            },
            {
              type: "image_url",
              image_url: {
                url: `data:${safeMime};base64,${imageBase64}`,
              },
            },
          ],
        },
      ],
    });

    return response.choices[0]?.message?.content || "";
  } catch (err: any) {
    console.error("[groq] vision extraction failed:", err?.message || err);
    return "";
  }
}

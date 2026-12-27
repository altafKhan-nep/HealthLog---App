const MIN_JWT_SECRET_LENGTH = 32;

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must be set and at least ${MIN_JWT_SECRET_LENGTH} characters long`);
  }
  return secret;
}

export function getPublicBaseUrl(fallbackOrigin?: string): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim();
  const base = configured || fallbackOrigin || `http://localhost:${process.env.PORT || 4000}`;
  return base.replace(/\/$/, "");
}

export function assertServerConfig(): void {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set — check your .env file");
  }
  getJwtSecret();

  const missingOptional = [
    ["CLOUDINARY_CLOUD_NAME", process.env.CLOUDINARY_CLOUD_NAME],
    ["CLOUDINARY_API_KEY", process.env.CLOUDINARY_API_KEY],
    ["CLOUDINARY_API_SECRET", process.env.CLOUDINARY_API_SECRET],
    ["GROQ_API_KEY", process.env.GROQ_API_KEY],
  ].filter(([, value]) => !value || String(value).startsWith("your_"));

  if (missingOptional.length > 0) {
    console.warn(
      `[config] Missing or placeholder credentials: ${missingOptional.map(([k]) => k).join(", ")}. ` +
        "Uploads and AI processing will fail until these are configured."
    );
  }
}

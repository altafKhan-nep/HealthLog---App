import { v2 as cloudinary } from "cloudinary";

let configured = false;

function ensureCloudinaryConfig() {
  if (configured) return;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary credentials are not configured");
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
  configured = true;
}

/**
 * Upload a file buffer to Cloudinary and return the secure URL.
 * Used for report photo/PDF uploads.
 */
export async function uploadToCloudinary(
  fileBuffer: Buffer,
  fileType: string,
  folder = "healthlog/attachments"
): Promise<{ url: string; publicId: string }> {
  ensureCloudinaryConfig();
  const resourceType = fileType.startsWith("image/") ? "image" : "raw";

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      { folder, resource_type: resourceType },
      (error, result) => {
        if (error) return reject(error);
        if (!result) return reject(new Error("Cloudinary returned no result"));
        resolve({ url: result.secure_url, publicId: result.public_id });
      }
    );
    uploadStream.end(fileBuffer);
  });
}

/**
 * Delete a file from Cloudinary by public ID. PDFs are uploaded with
 * resource_type "raw", so callers must pass the matching type or deletion is a
 * silent no-op in Cloudinary (the asset would remain accessible).
 */
export async function deleteFromCloudinary(
  publicId: string,
  resourceType: "image" | "raw" | "video" = "image"
): Promise<void> {
  ensureCloudinaryConfig();
  await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
}

export default cloudinary;

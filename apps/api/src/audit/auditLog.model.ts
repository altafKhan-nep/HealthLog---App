import { Schema, model, Document, Types } from "mongoose";

export interface IAuditLog extends Document {
  userId: Types.ObjectId | null;
  action: string;
  ip: string;
  userAgent: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>({
  userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  action: { type: String, required: true, maxlength: 100 },
  ip: { type: String, default: "", maxlength: 64 },
  userAgent: { type: String, default: "", maxlength: 300 },
  metadata: { type: Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now },
});

auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

export const AuditLog = model<IAuditLog>("AuditLog", auditLogSchema);

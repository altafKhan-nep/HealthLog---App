import { Schema, model, Document, Types } from "mongoose";

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  tokenVersion: number;
  careCircleMembers: Types.ObjectId[];
  profilePicture: string;
  profilePicturePublicId: string;
  phone: string;
  dateOfBirth: Date | null;
  gender: string;
  bloodType: string;
  emergencyContact: {
    name: string;
    phone: string;
    relationship: string;
  };
  createdAt: Date;
}

const userSchema = new Schema<IUser>({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true },
  // Incremented on logout to invalidate all JWTs issued before the logout.
  tokenVersion: { type: Number, default: 0, min: 0 },
  careCircleMembers: [{ type: Schema.Types.ObjectId, ref: "User" }],
  profilePicture: { type: String, default: "" },
  profilePicturePublicId: { type: String, default: "" },
  phone: { type: String, default: "" },
  dateOfBirth: { type: Date, default: null },
  gender: { type: String, default: "" },
  bloodType: { type: String, default: "" },
  emergencyContact: {
    name: { type: String, default: "" },
    phone: { type: String, default: "" },
    relationship: { type: String, default: "" },
  },
  createdAt: { type: Date, default: Date.now },
});

export const User = model<IUser>("User", userSchema);

import mongoose from "mongoose";

const tempUserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
  },
  phone: {
    type: String,
    required: true,
    unique: true,
  },
  // Hashed. Empty until the user sets it after verifying the code (code-first sign-up)
  password: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    expires: 600 // Document will be deleted after 600 seconds (10 minutes)
  }
});

export const TempUser = mongoose.model("TempUser", tempUserSchema);
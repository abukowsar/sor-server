import bcrypt from "bcrypt";
import { User } from "../models/User/userModel.js";

// Keeps the admin account named in ADMIN_USERNAME / ADMIN_PASSWORD (server .env) in sync:
// creates it if missing, and resets role/password if they drifted. No-op when the vars are unset.
const ensureAdmin = async () => {
  const email = process.env.ADMIN_USERNAME?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;

  try {
    const existing = await User.findOne({ email });

    if (!existing) {
      // phone is required and unique on User; ADMIN_PHONE lets the owner choose it.
      const phone = Number(process.env.ADMIN_PHONE || "1700000000");
      if (await User.exists({ phone })) {
        console.error(`ensureAdmin: phone ${phone} is already used by another account; set ADMIN_PHONE in .env`);
        return;
      }
      await User.create({
        name: "SoR Admin",
        email,
        phone,
        role: "admin",
        password: await bcrypt.hash(password, 10),
      });
      console.log(`ensureAdmin: created admin ${email}`);
      return;
    }

    const updates = {};
    if (existing.role !== "admin") updates.role = "admin";
    if (!(await bcrypt.compare(password, existing.password))) updates.password = await bcrypt.hash(password, 10);
    if (Object.keys(updates).length) {
      await User.updateOne({ _id: existing._id }, { $set: updates });
      console.log(`ensureAdmin: updated admin ${email} (${Object.keys(updates).join(", ")})`);
    }
  } catch (error) {
    console.error("ensureAdmin failed:", error.message);
  }
};

export default ensureAdmin;

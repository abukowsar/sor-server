import { User } from "../models/User/userModel.js";

// Rebuild User indexes from the schema so phone/email are unique *and sparse*
// (older databases have a non-sparse phone index that blocks email-only accounts).
const syncUserIndexes = async () => {
  try {
    const dropped = await User.syncIndexes();
    if (dropped.length) console.log(`syncUserIndexes: rebuilt ${dropped.join(", ")}`);
  } catch (error) {
    console.error("syncUserIndexes failed:", error.message);
  }
};

export default syncUserIndexes;

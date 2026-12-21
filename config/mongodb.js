import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();

// Connection status for GET /api/health (never includes the connection string)
export const dbStatus = { state: "connecting", error: null };

const connectDB = async () => {
	if (!process.env.MONGODB_URI) {
		dbStatus.state = "error";
		dbStatus.error = "MONGODB_URI is not set";
		console.error("Error connecting to the database: MONGODB_URI is not set");
		return false;
	}
	try {
		await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
		dbStatus.state = "connected";
		dbStatus.error = null;
		console.log("Database connected successfully");
		return true;
	} catch (error) {
		// Keep the server up so /api/health can report the problem; DB routes will fail until fixed.
		dbStatus.state = "error";
		dbStatus.error = `${error.name}${error.code ? ` (${error.code})` : ""}: ${String(error.message).replace(/mongodb(\+srv)?:\/\/\S+/g, "<uri>").slice(0, 200)}`;
		console.error("Error connecting to the database:", dbStatus.error);
		return false;
	}
};

export default connectDB;

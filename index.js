import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import connectDB, { dbStatus } from "./config/mongodb.js";
import ensureAdmin from "./utils/ensureAdmin.js";
import syncUserIndexes from "./utils/syncUserIndexes.js";
import bookRouter from "./routes/bookRoutes.js";
import userRouter from "./routes/userRouter.js";
import planRouter from "./routes/subscriptionPlanRoutes.js";
import quizRouter from "./routes/quizRoutes.js";
import noticeRouter from "./routes/noticeRoutes.js";
import olympiadRouter from "./routes/olympiadRoutes.js";
import 
courseRoute from "./routes/courseoute.js";
import { seedUsers } from "./utils/seed.js";
import authRouter from "./routes/Authroute.js";

dotenv.config();

const app = express();
const port = process.env.PORT || 7000;


app.use(cors({ origin: "*" }));
app.use(express.json()); 



// seedUsers() 
let lastAttempt = 0;
const startDB = async () => {
  lastAttempt = Date.now();
  const ok = await connectDB();
  if (ok) {
    await syncUserIndexes();
    await ensureAdmin();
  }
  return ok;
};
startDB();

// Serverless instances outlive a failed first connect: retry (at most every 10s) before handling requests.
app.use(async (req, res, next) => {
  if (dbStatus.state === "error" && Date.now() - lastAttempt > 10000) {
    await startDB();
  }
  next();
});

// Deployment check: database state and which optional services are configured (no secret values)
app.get("/api/health", (req, res) => {
  res.status(dbStatus.state === "connected" ? 200 : 503).json({
    db: dbStatus.state,
    dbError: dbStatus.error,
    config: {
      MONGODB_URI: Boolean(process.env.MONGODB_URI),
      JWT_SECRET: Boolean(process.env.JWT_SECRET),
      ADMIN_USERNAME: Boolean(process.env.ADMIN_USERNAME),
      MAIL_PASS: Boolean(process.env.MAIL_PASS),
    },
  });
});


app.use("/api/user" , userRouter)
app.use("/api/auth", authRouter);
app.use("/api/book", bookRouter);
app.use("/api/plan", planRouter);
app.use("/api/quiz", quizRouter);
app.use("/api/notice", noticeRouter)
app.use("/api/course" , courseRoute)

app.use("/api/olympiad", olympiadRouter)


app.get("/", async (req, res) => {
	res.send("Welcome to the  server!");
});

app.listen(port, () => console.log("My server is running on port:", port));

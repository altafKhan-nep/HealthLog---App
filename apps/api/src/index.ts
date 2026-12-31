import "dotenv/config";
import { assertServerConfig } from "./config";
import { connectDB } from "./careCircle/config/db";
import { recoverPendingReports } from "./visits/processing";
import app from "./app";

const PORT = process.env.PORT || 4000;

async function start() {
  try {
    assertServerConfig();
    await connectDB();
    try {
      await recoverPendingReports();
    } catch (err) {
      console.error("[api] Failed to recover pending reports:", err);
    }
    const port = Number(PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid PORT value: ${PORT}`);
    }
    app.listen(port, "0.0.0.0", () => {
      console.log(`[api] HealthLog API running on http://0.0.0.0:${port}`);
    });
  } catch (err) {
    console.error("[api] Failed to start:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

start();

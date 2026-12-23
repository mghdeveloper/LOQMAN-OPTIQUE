const url = process.env.OPTICAL_WORKFLOW_CRON_URL;
const secret = process.env.CRON_SECRET;

if (!url || !secret || secret.length < 32) {
  console.error("Set OPTICAL_WORKFLOW_CRON_URL and a CRON_SECRET of at least 32 characters.");
  process.exit(1);
}

const endpoint = new URL(url);
if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["localhost", "127.0.0.1"].includes(endpoint.hostname))) {
  console.error("OPTICAL_WORKFLOW_CRON_URL must use HTTPS outside local development.");
  process.exit(1);
}

const response = await fetch(endpoint, {
  method: "POST",
  headers: { authorization: `Bearer ${secret}`, accept: "application/json" },
  signal: AbortSignal.timeout(60_000),
});

let result = {};
try {
  result = await response.json();
} catch (error) {
  if (response.ok) throw error;
}

if (!response.ok) {
  console.error(result.error ?? `Optical workflow reminder request failed with HTTP ${response.status}.`);
  process.exit(1);
}

console.log(`Optical workflow reminder job completed: ${result.stagesChecked ?? 0} stages checked; ${result.notificationsCreated ?? 0} notifications created.`);

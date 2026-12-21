const url = process.env.FINANCE_CRON_URL;
const secret = process.env.CRON_SECRET;

if (!url || !secret || secret.length < 32) {
  console.error("Set FINANCE_CRON_URL and a CRON_SECRET of at least 32 characters.");
  process.exit(1);
}

const endpoint = new URL(url);
if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["localhost", "127.0.0.1"].includes(endpoint.hostname))) {
  console.error("FINANCE_CRON_URL must use HTTPS outside local development.");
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
  console.error(result.error ?? `Finance recurring schedule request failed with HTTP ${response.status}.`);
  process.exit(1);
}
console.log(`Recurring expense draft job completed: ${result.generated ?? 0} generated; ${result.skippedConcurrent ?? 0} concurrent skips across ${result.organizationsProcessed ?? 0} organizations.`);

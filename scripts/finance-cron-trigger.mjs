const url = process.env.FINANCE_CRON_URL;
const secret = process.env.CRON_SECRET;

if (!url || !secret || secret.length < 32) {
  console.error("Set FINANCE_CRON_URL and a CRON_SECRET of at least 32 characters.");
  process.exit(1);
}

function validateEndpoint(value, name) {
  const endpoint = new URL(value);
  if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["localhost", "127.0.0.1"].includes(endpoint.hostname))) {
    console.error(`${name} must use HTTPS outside local development.`);
    process.exit(1);
  }
  return endpoint;
}

async function trigger(endpoint, serviceName) {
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
    console.error(result.error ?? `${serviceName} request failed with HTTP ${response.status}.`);
    process.exit(1);
  }
  return result;
}

const financeResult = await trigger(validateEndpoint(url, "FINANCE_CRON_URL"), "Finance recurring schedule");
console.log(`Recurring expense draft job completed: ${financeResult.generated ?? 0} generated; ${financeResult.skippedConcurrent ?? 0} concurrent skips across ${financeResult.organizationsProcessed ?? 0} organizations.`);

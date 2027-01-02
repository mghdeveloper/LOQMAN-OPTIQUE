import "server-only";

import { SignJWT, importPKCS8 } from "jose";
import { getPrisma } from "@/lib/prisma";
import { branchDatasetNotification, type MobileLanguage } from "@/lib/mobile-language";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

async function getFcmAccessToken() {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 30_000) {
    return cachedAccessToken.value;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKeyValue = process.env.FIREBASE_PRIVATE_KEY;
  if (!projectId || !clientEmail || !privateKeyValue) {
    throw new Error("Firebase server credentials are not configured.");
  }

  const privateKey = await importPKCS8(privateKeyValue.replace(/\\n/g, "\n"), "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: FCM_SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(clientEmail)
    .setAudience(GOOGLE_TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(privateKey);

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const result = await response.json() as { access_token?: string; expires_in?: number };
  if (!response.ok || !result.access_token) {
    throw new Error(`Google OAuth token exchange failed (${response.status}).`);
  }

  cachedAccessToken = {
    value: result.access_token,
    expiresAt: Date.now() + Math.max(0, (result.expires_in ?? 3600) - 60) * 1000,
  };
  return result.access_token;
}

function logPushFailure(stage: string, error: unknown) {
  console.error(`[owner-push] ${stage}`, error instanceof Error ? error.message : "Unknown error");
}

export async function notifyOwnersOfBranchDatasetEntry(input: {
  organizationId: string;
  branchId: string;
  branchName: string;
  invoiceNumber: string;
  entryId: string;
  station: "branch" | "branch_old_balance";
  proofPhotoUrl?: string | null;
}) {
  try {
    const prisma = getPrisma();
    const devices = await prisma.ownerPushDevice.findMany({
      where: {
        organizationId: input.organizationId,
        user: {
          is: {
            status: "ACTIVE",
            workspaceOnly: false,
            AND: [
              {
                OR: [
                  { roles: { some: { role: { name: "Super Administrator" } } } },
                  { roles: { some: { role: { permissions: { some: { permission: { code: "dataset_view" } } } } } } },
                  { permissionOverrides: { some: { granted: true, permission: { code: "dataset_view" } } } },
                ],
              },
              { permissionOverrides: { none: { granted: false, permission: { code: "dataset_view" } } } },
              {
                OR: [
                  { roles: { some: { role: { name: "Super Administrator" } } } },
                  { permissionOverrides: { some: { granted: true, permission: { code: "view_all_branches" } } } },
                  {
                    AND: [
                      { roles: { some: { role: { permissions: { some: { permission: { code: "view_all_branches" } } } } } } },
                      { permissionOverrides: { none: { granted: false, permission: { code: "view_all_branches" } } } },
                    ],
                  },
                  { branches: { some: { branchId: input.branchId } } },
                ],
              },
            ],
          },
        },
      },
      select: { token: true, language: true },
    });
    if (devices.length === 0) return;

    const accessToken = await getFcmAccessToken();
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(process.env.FIREBASE_PROJECT_ID!)}/messages:send`;
    const results = await Promise.allSettled(devices.map(async (device) => {
      const language: MobileLanguage = device.language === "ar" || device.language === "fr" ? device.language : "en";
      const { title, body } = branchDatasetNotification(language, input.branchName, input.invoiceNumber, input.station);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: device.token,
            data: {
              title,
              body,
              entryId: input.entryId,
              branchId: input.branchId,
              ...(input.proofPhotoUrl ? { imagePath: input.proofPhotoUrl } : {}),
            },
            android: { priority: "HIGH" },
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => null) as {
          error?: { details?: Array<{ errorCode?: string }> };
        } | null;
        const errorCode = errorBody?.error?.details?.find((detail) => detail.errorCode)?.errorCode;
        if (errorCode === "UNREGISTERED") {
          await prisma.ownerPushDevice.deleteMany({ where: { token: device.token } });
        }
        throw new Error(`FCM send failed (${response.status}${errorCode ? `, ${errorCode}` : ""}).`);
      }
    }));

    for (const result of results) {
      if (result.status === "rejected") logPushFailure("Could not send a branch invoice notification.", result.reason);
    }
  } catch (error) {
    logPushFailure("Branch invoice notification delivery failed.", error);
  }
}

CREATE TABLE "OwnerPushDevice" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OwnerPushDevice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OwnerPushDevice_token_key" ON "OwnerPushDevice"("token");
CREATE INDEX "OwnerPushDevice_organizationId_userId_idx" ON "OwnerPushDevice"("organizationId", "userId");

ALTER TABLE "OwnerPushDevice"
ADD CONSTRAINT "OwnerPushDevice_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OwnerPushDevice"
ADD CONSTRAINT "OwnerPushDevice_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

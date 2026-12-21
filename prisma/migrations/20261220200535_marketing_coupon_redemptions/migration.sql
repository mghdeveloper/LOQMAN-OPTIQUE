-- CreateTable
CREATE TABLE "MarketingCouponRedemption" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "couponId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "customerId" UUID,
    "branchId" UUID NOT NULL,
    "discountAmount" DECIMAL(14,2) NOT NULL,
    "redeemedById" UUID NOT NULL,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingCouponRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCouponRedemption_saleId_key" ON "MarketingCouponRedemption"("saleId");

-- CreateIndex
CREATE INDEX "MarketingCouponRedemption_organizationId_couponId_redeemedA_idx" ON "MarketingCouponRedemption"("organizationId", "couponId", "redeemedAt");

-- CreateIndex
CREATE INDEX "MarketingCouponRedemption_customerId_redeemedAt_idx" ON "MarketingCouponRedemption"("customerId", "redeemedAt");

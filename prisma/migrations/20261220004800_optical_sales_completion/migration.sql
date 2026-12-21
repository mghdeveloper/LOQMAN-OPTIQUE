-- CreateEnum
CREATE TYPE "PrescriptionStatus" AS ENUM ('ACTIVE', 'SUPERSEDED', 'EXPIRED', 'VOID');

-- CreateEnum
CREATE TYPE "OpticalOrderStatus" AS ENUM ('NEW', 'CONFIRMED', 'WAITING_FOR_LENSES', 'IN_LABORATORY', 'QUALITY_CONTROL', 'READY', 'CUSTOMER_NOTIFIED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('BOOKED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "CustomerReturnStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InsuranceRequestStatus" AS ENUM ('REQUESTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "address" TEXT,
ADD COLUMN     "assignedEmployeeId" UUID,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "countryCode" TEXT NOT NULL DEFAULT 'MA',
ADD COLUMN     "createdById" UUID,
ADD COLUMN     "dateOfBirth" TIMESTAMP(3),
ADD COLUMN     "loyaltyPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "preferredLanguage" TEXT NOT NULL DEFAULT 'ar',
ADD COLUMN     "registeredBranchId" UUID;

-- AlterTable
ALTER TABLE "CustomerPrescription" ADD COLUMN     "attachmentUrl" TEXT,
ADD COLUMN     "branchId" UUID,
ADD COLUMN     "doctorName" TEXT,
ADD COLUMN     "enteredById" UUID,
ADD COLUMN     "nextExamAt" TIMESTAMP(3),
ADD COLUMN     "status" "PrescriptionStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "LabJob" ADD COLUMN     "branchId" UUID,
ADD COLUMN     "createdById" UUID,
ADD COLUMN     "lensSpecifications" JSONB,
ADD COLUMN     "orderId" UUID,
ADD COLUMN     "prescriptionSnapshot" JSONB,
ADD COLUMN     "trackingNumber" TEXT;

-- CreateTable
CREATE TABLE "CustomerPrescriptionRevision" (
    "id" UUID NOT NULL,
    "prescriptionId" UUID NOT NULL,
    "changedById" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerPrescriptionRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "employeeId" UUID,
    "createdById" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'BOOKED',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpticalOrder" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "assignedEmployeeId" UUID,
    "prescriptionId" UUID,
    "saleId" UUID,
    "number" TEXT NOT NULL,
    "status" "OpticalOrderStatus" NOT NULL DEFAULT 'NEW',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "prescriptionSnapshot" JSONB,
    "lensSpecifications" JSONB,
    "total" DECIMAL(14,2) NOT NULL,
    "deposit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "expectedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpticalOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpticalOrderItem" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "productId" UUID,
    "variantId" UUID,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "OpticalOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpticalOrderEvent" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "status" "OpticalOrderStatus" NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpticalOrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpticalOrderPayment" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID NOT NULL,

    CONSTRAINT "OpticalOrderPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerReturn" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'RETURN',
    "status" "CustomerReturnStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT NOT NULL,
    "refundAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "resolution" TEXT,
    "createdById" UUID NOT NULL,
    "reviewedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "CustomerReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerReturnItem" (
    "id" UUID NOT NULL,
    "returnId" UUID NOT NULL,
    "saleItemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "restock" BOOLEAN NOT NULL DEFAULT false,
    "itemCondition" TEXT NOT NULL DEFAULT 'PENDING_INSPECTION',

    CONSTRAINT "CustomerReturnItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsuranceClaimRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "insurerName" TEXT NOT NULL,
    "policyNumber" TEXT,
    "memberNumber" TEXT,
    "claimReference" TEXT,
    "status" "InsuranceRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "notes" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "InsuranceClaimRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerTimelineEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "branchId" UUID,
    "actorId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerTimelineEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabJobEvent" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabJobEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerPrescriptionRevision_prescriptionId_createdAt_idx" ON "CustomerPrescriptionRevision"("prescriptionId", "createdAt");

-- CreateIndex
CREATE INDEX "Appointment_organizationId_startsAt_status_idx" ON "Appointment"("organizationId", "startsAt", "status");

-- CreateIndex
CREATE INDEX "Appointment_branchId_startsAt_idx" ON "Appointment"("branchId", "startsAt");

-- CreateIndex
CREATE INDEX "Appointment_customerId_startsAt_idx" ON "Appointment"("customerId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "OpticalOrder_saleId_key" ON "OpticalOrder"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "OpticalOrder_number_key" ON "OpticalOrder"("number");

-- CreateIndex
CREATE INDEX "OpticalOrder_organizationId_status_expectedAt_idx" ON "OpticalOrder"("organizationId", "status", "expectedAt");

-- CreateIndex
CREATE INDEX "OpticalOrder_branchId_status_createdAt_idx" ON "OpticalOrder"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OpticalOrder_customerId_createdAt_idx" ON "OpticalOrder"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "OpticalOrderItem_orderId_idx" ON "OpticalOrderItem"("orderId");

-- CreateIndex
CREATE INDEX "OpticalOrderEvent_orderId_createdAt_idx" ON "OpticalOrderEvent"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "OpticalOrderPayment_orderId_paidAt_idx" ON "OpticalOrderPayment"("orderId", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerReturn_number_key" ON "CustomerReturn"("number");

-- CreateIndex
CREATE INDEX "CustomerReturn_organizationId_status_createdAt_idx" ON "CustomerReturn"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerReturn_branchId_createdAt_idx" ON "CustomerReturn"("branchId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerReturn_customerId_createdAt_idx" ON "CustomerReturn"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerReturnItem_returnId_saleItemId_key" ON "CustomerReturnItem"("returnId", "saleItemId");

-- CreateIndex
CREATE UNIQUE INDEX "InsuranceClaimRequest_number_key" ON "InsuranceClaimRequest"("number");

-- CreateIndex
CREATE INDEX "InsuranceClaimRequest_organizationId_status_requestedAt_idx" ON "InsuranceClaimRequest"("organizationId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "InsuranceClaimRequest_customerId_requestedAt_idx" ON "InsuranceClaimRequest"("customerId", "requestedAt");

-- CreateIndex
CREATE INDEX "CustomerTimelineEvent_customerId_createdAt_idx" ON "CustomerTimelineEvent"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerTimelineEvent_organizationId_type_createdAt_idx" ON "CustomerTimelineEvent"("organizationId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "LabJobEvent_jobId_createdAt_idx" ON "LabJobEvent"("jobId", "createdAt");

-- CreateIndex
CREATE INDEX "Customer_registeredBranchId_createdAt_idx" ON "Customer"("registeredBranchId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerPrescription_branchId_date_idx" ON "CustomerPrescription"("branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LabJob_orderId_key" ON "LabJob"("orderId");

-- CreateIndex
CREATE INDEX "LabJob_branchId_status_dueDate_idx" ON "LabJob"("branchId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "LabJob_customerId_createdAt_idx" ON "LabJob"("customerId", "createdAt");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_registeredBranchId_fkey" FOREIGN KEY ("registeredBranchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_assignedEmployeeId_fkey" FOREIGN KEY ("assignedEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPrescription" ADD CONSTRAINT "CustomerPrescription_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPrescription" ADD CONSTRAINT "CustomerPrescription_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPrescriptionRevision" ADD CONSTRAINT "CustomerPrescriptionRevision_prescriptionId_fkey" FOREIGN KEY ("prescriptionId") REFERENCES "CustomerPrescription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPrescriptionRevision" ADD CONSTRAINT "CustomerPrescriptionRevision_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_assignedEmployeeId_fkey" FOREIGN KEY ("assignedEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_prescriptionId_fkey" FOREIGN KEY ("prescriptionId") REFERENCES "CustomerPrescription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderItem" ADD CONSTRAINT "OpticalOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderItem" ADD CONSTRAINT "OpticalOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderItem" ADD CONSTRAINT "OpticalOrderItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderEvent" ADD CONSTRAINT "OpticalOrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderEvent" ADD CONSTRAINT "OpticalOrderEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderPayment" ADD CONSTRAINT "OpticalOrderPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderPayment" ADD CONSTRAINT "OpticalOrderPayment_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturnItem" ADD CONSTRAINT "CustomerReturnItem_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "CustomerReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReturnItem" ADD CONSTRAINT "CustomerReturnItem_saleItemId_fkey" FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaimRequest" ADD CONSTRAINT "InsuranceClaimRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaimRequest" ADD CONSTRAINT "InsuranceClaimRequest_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaimRequest" ADD CONSTRAINT "InsuranceClaimRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaimRequest" ADD CONSTRAINT "InsuranceClaimRequest_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaimRequest" ADD CONSTRAINT "InsuranceClaimRequest_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerTimelineEvent" ADD CONSTRAINT "CustomerTimelineEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerTimelineEvent" ADD CONSTRAINT "CustomerTimelineEvent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerTimelineEvent" ADD CONSTRAINT "CustomerTimelineEvent_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerTimelineEvent" ADD CONSTRAINT "CustomerTimelineEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabJob" ADD CONSTRAINT "LabJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabJob" ADD CONSTRAINT "LabJob_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabJob" ADD CONSTRAINT "LabJob_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabJob" ADD CONSTRAINT "LabJob_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabJob" ADD CONSTRAINT "LabJob_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabJobEvent" ADD CONSTRAINT "LabJobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "LabJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabJobEvent" ADD CONSTRAINT "LabJobEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "FileKind" AS ENUM ('STORE_ORDERS', 'RAZORPAY_PAYMENTS', 'CASHFREE_PAYMENTS', 'REFUNDS', 'CHARGEBACKS', 'RAZORPAY_SETTLEMENTS', 'CASHFREE_SETTLEMENTS', 'COD_REMITTANCES', 'BANK_STATEMENT');

-- CreateEnum
CREATE TYPE "Gateway" AS ENUM ('RAZORPAY', 'CASHFREE');

-- CreateEnum
CREATE TYPE "OrderPaymentMethod" AS ENUM ('PREPAID', 'COD', 'NONE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CAPTURED', 'FAILED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "SettlementLineType" AS ENUM ('PAYMENT', 'REFUND', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportFile" (
    "id" SERIAL NOT NULL,
    "batchId" INTEGER NOT NULL,
    "filename" TEXT NOT NULL,
    "kind" "FileKind",
    "sha256" TEXT NOT NULL,
    "rowsImported" INTEGER NOT NULL,
    "rowsRejected" INTEGER NOT NULL,
    "issues" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "orderId" TEXT NOT NULL,
    "placedAt" TIMESTAMP(3) NOT NULL,
    "customerEmail" TEXT,
    "subtotalPaise" INTEGER NOT NULL,
    "discountPaise" INTEGER NOT NULL,
    "shippingPaise" INTEGER NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "paymentMethod" "OrderPaymentMethod" NOT NULL,
    "gateway" "Gateway",
    "financialStatus" TEXT NOT NULL,
    "fulfillmentStatus" TEXT,
    "deliveryStatus" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "tags" TEXT[],
    "importFileId" INTEGER NOT NULL,
    "sourceLine" INTEGER NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" SERIAL NOT NULL,
    "gateway" "Gateway" NOT NULL,
    "paymentId" TEXT NOT NULL,
    "orderRef" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "method" TEXT,
    "feePaise" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL,
    "attemptedAt" TIMESTAMP(3) NOT NULL,
    "importFileId" INTEGER NOT NULL,
    "sourceLine" INTEGER NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "refundId" TEXT NOT NULL,
    "gateway" "Gateway" NOT NULL,
    "orderId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" "RefundStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "importFileId" INTEGER NOT NULL,
    "sourceLine" INTEGER NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("refundId")
);

-- CreateTable
CREATE TABLE "Dispute" (
    "disputeId" TEXT NOT NULL,
    "gateway" "Gateway" NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "reason" TEXT,
    "status" "DisputeStatus" NOT NULL,
    "openedOn" DATE NOT NULL,
    "importFileId" INTEGER NOT NULL,
    "sourceLine" INTEGER NOT NULL,

    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("disputeId")
);

-- CreateTable
CREATE TABLE "SettlementLine" (
    "id" SERIAL NOT NULL,
    "gateway" "Gateway" NOT NULL,
    "settlementId" TEXT NOT NULL,
    "type" "SettlementLineType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "feePaise" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL,
    "settledOn" DATE NOT NULL,
    "utr" TEXT NOT NULL,
    "importFileId" INTEGER NOT NULL,
    "sourceLine" INTEGER NOT NULL,

    CONSTRAINT "SettlementLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodRemittance" (
    "awb" TEXT NOT NULL,
    "courier" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "collectedPaise" INTEGER NOT NULL,
    "remittedPaise" INTEGER NOT NULL,
    "remittanceRef" TEXT NOT NULL,
    "remittedOn" DATE NOT NULL,
    "importFileId" INTEGER NOT NULL,
    "sourceLine" INTEGER NOT NULL,

    CONSTRAINT "CodRemittance_pkey" PRIMARY KEY ("awb")
);

-- CreateTable
CREATE TABLE "BankTransaction" (
    "id" SERIAL NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "postedOn" DATE NOT NULL,
    "narration" TEXT NOT NULL,
    "creditPaise" INTEGER NOT NULL,
    "debitPaise" INTEGER NOT NULL,
    "balancePaise" BIGINT NOT NULL,
    "channel" TEXT,
    "reference" TEXT,
    "counterparty" TEXT,
    "importFileId" INTEGER NOT NULL,
    "sourceLine" INTEGER NOT NULL,

    CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportFile_batchId_idx" ON "ImportFile"("batchId");

-- CreateIndex
CREATE INDEX "Order_placedAt_idx" ON "Order"("placedAt");

-- CreateIndex
CREATE INDEX "Payment_orderRef_idx" ON "Payment"("orderRef");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_gateway_paymentId_key" ON "Payment"("gateway", "paymentId");

-- CreateIndex
CREATE INDEX "Refund_orderId_idx" ON "Refund"("orderId");

-- CreateIndex
CREATE INDEX "Refund_paymentId_idx" ON "Refund"("paymentId");

-- CreateIndex
CREATE INDEX "Dispute_paymentId_idx" ON "Dispute"("paymentId");

-- CreateIndex
CREATE INDEX "SettlementLine_gateway_settlementId_idx" ON "SettlementLine"("gateway", "settlementId");

-- CreateIndex
CREATE INDEX "SettlementLine_entityId_idx" ON "SettlementLine"("entityId");

-- CreateIndex
CREATE INDEX "SettlementLine_utr_idx" ON "SettlementLine"("utr");

-- CreateIndex
CREATE INDEX "CodRemittance_orderId_idx" ON "CodRemittance"("orderId");

-- CreateIndex
CREATE INDEX "CodRemittance_remittanceRef_idx" ON "CodRemittance"("remittanceRef");

-- CreateIndex
CREATE UNIQUE INDEX "BankTransaction_fingerprint_key" ON "BankTransaction"("fingerprint");

-- CreateIndex
CREATE INDEX "BankTransaction_reference_idx" ON "BankTransaction"("reference");

-- CreateIndex
CREATE INDEX "BankTransaction_postedOn_idx" ON "BankTransaction"("postedOn");

-- AddForeignKey
ALTER TABLE "ImportFile" ADD CONSTRAINT "ImportFile_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

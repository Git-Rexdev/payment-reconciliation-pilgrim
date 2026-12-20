-- CreateEnum
CREATE TYPE "AlertKind" AS ENUM ('EXCEPTIONS_CHANGED', 'WEBHOOKS_REJECTED', 'TEST');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "WebhookRejection" ADD COLUMN     "alertId" INTEGER;

-- CreateTable
CREATE TABLE "Alert" (
    "id" SERIAL NOT NULL,
    "kind" "AlertKind" NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'PENDING',
    "summary" TEXT NOT NULL,
    "message" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertedException" (
    "period" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "orderId" TEXT,
    "reference" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "alertId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clearedAt" TIMESTAMP(3),

    CONSTRAINT "AlertedException_pkey" PRIMARY KEY ("period","exceptionId")
);

-- CreateIndex
CREATE INDEX "Alert_status_nextAttemptAt_idx" ON "Alert"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "AlertedException_alertId_idx" ON "AlertedException"("alertId");

-- CreateIndex
CREATE INDEX "WebhookRejection_alertId_idx" ON "WebhookRejection"("alertId");

-- AddForeignKey
ALTER TABLE "WebhookRejection" ADD CONSTRAINT "WebhookRejection_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "Alert"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertedException" ADD CONSTRAINT "AlertedException_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "Alert"("id") ON DELETE CASCADE ON UPDATE CASCADE;


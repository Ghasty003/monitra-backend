-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "revoke_reason" TEXT,
ADD COLUMN     "revoked_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Session_user_id_revoked_at_idx" ON "Session"("user_id", "revoked_at");

-- CreateTable
CREATE TABLE "private_pin" (
    "userId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "private_pin_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "private_pin" ADD CONSTRAINT "private_pin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "vault"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase has a public data API. Without rules, this closes the table to it.
ALTER TABLE "private_pin" ENABLE ROW LEVEL SECURITY;

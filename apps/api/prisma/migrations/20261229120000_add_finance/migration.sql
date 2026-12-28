-- CreateEnum
CREATE TYPE "FinanceAccountType" AS ENUM ('MONEY', 'INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "FinanceTransactionType" AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER');

-- CreateTable
CREATE TABLE "FinanceAccount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "FinanceAccountType" NOT NULL,
    "description" TEXT,
    "openingBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "systemKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceTransaction" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "transactionNumber" TEXT NOT NULL,
    "type" "FinanceTransactionType" NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "accountId" UUID NOT NULL,
    "moneyAccountId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "party" TEXT,
    "reference" TEXT,
    "customerPaymentId" UUID,
    "supplierPaymentId" UUID,
    "recordedById" UUID,
    "voidedAt" TIMESTAMP(3),
    "voidedById" UUID,
    "voidReason" TEXT,
    "requestId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FinanceAccount_organizationId_code_key" ON "FinanceAccount"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceAccount_organizationId_name_key" ON "FinanceAccount"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceAccount_organizationId_systemKey_key" ON "FinanceAccount"("organizationId", "systemKey");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceTransaction_customerPaymentId_key" ON "FinanceTransaction"("customerPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceTransaction_supplierPaymentId_key" ON "FinanceTransaction"("supplierPaymentId");

-- CreateIndex
CREATE INDEX "FinanceTransaction_organizationId_date_idx" ON "FinanceTransaction"("organizationId", "date");

-- CreateIndex
CREATE INDEX "FinanceTransaction_accountId_idx" ON "FinanceTransaction"("accountId");

-- CreateIndex
CREATE INDEX "FinanceTransaction_moneyAccountId_idx" ON "FinanceTransaction"("moneyAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceTransaction_organizationId_transactionNumber_key" ON "FinanceTransaction"("organizationId", "transactionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceTransaction_organizationId_requestId_key" ON "FinanceTransaction"("organizationId", "requestId");

-- AddForeignKey
ALTER TABLE "FinanceAccount" ADD CONSTRAINT "FinanceAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "FinanceAccount"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_moneyAccountId_fkey" FOREIGN KEY ("moneyAccountId") REFERENCES "FinanceAccount"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_customerPaymentId_fkey" FOREIGN KEY ("customerPaymentId") REFERENCES "CustomerPayment"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_supplierPaymentId_fkey" FOREIGN KEY ("supplierPaymentId") REFERENCES "SupplierPayment"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Written by hand from here on.

ALTER TABLE "FinanceTransaction"
  ADD CONSTRAINT "FinanceTransaction_amount_check" CHECK ("amount" > 0),
  ADD CONSTRAINT "FinanceTransaction_taxAmount_check" CHECK ("taxAmount" >= 0 AND "taxAmount" <= "amount"),
  ADD CONSTRAINT "FinanceTransaction_accounts_check" CHECK ("accountId" <> "moneyAccountId");

-- Give the new permissions to the built-in roles of existing organizations.
INSERT INTO "Permission" ("id", "resource", "action", "description", "updatedAt")
VALUES
  (gen_random_uuid(), 'finance', 'read', 'View accounts, transactions, and the financial summary', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'finance', 'create', 'Record income, expenses, and transfers', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'finance', 'update', 'Manage finance accounts and void transactions', CURRENT_TIMESTAMP)
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r CROSS JOIN "Permission" p
WHERE r."isSystemRole" AND r."name" IN ('ADMIN', 'ACCOUNTANT') AND p."resource" = 'finance'
ON CONFLICT DO NOTHING;

-- The same accounts as DEFAULT_ACCOUNTS in modules/finance/default-accounts.ts.
INSERT INTO "FinanceAccount" ("id", "organizationId", "code", "name", "type", "systemKey", "updatedAt")
SELECT gen_random_uuid(), o."id", a."code", a."name", a."type"::"FinanceAccountType", a."systemKey", CURRENT_TIMESTAMP
FROM "Organization" o CROSS JOIN (VALUES
  ('1000', 'Cash', 'MONEY', 'CASH'),
  ('1010', 'Bank', 'MONEY', 'BANK'),
  ('4000', 'Sales', 'INCOME', 'SALES'),
  ('4900', 'Other income', 'INCOME', NULL),
  ('5000', 'Purchases', 'EXPENSE', 'PURCHASES'),
  ('6000', 'Salaries', 'EXPENSE', NULL),
  ('6100', 'Rent', 'EXPENSE', NULL),
  ('6200', 'Utilities', 'EXPENSE', NULL),
  ('6300', 'Travel', 'EXPENSE', NULL),
  ('6400', 'Office supplies', 'EXPENSE', NULL),
  ('6900', 'Other expenses', 'EXPENSE', NULL)
) AS a("code", "name", "type", "systemKey");

-- Post the payments recorded so far, as modules/finance/post-payment.ts does.
-- An invoice's tax is spread over its payments by running total, so that the
-- parts always add up to it exactly.
WITH payments AS (
  SELECT p.*, i."invoiceNumber", c."name" AS "party", i."taxAmount" AS "invoiceTax", i."totalAmount",
    SUM(p."amount") OVER (PARTITION BY p."invoiceId" ORDER BY p."paidAt", p."id") AS "paid"
  FROM "CustomerPayment" p
  JOIN "SalesInvoice" i ON i."id" = p."invoiceId"
  JOIN "Customer" c ON c."id" = p."customerId"
  WHERE p."amount" > 0 AND i."totalAmount" > 0
)
INSERT INTO "FinanceTransaction" ("id", "organizationId", "transactionNumber", "type", "date", "amount", "taxAmount",
  "accountId", "moneyAccountId", "description", "party", "reference", "customerPaymentId", "recordedById", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."organizationId", 'FIN-' || p."paymentNumber", 'INCOME',
  (p."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(s."value"->>'timeZone', 'Asia/Kolkata'))::date,
  p."amount",
  LEAST(p."amount", GREATEST(0, ROUND(p."invoiceTax" * p."paid" / p."totalAmount", 2)
    - ROUND(p."invoiceTax" * (p."paid" - p."amount") / p."totalAmount", 2))),
  sales."id", money."id", 'Payment for invoice ' || p."invoiceNumber", p."party", p."reference", p."id", p."recordedById",
  p."createdAt", CURRENT_TIMESTAMP
FROM payments p
JOIN "FinanceAccount" sales ON sales."organizationId" = p."organizationId" AND sales."systemKey" = 'SALES'
JOIN "FinanceAccount" money ON money."organizationId" = p."organizationId"
  AND money."systemKey" = CASE WHEN p."method" = 'CASH' THEN 'CASH' ELSE 'BANK' END
LEFT JOIN "Setting" s ON s."organizationId" = p."organizationId" AND s."key" = 'regional';

WITH payments AS (
  SELECT p.*, i."invoiceNumber", c."name" AS "party", i."taxAmount" AS "invoiceTax", i."totalAmount",
    SUM(p."amount") OVER (PARTITION BY p."supplierInvoiceId" ORDER BY p."paidAt", p."id") AS "paid"
  FROM "SupplierPayment" p
  JOIN "SupplierInvoice" i ON i."id" = p."supplierInvoiceId"
  JOIN "Supplier" c ON c."id" = p."supplierId"
  WHERE p."amount" > 0 AND i."totalAmount" > 0
)
INSERT INTO "FinanceTransaction" ("id", "organizationId", "transactionNumber", "type", "date", "amount", "taxAmount",
  "accountId", "moneyAccountId", "description", "party", "reference", "supplierPaymentId", "recordedById", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."organizationId", 'FIN-' || p."paymentNumber", 'EXPENSE',
  (p."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(s."value"->>'timeZone', 'Asia/Kolkata'))::date,
  p."amount",
  LEAST(p."amount", GREATEST(0, ROUND(p."invoiceTax" * p."paid" / p."totalAmount", 2)
    - ROUND(p."invoiceTax" * (p."paid" - p."amount") / p."totalAmount", 2))),
  purchases."id", money."id", 'Payment for supplier invoice ' || p."invoiceNumber", p."party", p."reference", p."id", p."recordedById",
  p."createdAt", CURRENT_TIMESTAMP
FROM payments p
JOIN "FinanceAccount" purchases ON purchases."organizationId" = p."organizationId" AND purchases."systemKey" = 'PURCHASES'
JOIN "FinanceAccount" money ON money."organizationId" = p."organizationId"
  AND money."systemKey" = CASE WHEN p."method" = 'CASH' THEN 'CASH' ELSE 'BANK' END
LEFT JOIN "Setting" s ON s."organizationId" = p."organizationId" AND s."key" = 'regional';

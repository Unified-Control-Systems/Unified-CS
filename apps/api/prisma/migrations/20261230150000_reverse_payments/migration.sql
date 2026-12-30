-- DropIndex
DROP INDEX "SupplierInvoice_organizationId_invoiceNumber_key";

-- AlterTable
ALTER TABLE "CustomerPayment" ADD COLUMN     "reversalReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3),
ADD COLUMN     "reversedById" UUID;

-- AlterTable
ALTER TABLE "SupplierPayment" ADD COLUMN     "reversalReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3),
ADD COLUMN     "reversedById" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "SupplierInvoice_organizationId_invoiceNumber_key" ON "SupplierInvoice"("organizationId", "invoiceNumber") WHERE (status <> 'VOID'::"SupplierInvoiceStatus");

-- AddForeignKey
ALTER TABLE "CustomerPayment" ADD CONSTRAINT "CustomerPayment_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


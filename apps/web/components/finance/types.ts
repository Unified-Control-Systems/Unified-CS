export type TransactionType = "INCOME" | "EXPENSE" | "TRANSFER";
export type AccountType = "MONEY" | "INCOME" | "EXPENSE";

/** The API sends amounts as text, so that no digits are lost. */
export type Amount = string;

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  description: string | null;
  openingBalance: Amount;
  systemKey: string | null;
  isActive: boolean;
  /** Only where money is kept. */
  balance: Amount | null;
}

interface Person {
  firstName: string;
  lastName: string;
}

export interface Transaction {
  id: string;
  transactionNumber: string;
  type: TransactionType;
  date: string;
  amount: Amount;
  taxAmount: Amount;
  account: { id: string; name: string };
  moneyAccount: { id: string; name: string };
  description: string;
  party: string | null;
  reference: string | null;
  customerPaymentId: string | null;
  supplierPaymentId: string | null;
  recordedBy: Person | null;
  voidedAt: string | null;
  voidReason: string | null;
}

interface Owed {
  count: number;
  amount: Amount;
  overdueCount: number;
  overdueAmount: Amount;
}

export interface Summary {
  revenue: Amount;
  expenses: Amount;
  profit: Amount;
  taxCollected: Amount;
  taxPaid: Amount;
  byAccount: {
    type: "INCOME" | "EXPENSE";
    accountId: string;
    name: string;
    amount: Amount;
  }[];
  moneyAccounts: { id: string; name: string; balance: Amount }[];
  receivable: Owed;
  payable: Owed;
}

export interface OpenInvoice {
  id: string;
  invoiceNumber: string;
  party: string;
  dueDate: string | null;
  isOverdue: boolean;
  totalAmount: Amount;
  paidAmount: Amount;
  balance: Amount;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  totalPages: number;
}

export const TYPE_LABEL: Record<TransactionType, string> = {
  INCOME: "Income",
  EXPENSE: "Expense",
  TRANSFER: "Transfer",
};

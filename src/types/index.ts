import type { TransactionType } from '../constants/transactionTypes';

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  date: string; // YYYY-MM-DD
  my_account_id?: string; // Optional foreign key to my_accounts.id
  info?: string; // Optional comment/note about the transaction
}

export interface Company {
  id: number;
  short_name: string;
  long_name: string;
  close_time?: string;
  auto_close?: boolean;
  ddd_soft_breach?: boolean;
  algorithmic_allowed?: boolean;
}

export interface AccountTable {
  id: number;
  name: string;
  company_id: number;
  initial_balance?: number | null;
  eval1_id?: number | null;
  eval2_id?: number | null;
  eval3_id?: number | null;
  funded_id?: number | null;
  f_min_profit_days?: number;
  e_min_profit_days?: number;
  e_min_days?: number;
  f_min_days?: number;
  a_profit_day_usd?: number;
  news_minutes?: number;
  e_ddd_usd?: number;
  f_ddd_usd?: number;
}

export interface EvaluationConfiguration {
  id: number;
  e_target_usd: number | null;
  e_consistency_pct: number | null;
  e_ddd_usd: number | null;
  e_ddd_soft_breach: boolean | null;
}

export interface MddConfiguration {
  id: number;
  mdd_type: string | null;
  mdd_usd: number | null;
  highest_mdd_account: number | null;
}

export interface FundedProfitDayConfiguration {
  id: number;
  f_min_profit_days: number | null;
  f_profit_day_usd: number | null;
}

export interface PurchaseInvoice {
  id: string;
  storage_path: string;
  original_filename: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string;
}

export interface MyAccount {
  id: string;
  account_id: number;
  date: string; // YYYY-MM-DD
  ref: string;
  state: 'active' | 'closed' | 'pending';
  eval_pass?: boolean;
  cost?: number;
  invoice_id?: string | null;
  receipt_required?: boolean;
}

export interface ActiveAccount {
  ref: string; // primary key and matches my_accounts.ref
  stage: string;
  last_trade: string; // YYYY-MM-DD
  withdrawal_date: string; // YYYY-MM-DD
  balance: number;
  criteria?: string;
  current_mdd?: number;
  target_account?: number;
  profit_days?: number;
  nt_display_name?: string | null;
}

export interface BankAccount {
  id?: string;
  date: string; // YYYY-MM-DD
  wise_usd: number;
  rise_usd: number;
  plane_usd?: number;
}

export interface EconomicEvent {
  id?: number;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss±offset (e.g., '08:30:00-04')
  title: string;
}

export interface FinanceState {
  transactions: Transaction[];
  myAccounts: MyAccount[];
  accounts: AccountTable[];
  companies: Company[];
  activeAccounts: ActiveAccount[];
  bankAccounts: BankAccount[];
  economicEvents: EconomicEvent[];
  evaluationConfigurations: EvaluationConfiguration[];
  fundedProfitDayConfigurations: FundedProfitDayConfiguration[];
  purchaseInvoices: PurchaseInvoice[];
  purchaseInvoiceLoadError: string | null;
}

export type FinanceAction =
  | { type: 'ADD_TRANSACTION'; payload: Omit<Transaction, 'id'> }
  | { type: 'DELETE_TRANSACTION'; payload: string };

export type FinanceContextValue = {
  state: FinanceState;
  uploadPurchaseInvoice: (file: File) => Promise<PurchaseInvoice>;
  replaceAccountPurchaseInvoice: (accountId: string, file: File) => Promise<string | null>;
  deleteUnassignedPurchaseInvoice: (invoiceId: string) => Promise<boolean>;
  addTransaction: (transaction: Omit<Transaction, 'id'>) => Promise<Transaction | undefined>;
  deleteTransaction: (id: string) => Promise<void>;
  addMyAccount: (account: Omit<MyAccount, 'id'> & { cost?: number }) => Promise<MyAccount>;
  updateMyAccount: (id: string, updates: Partial<Omit<MyAccount, 'id'>>) => Promise<boolean>;
  updateTransaction: (id: string, updates: Partial<Omit<Transaction, 'id'>>) => Promise<void>;
  addActiveAccount: (account: ActiveAccount) => Promise<void>;
  updateActiveAccount: (ref: string, updates: Partial<Omit<ActiveAccount, 'ref'>>) => Promise<boolean>;
  assignNinjaTraderAccount: (ref: string, displayName: string | null) => Promise<void>;
  closeAccount: (ref: string) => Promise<void>;
  balance: number;
  profit: number;
  transactionFormVisible: boolean;
  transactionListVisible: boolean;
};

// Backtest Types
export interface Trade {
  trade: number;
  instrument: string;
  strategy: string;
  version: string;
  qty: number;
  direction: string;
  entry_time: string;
  entry_price: number;
  exit_time: string;
  exit_price: number;
  profit: number;
  commission: number;
  mae: number;
  mfe: number;
}

export interface PeriodMetrics {
  profit_factor: number;
  total_profit: number;
  num_trades: number;
}

export interface StrategyVariantResults {
  variant: string;
  in_sample_1: PeriodMetrics;
  in_sample_2: PeriodMetrics;
  out_of_sample: PeriodMetrics;
}

export interface StrategyBacktest {
  name: string;
  variants: StrategyVariantResults[];
}

import React, { useState } from 'react';
import { FileText, Upload, X, Trash2 } from 'lucide-react';
import { useFinance } from '../hooks/useFinance';
import { formatCurrency } from '../utils/formatters';
import BalanceChart from './BalanceChart';
import type { MyAccount } from '../types';

const BalanceDisplay: React.FC = () => {
  const { state, uploadPurchaseInvoice, updateMyAccount, deleteUnassignedPurchaseInvoice } = useFinance();

  const [selectedAccount, setSelectedAccount] = useState<number | ''>('');
  const [selectedCompany, setSelectedCompany] = useState<number | ''>('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [invoiceAccount, setInvoiceAccount] = useState<MyAccount | null>(null);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [invoiceAssignmentError, setInvoiceAssignmentError] = useState('');
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);
  const [invoiceCleanupError, setInvoiceCleanupError] = useState('');
  const [invoiceCleanupNotice, setInvoiceCleanupNotice] = useState('');
  const [deletingInvoiceId, setDeletingInvoiceId] = useState<string | null>(null);

  const accountsMissingInvoices = state.myAccounts.filter(
    account => account.receipt_required && !account.invoice_id,
  );
  const unassignedInvoices = state.purchaseInvoices.filter(
    invoice => !state.myAccounts.some(account => account.invoice_id === invoice.id),
  );

  const myAccountById = React.useMemo(() => {
    return state.myAccounts.reduce<Record<string, typeof state.myAccounts[0]>>((acc, my) => {
      acc[my.id] = my;
      return acc;
    }, {});
  }, [state.myAccounts]);

  const accountById = React.useMemo(() => {
    return state.accounts.reduce<Record<number, typeof state.accounts[0]>>((acc, account) => {
      acc[account.id] = account;
      return acc;
    }, {});
  }, [state.accounts]);

  const filteredTransactions = state.transactions.filter(tx => {
    // Apply account/company filters
    if (selectedAccount !== '') {
      const myAccount = tx.my_account_id ? myAccountById[tx.my_account_id] : undefined;
      if (!myAccount || myAccount.account_id !== selectedAccount) {
        return false;
      }
    }

    if (selectedCompany !== '') {
      const myAccount = tx.my_account_id ? myAccountById[tx.my_account_id] : undefined;
      const account = myAccount ? accountById[myAccount.account_id] : undefined;
      if (!account || account.company_id !== selectedCompany) {
        return false;
      }
    }

    const txDate = new Date(tx.date);
    if (startDate && txDate < new Date(startDate)) {
      return false;
    }
    if (endDate && txDate > new Date(endDate)) {
      return false;
    }

    return true;
  });

  // Bank account data (using latest record)
  const latestBankAccount = state.bankAccounts.length > 0 ? state.bankAccounts[0] : null;
  const wiseUSD = latestBankAccount ? latestBankAccount.wise_usd : 0;
  const riseUSD = latestBankAccount ? latestBankAccount.rise_usd : 0;
  const planeUSD = latestBankAccount ? (latestBankAccount.plane_usd ?? 0) : 0;
  const bankAccountDate = latestBankAccount ? latestBankAccount.date : '';

  // Calculate transactions after bank account date
  const transactionsAfterBankDate = latestBankAccount
    ? state.transactions.filter(tx => new Date(tx.date) > new Date(bankAccountDate))
    : [];

  // Calculate transaction results (income - expenses)
  const transactionResults = transactionsAfterBankDate.reduce((sum, tx) => {
    if (tx.type === 'payout' || tx.type === 'dividends') {
      return sum + tx.amount;
    } else if (tx.type === 'buy_account' || tx.type === 'reset_account' || tx.type === 'activation_fee' || tx.type === 'renew_subscription' || tx.type === 'VPS' || tx.type === 'income_tax' || tx.type === 'data') {
      return sum - tx.amount;
    }
    return sum;
  }, 0);

  // Caja Actual = sum of three accounts + transaction results
  const cajaActual = latestBankAccount ? (wiseUSD + riseUSD + planeUSD + transactionResults) : 0;

  const closeInvoiceAssignment = () => {
    setInvoiceAccount(null);
    setSelectedInvoiceId('');
    setInvoiceFile(null);
    setInvoiceAssignmentError('');
  };

  const saveInvoiceAssignment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!invoiceAccount || isSavingInvoice) return;
    if (!selectedInvoiceId && !invoiceFile) {
      setInvoiceAssignmentError('Elige una factura existente o selecciona un archivo para subir.');
      return;
    }

    setIsSavingInvoice(true);
    setInvoiceAssignmentError('');
    try {
      let invoiceId = selectedInvoiceId;
      if (invoiceFile) {
        const uploadedInvoice = await uploadPurchaseInvoice(invoiceFile);
        invoiceId = uploadedInvoice.id;
      }

      const saved = await updateMyAccount(invoiceAccount.id, { invoice_id: invoiceId });
      if (!saved) {
        setInvoiceAssignmentError('No se pudo vincular la factura a la cuenta. La factura subida permanece disponible para volver a asignarla.');
        return;
      }

      closeInvoiceAssignment();
    } catch (error) {
      setInvoiceAssignmentError(error instanceof Error ? error.message : 'No se pudo guardar la factura.');
    } finally {
      setIsSavingInvoice(false);
    }
  };

  const deleteOrphanInvoice = async (invoiceId: string, filename: string) => {
    if (!window.confirm(`¿Eliminar "${filename}" de Supabase? Esta factura no está asignada a ninguna cuenta.`)) {
      return;
    }

    setDeletingInvoiceId(invoiceId);
    setInvoiceCleanupError('');
    setInvoiceCleanupNotice('');
    try {
      const deleted = await deleteUnassignedPurchaseInvoice(invoiceId);
      if (!deleted) {
        setInvoiceCleanupError(`No se eliminó "${filename}" porque ahora está asignada a una cuenta. Recarga la página para actualizar la lista.`);
        return;
      }
      setInvoiceCleanupNotice(`Se eliminó "${filename}" de Storage y de los registros de facturas.`);
    } catch (error) {
      setInvoiceCleanupError(error instanceof Error ? error.message : `No se pudo eliminar "${filename}".`);
    } finally {
      setDeletingInvoiceId(null);
    }
  };

  return (
    <div className="bg-gray-900 p-6 rounded-lg shadow-md mb-6 max-w-xl mx-auto">
      <h2 className="text-2xl text-gray-400 font-semibold mb-6">Balance</h2>
      {state.purchaseInvoiceLoadError && (
        <div role="alert" className="mb-5 rounded border border-red-800 bg-red-950 p-4 text-sm text-red-200">
          No se pudieron cargar las facturas: {state.purchaseInvoiceLoadError}
        </div>
      )}
      {accountsMissingInvoices.length > 0 && (
        <section className="mb-6 rounded border border-amber-700 bg-amber-950/40 p-4" aria-labelledby="missing-invoices-title">
          <h3 id="missing-invoices-title" className="mb-2 font-semibold text-amber-200">
            Facturas pendientes ({accountsMissingInvoices.length})
          </h3>
          <p className="mb-3 text-sm text-amber-100/80">
            Asigna una factura a cada cuenta nueva. Una misma factura puede asociarse a varias cuentas.
          </p>
          <ul className="space-y-2">
            {accountsMissingInvoices.map(account => {
              const details = accountById[account.account_id];
              const company = details
                ? state.companies.find(item => item.id === details.company_id)
                : undefined;
              return (
                <li key={account.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 text-gray-200">
                    {account.ref} · {company?.short_name ?? 'Empresa desconocida'} · {details?.name ?? `Cuenta ${account.account_id}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceAccount(account);
                      setInvoiceAssignmentError('');
                    }}
                    className="inline-flex shrink-0 items-center gap-2 rounded bg-amber-600 px-3 py-1.5 font-medium text-gray-950 hover:bg-amber-500"
                  >
                    <FileText size={16} />
                    Asignar factura
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {unassignedInvoices.length > 0 && (
        <section className="mb-6 rounded border border-gray-700 bg-gray-800/60 p-4" aria-labelledby="orphan-invoices-title">
          <h3 id="orphan-invoices-title" className="mb-2 font-semibold text-gray-200">
            Facturas sin cuentas asignadas ({unassignedInvoices.length})
          </h3>
          <p className="mb-3 text-sm text-gray-400">
            Revisa y elimina las facturas que ya no necesites. Antes de borrar, la app vuelve a comprobar que ninguna cuenta las esté usando.
          </p>
          {invoiceCleanupError && (
            <p role="alert" className="mb-3 text-sm text-red-300">{invoiceCleanupError}</p>
          )}
          {invoiceCleanupNotice && (
            <p role="status" className="mb-3 text-sm text-green-300">{invoiceCleanupNotice}</p>
          )}
          <ul className="space-y-2">
            {unassignedInvoices.map(invoice => (
              <li key={invoice.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-gray-300">{invoice.original_filename}</span>
                <button
                  type="button"
                  onClick={() => void deleteOrphanInvoice(invoice.id, invoice.original_filename)}
                  disabled={deletingInvoiceId === invoice.id}
                  className="inline-flex shrink-0 items-center gap-2 rounded bg-red-900 px-3 py-1.5 font-medium text-red-100 hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                  aria-label={`Eliminar factura ${invoice.original_filename}`}
                >
                  <Trash2 size={16} />
                  {deletingInvoiceId === invoice.id ? 'Eliminando...' : 'Eliminar'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className='flex flex-col items-center justify-center gap-6'>
        <div className="text-center">
          <p className="text-sm text-gray-400">Caja Actual</p>
          <p className="text-4xl font-bold text-blue-600">{formatCurrency(cajaActual)}</p>
        </div>
        <div>
          <div className="grid grid-cols-3 gap-6 mb-2">
            <div className="text-center">
              <p className="text-sm text-gray-400">WISE</p>
              <p className="text-xl font-bold text-gray-600">{formatCurrency(wiseUSD)}</p>
            </div>
            <div className="text-center">
              <p className="text-sm text-gray-400">RISE</p>
              <p className="text-xl font-bold text-gray-600">{formatCurrency(riseUSD)}</p>
            </div>
            <div className="text-center">
              <p className="text-sm text-gray-400">PLANE</p>
              <p className="text-xl font-bold text-gray-600">{formatCurrency(planeUSD)}</p>
            </div>
          </div>
          {bankAccountDate && <p className="text-xs text-gray-500 text-center">Registrado: {bankAccountDate}</p>}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 mt-6">
        <div className="text-center">
          <p className="text-sm text-gray-400">Resultados</p>
          <p className='text-xl font-bold text-blue-600'>
            {formatCurrency(transactionResults)}
          </p>
        </div>
        <div className="text-center">
          <p className="text-sm text-gray-400">Beneficio</p>
          <p className={`text-xl font-bold ${(wiseUSD - riseUSD) > 0 ? 'text-green-600' : (wiseUSD - riseUSD) === 0 ? 'text-gray-400' : 'text-red-700'}`}>{formatCurrency(wiseUSD - riseUSD)}</p>
        </div>
        <div className="text-center">
          <p className="text-sm text-gray-400">ROI</p>
          <p className={`text-xl font-bold ${(wiseUSD - riseUSD) > 0 ? 'text-green-600' : (wiseUSD - riseUSD) === 0 ? 'text-gray-400' : 'text-red-700'}`}>{wiseUSD > 0 ? (((wiseUSD - riseUSD) / riseUSD) * 100).toFixed(2) : '0.00'}%</p>
        </div>
      </div>

      <div className="mt-6 bg-gray-800 p-4 rounded">
        <h3 className="text-sm text-gray-400 mb-3">Filtros del gráfico</h3>
        <div className="">
          <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
            <div>
              <label className="block text-gray-400 text-sm mb-1">Empresa</label>
              <select
                value={selectedCompany}
                onChange={(e) => {
                  const value = e.target.value;
                  setSelectedCompany(value ? Number(value) : '');
                  setSelectedAccount('');
                }}
                className="w-full bg-gray-700 text-white px-3 py-2 rounded"
              >
                <option value="">Todas</option>
                {Array.from(new Set(
                  state.transactions
                    .filter(t => t.my_account_id)
                    .map(t => {
                      const myAcc = state.myAccounts.find(m => m.id === t.my_account_id);
                      const acc = myAcc ? state.accounts.find(a => a.id === myAcc.account_id) : undefined;
                      return acc?.company_id;
                    })
                    .filter(Boolean)
                ))
                  .map(companyId => state.companies.find(c => c.id === companyId))
                  .filter(Boolean)
                  .map(company => (
                    <option key={company!.id} value={company!.id}>{company!.short_name}</option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-gray-400 text-sm mb-1">Cuenta</label>
              <select
                value={selectedAccount}
                onChange={(e) => setSelectedAccount(e.target.value ? Number(e.target.value) : '')}
                className={`w-full px-3 py-2 rounded ${
                  selectedCompany === '' ? 'bg-gray-600 text-gray-400 cursor-not-allowed' : 'bg-gray-700 text-white'
                }`}
                disabled={selectedCompany === ''}
              >
                <option value="">Todas</option>
                {state.accounts
                  .filter(a => (selectedCompany ? a.company_id === selectedCompany : true))
                  .filter(a => state.transactions.some(t => {
                    const myAcc = state.myAccounts.find(m => m.id === t.my_account_id);
                    return myAcc?.account_id === a.id;
                  }))
                  .map(account => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
              </select>
            </div>
          </div>
          <div className='grid grid-cols-1 md:grid-cols-2 gap-4 mt-2'>
            <div>
              <label className="block text-gray-400 text-sm mb-1">Desde</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full bg-gray-700 text-white px-3 py-2 rounded"
                />
            </div>
            <div>
              <label className="block text-gray-400 text-sm mb-1">Hasta</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full bg-gray-700 text-white px-3 py-2 rounded"
                />
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2 mb-6 w-xl">
        <BalanceChart transactions={filteredTransactions} />
      </div>

      {invoiceAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !isSavingInvoice) {
              closeInvoiceAssignment();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-assignment-title"
            className="w-full max-w-lg rounded-lg bg-gray-900 p-6 shadow-xl"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h3 id="invoice-assignment-title" className="text-lg font-semibold text-gray-200">
                  Asignar factura
                </h3>
                <p className="text-sm text-gray-400">
                  {invoiceAccount.ref} · {accountById[invoiceAccount.account_id]?.name ?? `Cuenta ${invoiceAccount.account_id}`}
                </p>
              </div>
              <button
                type="button"
                onClick={closeInvoiceAssignment}
                disabled={isSavingInvoice}
                className="text-gray-400 hover:text-gray-200 disabled:opacity-50"
                aria-label="Cerrar"
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={saveInvoiceAssignment} className="space-y-5">
              <div>
                <label htmlFor="existing-purchase-invoice" className="mb-2 block text-sm text-gray-300">
                  Usar una factura ya subida
                </label>
                <select
                  id="existing-purchase-invoice"
                  value={selectedInvoiceId}
                  onChange={event => {
                    setSelectedInvoiceId(event.target.value);
                    if (event.target.value) setInvoiceFile(null);
                  }}
                  className="w-full rounded bg-gray-800 px-3 py-2 text-gray-100"
                  disabled={state.purchaseInvoices.length === 0 || isSavingInvoice}
                >
                  <option value="">Selecciona una factura...</option>
                  {state.purchaseInvoices.map(invoice => (
                    <option key={invoice.id} value={invoice.id}>
                      {invoice.original_filename} · {(invoice.size_bytes / 1024 / 1024).toFixed(2)} MB
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-center text-xs text-gray-500">o sube una factura nueva</div>
              <div>
                <label htmlFor="purchase-invoice-file" className="mb-2 block text-sm text-gray-300">
                  Archivo (PDF o imagen)
                </label>
                <input
                  id="purchase-invoice-file"
                  type="file"
                  accept=".pdf,image/*"
                  onChange={event => {
                    setInvoiceFile(event.target.files?.[0] ?? null);
                    if (event.target.files?.[0]) setSelectedInvoiceId('');
                  }}
                  disabled={isSavingInvoice}
                  className="block w-full text-sm text-gray-300 file:mr-3 file:rounded file:border-0 file:bg-gray-700 file:px-3 file:py-2 file:text-gray-100 hover:file:bg-gray-600"
                />
                {invoiceFile && (
                  <p className="mt-2 text-xs text-gray-400">
                    {invoiceFile.name} · {(invoiceFile.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                )}
              </div>
              {invoiceAssignmentError && (
                <p role="alert" className="text-sm text-red-400">{invoiceAssignmentError}</p>
              )}
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={closeInvoiceAssignment}
                  disabled={isSavingInvoice}
                  className="rounded bg-gray-700 px-4 py-2 text-gray-200 hover:bg-gray-600 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingInvoice}
                  className="inline-flex items-center gap-2 rounded bg-green-700 px-4 py-2 font-medium text-white hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload size={16} />
                  {isSavingInvoice ? 'Guardando...' : 'Guardar asignación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BalanceDisplay;
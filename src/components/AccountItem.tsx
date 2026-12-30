import React, { useState } from 'react';
import { Plus, Eye, Award, Pencil, Save, X, FileText } from 'lucide-react';
import { useFinance } from '../hooks/useFinance';
import TransactionForm from './TransactionForm';
import AccountTransactionsModal from './AccountTransactionsModal';
import { format } from 'date-fns';
import type { MyAccount } from '../types';
import { formatCurrency } from '../utils/formatters';
import { supabase } from '../lib/supabase';

interface AccountItemProps {
  account: MyAccount;
}

const AccountItem: React.FC<AccountItemProps> = ({ account }) => {
  const { state, updateMyAccount, replaceAccountPurchaseInvoice } = useFinance();
  const [showTransactionForm, setShowTransactionForm] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingEdits, setIsSavingEdits] = useState(false);
  const [replacementInvoiceFile, setReplacementInvoiceFile] = useState<File | null>(null);
  const [invoiceInputKey, setInvoiceInputKey] = useState(0);
  const [editError, setEditError] = useState('');
  const [invoiceNotice, setInvoiceNotice] = useState('');
  const [showInvoiceViewer, setShowInvoiceViewer] = useState(false);
  const [invoiceUrl, setInvoiceUrl] = useState<string | null>(null);
  const [invoiceError, setInvoiceError] = useState('');
  const [isLoadingInvoice, setIsLoadingInvoice] = useState(false);
  const [editValues, setEditValues] = useState({
    date: account.date,
    ref: account.ref,
    state: account.state,
    eval_pass: account.eval_pass ?? false,
  });

  // Find account details
  const accountDetails = state.accounts.find(a => a.id === account.account_id);
  const company = accountDetails ? state.companies.find(c => c.id === accountDetails.company_id) : null;
  const invoice = account.invoice_id
    ? state.purchaseInvoices.find(item => item.id === account.invoice_id)
    : undefined;
  const isInvoiceImage = invoice?.mime_type?.startsWith('image/') === true
    || /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(invoice?.original_filename ?? '');
  const isInvoicePdf = invoice?.mime_type === 'application/pdf'
    || invoice?.original_filename.toLowerCase().endsWith('.pdf') === true;

  // Check if account has buy_account transaction
  const hasBuyTransaction = state.transactions.some(t => t.type === 'buy_account' && t.my_account_id === account.id);

  // Calculate results (total payouts and total incomes)
  const totalPayouts = state.transactions
    .filter(t => t.type === 'payout' && t.my_account_id === account.id)
    .reduce((sum, t) => sum + t.amount, 0);
  const totalExpenses = state.transactions
    .filter(t => (t.type === 'buy_account' || t.type === 'activation_fee' || t.type === 'reset_account' || t.type === 'renew_subscription' || t.type === 'data') && t.my_account_id === account.id)
    .reduce((sum, t) => sum + t.amount, 0);
  const accountResults = totalPayouts - totalExpenses

  const accountName = company && accountDetails ? `${company.short_name} - ${accountDetails.name} (${account.account_id})` : `Cuenta ID: ${account.account_id}`;

  const handleSave = async () => {
    setIsSavingEdits(true);
    setEditError('');
    setInvoiceNotice('');
    try {
      const saved = await updateMyAccount(account.id, {
        date: editValues.date,
        ref: editValues.ref,
        state: editValues.state,
        eval_pass: editValues.eval_pass,
      });
      if (!saved) {
        throw new Error('No se pudieron guardar los datos de la cuenta.');
      }

      if (replacementInvoiceFile) {
        try {
          const cleanupWarning = await replaceAccountPurchaseInvoice(account.id, replacementInvoiceFile);
          if (cleanupWarning) setInvoiceNotice(cleanupWarning);
        } catch (error) {
          const reason = error instanceof Error ? error.message : 'Error desconocido.';
          setEditError(`Los datos de la cuenta se guardaron, pero no se pudo cambiar la factura: ${reason}`);
          return;
        }
      }

      setReplacementInvoiceFile(null);
      setInvoiceInputKey(key => key + 1);
      setIsEditing(false);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'No se pudieron guardar los cambios.');
    } finally {
      setIsSavingEdits(false);
    }
  };

  const handleShowInvoice = async () => {
    setShowInvoiceViewer(true);
    setInvoiceUrl(null);
    setInvoiceError('');
    setIsLoadingInvoice(true);
    try {
      if (!invoice) {
        throw new Error('No se encontraron los datos de la factura asignada.');
      }

      const { data, error } = await supabase.storage
        .from('purchase-invoices')
        .createSignedUrl(invoice.storage_path, 300);
      if (error) {
        throw new Error(`No se pudo abrir la factura: ${error.message}`);
      }
      setInvoiceUrl(data.signedUrl);
    } catch (error) {
      setInvoiceError(error instanceof Error ? error.message : 'No se pudo abrir la factura.');
    } finally {
      setIsLoadingInvoice(false);
    }
  };

  const closeInvoiceViewer = () => {
    setShowInvoiceViewer(false);
    setInvoiceUrl(null);
    setInvoiceError('');
  };

  const isActive = account.state === 'active';

  return (
    <div className={`p-4 bg-gray-800 rounded-lg transition-all ${
      isActive
        ? ' border-l-4 border-l-green-500'
        : ''
    }`}>
      <div className="flex items-center justify-between">
        <div>
          {isEditing ? (
            <div className="space-y-2">
              <div>
                <p className="text-gray-400 text-xs">Factura actual</p>
                <p className="text-sm text-gray-200">
                  {invoice?.original_filename ?? (account.invoice_id ? 'No se pudieron cargar los datos' : 'Sin factura asignada')}
                </p>
                {account.invoice_id && invoice && (
                  <button
                    type="button"
                    onClick={() => void handleShowInvoice()}
                    className="mt-1 inline-flex items-center gap-1 text-sm text-violet-300 hover:text-violet-200"
                  >
                    <FileText size={14} /> Ver factura actual
                  </button>
                )}
              </div>
              <div>
                <label htmlFor={`replace-invoice-${account.id}`} className="text-gray-400 text-xs">
                  Cambiar factura
                </label>
                <input
                  key={invoiceInputKey}
                  id={`replace-invoice-${account.id}`}
                  type="file"
                  accept=".pdf,image/*"
                  disabled={isSavingEdits}
                  onChange={event => {
                    setReplacementInvoiceFile(event.target.files?.[0] ?? null);
                    setEditError('');
                  }}
                  className="mt-1 block w-full text-sm text-gray-300 file:mr-3 file:rounded file:border-0 file:bg-gray-700 file:px-3 file:py-2 file:text-gray-100 hover:file:bg-gray-600"
                />
                {replacementInvoiceFile && (
                  <p className="mt-1 text-xs text-gray-400">{replacementInvoiceFile.name}</p>
                )}
              </div>
              <div>
                <label className="text-gray-400 text-xs">Fecha</label>
                <input
                  type="date"
                  value={editValues.date}
                  onChange={(e) => setEditValues(prev => ({ ...prev, date: e.target.value }))}
                  className="w-full bg-gray-900 text-gray-200 px-2 py-1 rounded"
                />
              </div>
              <div>
                <label className="text-gray-400 text-xs">Referencia</label>
                <input
                  value={editValues.ref}
                  onChange={(e) => setEditValues(prev => ({ ...prev, ref: e.target.value }))}
                  className="w-full bg-gray-900 text-gray-200 px-2 py-1 rounded"
                />
              </div>
              <div>
                <label className="text-gray-400 text-xs">Estado</label>
                <select
                  value={editValues.state}
                  onChange={(e) => setEditValues(prev => ({ ...prev, state: e.target.value as any }))}
                  className="w-full bg-gray-900 text-gray-200 px-2 py-1 rounded"
                >
                  <option value="active">Activa</option>
                  <option value="closed">Cerrada</option>
                  <option value="pending">Pendiente</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-gray-400 text-xs">Eval Pass</label>
                <input
                  type="checkbox"
                  checked={editValues.eval_pass}
                  onChange={(e) => setEditValues(prev => ({ ...prev, eval_pass: e.target.checked }))}
                  className="w-4 h-4"
                />
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <p className={`font-medium ${
                  isActive ? 'text-gray-100' : 'text-gray-400'
                }`}>{accountName}</p>
                {isActive && <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>}
              </div>
              <p className={`text-sm ${
                isActive ? 'text-gray-400' : 'text-gray-600'
              }`}>{format(new Date(account.date), 'dd/MM/yyyy')}</p>
              <p className={`text-sm ${
                isActive ? 'text-gray-400' : 'text-gray-600'
              }`}>Ref: {account.ref}</p>
              <p className={`text-sm ${
                isActive ? 'text-green-400 font-medium' : 'text-gray-500'
              }`}>Estado: {account.state}</p>
              {account.receipt_required && !account.invoice_id && (
                <p role="status" className="mt-1 inline-flex items-center gap-1 rounded bg-amber-950 px-2 py-1 text-xs font-medium text-amber-300">
                  <FileText className="h-3.5 w-3.5" />
                  Falta factura
                </p>
              )}
              {!hasBuyTransaction && (
                <p className="text-red-500 text-sm">⚠️ Sin transacción de compra</p>
              )}
            </>
          )}
        </div>
        <div className='text-center'>
          {account.eval_pass ? <div className='flex text-amber-400 justify-center'><p className=''> Eval Pass</p><Award className='h-5 w-5' /></div> : ''}
          <p className="text-gray-400 text-sm">Pagos: {formatCurrency(totalPayouts)}</p>
          {/* <p className='text-gray-400'>Resultado:</p> */}
          <p className={`text-xl font-bold text-gray-300 ${accountResults > 0 ? 'text-green-600' : 'text-red-700'}`}>{formatCurrency(accountResults)}</p>
        </div>
        <div className="flex gap-2">
          {isEditing ? (
            <>
              <button
                onClick={handleSave}
                disabled={isSavingEdits}
                className="bg-green-600 text-white px-3 py-1 rounded hover:bg-green-500 flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="h-4 w-4" /> {isSavingEdits ? 'Guardando...' : 'Guardar'}
              </button>
              <button
                onClick={() => {
                  setIsEditing(false);
                  setReplacementInvoiceFile(null);
                  setInvoiceInputKey(key => key + 1);
                  setEditError('');
                }}
                disabled={isSavingEdits}
                className="bg-gray-700 text-white px-3 py-1 rounded hover:bg-gray-600 flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-4 w-4" /> Cancelar
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  setEditError('');
                  setIsEditing(true);
                }}
                className="bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-500 flex items-center gap-1"
              >
                <Pencil className="h-4 w-4" /> Edit
              </button>
              <button
                onClick={() => setShowTransactionForm(!showTransactionForm)}
                className="bg-amber-700 text-white px-3 py-1 rounded hover:bg-amber-600 flex items-center gap-1"
              >
                <Plus className="h-4 w-4" /> T
              </button>
              <button
                onClick={() => setShowModal(true)}
                className="bg-sky-900 text-white px-3 py-1 rounded hover:bg-sky-700 flex items-center gap-1"
              >
                <Eye className="h-4 w-4" /> T
              </button>
              {account.invoice_id && (
                <button
                  type="button"
                  onClick={() => void handleShowInvoice()}
                  className="bg-violet-900 text-white px-3 py-1 rounded hover:bg-violet-700 flex items-center"
                  title="Ver factura"
                  aria-label={`Ver factura de ${accountName}`}
                >
                  <FileText className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {editError && <p role="alert" className="mt-3 text-sm text-red-300">{editError}</p>}
      {invoiceNotice && <p role="status" className="mt-3 text-sm text-amber-300">{invoiceNotice}</p>}
      {showTransactionForm && (
        <div className="mt-4">
          <TransactionForm accountId={account.id} onClose={() => setShowTransactionForm(false)} />
        </div>
      )}
      {showModal && (
        <AccountTransactionsModal accountId={account.id} onClose={() => setShowModal(false)} />
      )}
      {showInvoiceViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-75 p-4">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg bg-gray-900 p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-100">Factura · {accountName}</h3>
              <button
                type="button"
                onClick={closeInvoiceViewer}
                className="text-gray-400 hover:text-gray-100"
                aria-label="Cerrar factura"
              >
                <X className="h-6 w-6" />
              </button>
            </div>
            {isLoadingInvoice && <p className="text-gray-300">Cargando factura...</p>}
            {invoiceError && <p role="alert" className="text-red-300">{invoiceError}</p>}
            {invoiceUrl && isInvoiceImage && (
              <img src={invoiceUrl} alt={`Factura de ${accountName}`} className="max-h-[78vh] self-center object-contain" />
            )}
            {invoiceUrl && isInvoicePdf && (
              <iframe
                src={invoiceUrl}
                title={`Factura de ${accountName}`}
                className="h-[78vh] w-full rounded border-0"
              />
            )}
            {invoiceUrl && !isInvoiceImage && !isInvoicePdf && (
              <a href={invoiceUrl} target="_blank" rel="noreferrer" className="text-blue-300 underline">
                Abrir factura en una pestaña nueva
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AccountItem;
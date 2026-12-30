import React, { useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import { useFinance } from '../hooks/useFinance';
import { format } from 'date-fns';

const splitCostInCents = (cost: string, accountCount: number): number[] | undefined => {
  if (!/^\d+(\.\d{1,2})?$/.test(cost)) return undefined;
  const totalCents = Math.round(Number(cost) * 100);
  if (!Number.isSafeInteger(totalCents)) return undefined;

  const baseCents = Math.floor(totalCents / accountCount);
  const extraCents = totalCents % accountCount;
  return Array.from(
    { length: accountCount },
    (_, index) => baseCents + (index < extraCents ? 1 : 0),
  );
};

const AccountForm: React.FC = () => {
  const { state: financeState, addMyAccount, uploadPurchaseInvoice } = useFinance();
  const [numberOfAccounts, setNumberOfAccounts] = useState(1);
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [references, setReferences] = useState<string[]>(['']);
  const [accountState, setAccountState] = useState<'active' | 'closed' | 'pending'>('active');
  const [cost, setCost] = useState('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const costSharesPreview = splitCostInCents(cost, numberOfAccounts);

  const handleAccountCountChange = (count: number) => {
    setNumberOfAccounts(count);
    setReferences(current => current.length >= count
      ? current
      : [...current, ...Array.from({ length: count - current.length }, () => '')]);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsedAccountId = Number(accountId);
    const totalCost = Number(cost);
    const trimmedReferences = references
      .slice(0, numberOfAccounts)
      .map(reference => reference.trim());

    if (!Number.isInteger(parsedAccountId) || parsedAccountId <= 0 || !date || !accountState) {
      setError('Completa los datos de cuenta y fecha correctamente.');
      return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cost) || !Number.isFinite(totalCost) || totalCost < 0) {
      setError('Introduce un coste total válido con un máximo de dos decimales.');
      return;
    }
    if (trimmedReferences.some(reference => !reference)) {
      setError('Completa la referencia de cada cuenta.');
      return;
    }

    const normalizedReferences = trimmedReferences.map(reference => reference.toLocaleLowerCase());
    if (new Set(normalizedReferences).size !== normalizedReferences.length) {
      setError('Las referencias de las cuentas deben ser únicas entre sí.');
      return;
    }
    const existingReferences = new Set(
      financeState.myAccounts.map(account => account.ref.trim().toLocaleLowerCase()),
    );
    const duplicateReference = trimmedReferences.find(
      reference => existingReferences.has(reference.toLocaleLowerCase()),
    );
    if (duplicateReference) {
      setError(`La referencia "${duplicateReference}" ya está asignada a otra cuenta.`);
      return;
    }

    const costSharesInCents = splitCostInCents(cost, numberOfAccounts);
    if (!costSharesInCents) {
      setError('El coste total es demasiado grande.');
      return;
    }
    const costsPerAccount = costSharesInCents.map(cents => cents / 100);

    setIsSubmitting(true);
    let createdCount = 0;
    let invoiceId: string | null = null;
    try {
      if (invoiceFile) {
        const uploadedInvoice = await uploadPurchaseInvoice(invoiceFile);
        invoiceId = uploadedInvoice.id;
        setInvoiceFile(null);
        setFileInputKey(key => key + 1);
      }

      for (let index = 0; index < numberOfAccounts; index += 1) {
        await addMyAccount({
          account_id: parsedAccountId,
          date,
          ref: trimmedReferences[index],
          state: accountState,
          cost: costsPerAccount[index],
          invoice_id: invoiceId || null,
        });
        createdCount += 1;
      }

      setAccountId('');
      setDate(format(new Date(), 'yyyy-MM-dd'));
      setReferences(['']);
      setNumberOfAccounts(1);
      setAccountState('active');
      setCost('');
      setInvoiceFile(null);
      setFileInputKey(key => key + 1);
      setSuccess(`${createdCount} ${createdCount === 1 ? 'cuenta añadida' : 'cuentas añadidas'} correctamente.`);
      window.setTimeout(() => setSuccess(null), 4000);
    } catch (submitError) {
      const message = submitError instanceof Error
        ? submitError.message
        : 'Error al agregar las cuentas.';
      if (createdCount > 0) {
        setReferences(current => current.map((reference, index) =>
          index < createdCount ? '' : reference,
        ));
        setError(`Se añadieron ${createdCount} de ${numberOfAccounts} cuentas. ${message}`);
      } else {
        setError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-gray-900 p-6 rounded-lg shadow-md mb-6 max-w-xl mx-auto">
      <h2 className="text-2xl text-gray-400 font-semibold">
        Agregar Cuenta <Plus className="inline h-6 w-6 stroke-[3] font-bold" />
      </h2>

      {error && (
        <div role="alert" className="mt-4 rounded border border-red-700 bg-red-900 p-4 text-red-200">
          <p className="font-medium">Error</p>
          <p className="mt-1 text-sm">{error}</p>
        </div>
      )}

      {success && (
        <div role="status" className="mt-4 rounded border border-green-700 bg-green-900 p-4 text-green-200">
          <p className="font-medium">Éxito</p>
          <p className="mt-1 text-sm">{success}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-6">
        <fieldset disabled={isSubmitting} className="space-y-6">
          <div className="flex gap-2">
            <label className="mb-2 block text-sm font-medium text-gray-300">Número de cuentas</label>
            {[1, 2, 3, 4, 5].map(count => (
              <button
                key={count}
                type="button"
                aria-pressed={numberOfAccounts === count}
                onClick={() => handleAccountCountChange(count)}
                className={`h-9 w-9 rounded font-medium px-2 py-1 ${
                  numberOfAccounts === count
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                }`}
              >
                {count}
              </button>
            ))}
          </div>
        <div className="flex gap-4">
          <div className="flex-1">
            <label htmlFor="account-id" className="mb-2 block text-sm font-medium text-gray-300">
              ID de Cuenta
            </label>
            <input
              id="account-id"
              type="number"
              value={accountId}
              onChange={event => setAccountId(event.target.value)}
              className="w-full rounded border-gray-900 bg-gray-800 p-1 text-gray-200 placeholder:text-gray-600 focus:bg-gray-700 focus:outline-none"
              placeholder="123"
              min="1"
              step="1"
              required
            />
          </div>
          <div className="flex-1">
            <label htmlFor="account-date" className="mb-2 block text-sm font-medium text-gray-300">
              Fecha
            </label>
            <input
              id="account-date"
              type="date"
              value={date}
              onChange={event => setDate(event.target.value)}
              className="w-full rounded bg-gray-800 p-1 text-gray-200 focus:bg-gray-700 focus:outline-none"
              required
            />
          </div>
        </div>

        <div className="space-y-3">
          {Array.from({ length: numberOfAccounts }, (_, index) => (
            <div key={index}>
              <label htmlFor={`account-reference-${index}`} className="mb-2 block text-sm font-medium text-gray-300">
                Referencia {index + 1}
              </label>
              <input
                id={`account-reference-${index}`}
                type="text"
                value={references[index] ?? ''}
                onChange={event => {
                  const value = event.target.value;
                  setReferences(current => current.map((reference, referenceIndex) =>
                    referenceIndex === index ? value : reference,
                  ));
                }}
                className="w-full rounded border-gray-900 bg-gray-800 p-1 text-gray-200 placeholder:text-gray-600 focus:bg-gray-700 focus:outline-none"
                placeholder={`Referencia de la cuenta ${index + 1}`}
                required
              />
            </div>
          ))}
        </div>

        <div>
          <label htmlFor="account-total-cost" className="mb-2 block text-sm font-medium text-gray-300">
            Costo total de compra (USD)
          </label>
          <input
            id="account-total-cost"
            type="number"
            value={cost}
            onChange={event => setCost(event.target.value)}
            className="w-full rounded border-gray-900 bg-gray-800 p-1 text-gray-200 placeholder:text-gray-600 focus:bg-gray-700 focus:outline-none"
            placeholder="0.00"
            min="0"
            step="0.01"
            required
          />
          {cost !== '' && /^\d+(\.\d{1,2})?$/.test(cost) && (
            <div className="mt-2 text-xs text-gray-400">
              <p>Coste total: {Number(cost).toFixed(2)} USD</p>
              {costSharesPreview && (
                <p className="mt-1">
                  Reparto: {costSharesPreview
                    .map((cents, index) => `Cuenta ${index + 1}: ${(cents / 100).toFixed(2)} USD`)
                    .join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="account-invoice-file" className="mb-2 block text-sm font-medium text-gray-300">
              Factura (opcional)
            </label>
            <input
              key={fileInputKey}
              id="account-invoice-file"
              type="file"
              accept=".pdf,image/*"
              disabled={isSubmitting}
              onChange={event => {
                const file = event.target.files?.[0] ?? null;
                setInvoiceFile(file);
              }}
              className="block w-full text-sm text-gray-300 file:mr-3 file:rounded file:border-0 file:bg-gray-700 file:px-3 file:py-2 file:text-gray-100 hover:file:bg-gray-600"
            />
            {invoiceFile && (
              <p className="mt-1 text-xs text-gray-400">{invoiceFile.name}</p>
            )}
            <p className="mt-1 text-xs text-gray-500">
              La factura seleccionada se asignará a todas las cuentas de este lote. También podrás asignarla después desde Balance.
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="account-state" className="mb-2 block text-sm font-medium text-gray-300">
            Estado
          </label>
          <select
            id="account-state"
            value={accountState}
            onChange={event => setAccountState(event.target.value as 'active' | 'closed' | 'pending')}
            className="w-full rounded bg-gray-800 p-1 text-gray-200 focus:bg-gray-700 focus:outline-none"
            required
          >
            <option value="active">Activa</option>
            <option value="closed">Cerrada</option>
            <option value="pending">Pendiente</option>
          </select>
        </div>

        </fieldset>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded bg-blue-500 px-4 py-2 text-blue-100 hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Upload size={16} />
          {isSubmitting ? 'Añadiendo...' : `Agregar ${numberOfAccounts} ${numberOfAccounts === 1 ? 'cuenta' : 'cuentas'}`}
        </button>
      </form>
    </div>
  );
};

export default AccountForm;

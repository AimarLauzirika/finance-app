import { useEffect, useMemo, useState } from 'react';
import { fetchNinjaTraderAccounts, type NinjaTraderAccountSnapshot } from '../lib/ninjaTraderBridge';
import { formatCurrency } from '../utils/formatters';
import { useFinance } from '../hooks/useFinance';

const REFRESH_INTERVAL_MS = 5000;
const UNASSIGN_ACCOUNT = '__unassign__';

interface NinjaTraderAccountsTableProps {
  onAccountsSnapshot: (accounts: NinjaTraderAccountSnapshot[]) => void;
}

const NinjaTraderAccountsTable: React.FC<NinjaTraderAccountsTableProps> = ({ onAccountsSnapshot }) => {
  const { state, assignNinjaTraderAccount } = useFinance();
  const [accounts, setAccounts] = useState<NinjaTraderAccountSnapshot[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[] | null>(null);
  const [showSimulatedAccounts, setShowSimulatedAccounts] = useState(true);
  const [onlyConnectedAccounts, setOnlyConnectedAccounts] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>('Conectando con NinjaTrader...');
  const [assigningAccountId, setAssigningAccountId] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [savingAccountId, setSavingAccountId] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    let requestController: AbortController | undefined;

    const refresh = async () => {
      requestController = new AbortController();

      try {
        const snapshot = await fetchNinjaTraderAccounts(requestController.signal);
        if (!disposed) {
          setAccounts(snapshot.accounts);
          onAccountsSnapshot(snapshot.accounts);
          setLastUpdated(new Date());
          setBridgeError(null);
        }
      } catch (error) {
        if (!disposed && !(error instanceof DOMException && error.name === 'AbortError')) {
          onAccountsSnapshot([]);
          setBridgeError(
            error instanceof TypeError
              ? 'No se pudo conectar con NinjaTrader. Comprueba que el AddOn puente esté iniciado.'
              : error instanceof Error
                ? error.message
                : 'No se pudo leer la respuesta del puente de NinjaTrader.',
          );
        }
      } finally {
        if (!disposed) {
          timer = window.setTimeout(refresh, REFRESH_INTERVAL_MS);
        }
      }
    };

    void refresh();

    return () => {
      disposed = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
      requestController?.abort();
    };
  }, [onAccountsSnapshot]);

  const visibleAccounts = useMemo(() => {
    const selectedIds = selectedAccountIds ?? accounts.map(account => account.id);
    const selectedIdSet = new Set(selectedIds);

    return accounts
      .filter(account =>
        selectedIdSet.has(account.id)
        && (showSimulatedAccounts || !account.isSimulated),
      )
      .filter(account =>
        !onlyConnectedAccounts || account.connectionStatus === 'Connected',
      )
      .sort((a, b) => {
        const connectedOrder = Number(b.connectionStatus === 'Connected')
          - Number(a.connectionStatus === 'Connected');
        if (connectedOrder !== 0) {
          return connectedOrder;
        }

        const connectionOrder = a.connectionName.localeCompare(
          b.connectionName,
          undefined,
          { sensitivity: 'base', numeric: true },
        );
        return connectionOrder || a.accountName.localeCompare(
          b.accountName,
          undefined,
          { sensitivity: 'base', numeric: true },
        );
      });
  }, [accounts, selectedAccountIds, showSimulatedAccounts, onlyConnectedAccounts]);

  const toggleAccount = (accountId: string, checked: boolean) => {
    const currentlySelected = selectedAccountIds ?? accounts.map(account => account.id);
    setSelectedAccountIds(
      checked
        ? [...currentlySelected, accountId]
        : currentlySelected.filter(id => id !== accountId),
    );
  };

  const assignableAccounts = useMemo(() => {
    const activeRecordRefs = new Set(state.activeAccounts.map(account => account.ref));

    return state.myAccounts
      .filter(account => account.state === 'active' && activeRecordRefs.has(account.ref))
      .map(account => {
        const accountDetails = state.accounts.find(item => item.id === account.account_id);
        const company = accountDetails
          ? state.companies.find(item => item.id === accountDetails.company_id)
          : undefined;
        const label = [
          company?.short_name,
          accountDetails?.name ?? `Cuenta ${account.account_id}`,
          `Ref: ${account.ref}`,
        ].filter(Boolean).join(' - ');
        return { ref: account.ref, label };
      })
      .sort((a, b) => a.label.localeCompare(
        b.label,
        undefined,
        { sensitivity: 'base', numeric: true },
      ));
  }, [state.activeAccounts, state.myAccounts, state.accounts, state.companies]);

  const handleAssignmentChange = async (account: NinjaTraderAccountSnapshot, value: string) => {
    const displayName = value === UNASSIGN_ACCOUNT ? null : account.accountName;
    const targetRef = value === UNASSIGN_ACCOUNT ? state.activeAccounts.find(
      activeAccount => activeAccount.nt_display_name === account.accountName,
    )?.ref : value;

    if (!targetRef) {
      return;
    }

    setSavingAccountId(account.id);
    setAssignmentError(null);

    try {
      await assignNinjaTraderAccount(targetRef, displayName);
      setAssigningAccountId(null);
    } catch (error) {
      setAssignmentError(error instanceof Error ? error.message : 'No se pudo guardar la asignación.');
    } finally {
      setSavingAccountId(null);
    }
  };

  return (
    <section className="bg-gray-900 p-6 rounded-lg shadow-md">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h3 className="text-xl text-gray-300 font-semibold">Cuentas de NinjaTrader</h3>
          <p className="mt-1 text-sm text-gray-500" aria-live="polite">
            {bridgeError
              ? bridgeError
              : `Puente conectado · Actualizado ${lastUpdated?.toLocaleTimeString() ?? ''}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="inline-flex items-center gap-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={showSimulatedAccounts}
              onChange={event => setShowSimulatedAccounts(event.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
            Incluir cuentas Sim
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={onlyConnectedAccounts}
              onChange={event => setOnlyConnectedAccounts(event.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
            Sólo cuentas conectadas
          </label>
        </div>
      </div>

      {accounts.length > 0 && (
        <details className="mt-4 rounded bg-gray-800 p-3">
          <summary className="cursor-pointer text-sm font-medium text-gray-300">
            Seleccionar cuentas ({visibleAccounts.length} visibles de {accounts.length})
          </summary>
          <div className="mt-3 flex flex-wrap gap-3 border-b border-gray-700 pb-3">
            <button
              type="button"
              onClick={() => setSelectedAccountIds(accounts.map(account => account.id))}
              className="text-sm text-blue-400 hover:text-blue-300"
            >
              Seleccionar todas
            </button>
            <button
              type="button"
              onClick={() => setSelectedAccountIds([])}
              className="text-sm text-blue-400 hover:text-blue-300"
            >
              Quitar selección
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.map(account => {
              const isSelected = (selectedAccountIds ?? accounts.map(item => item.id)).includes(account.id);

              return (
                <label key={account.id} className="inline-flex items-center gap-2 text-sm text-gray-300">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={event => toggleAccount(account.id, event.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>{account.accountName}</span>
                  {account.isSimulated && <span className="text-xs text-amber-400">Sim</span>}
                </label>
              );
            })}
          </div>
        </details>
      )}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-gray-700 bg-gray-800">
              <th className="px-4 py-3 text-left font-semibold text-gray-300">Connection</th>
              <th className="px-4 py-3 text-left font-semibold text-gray-300">Display name</th>
              <th className="px-4 py-3 text-right font-semibold text-gray-300">Unrealized PnL</th>
              <th className="px-4 py-3 text-right font-semibold text-gray-300" title="Realized PnL de la sesión actual">
                Realized PnL
              </th>
              <th className="px-4 py-3 text-right font-semibold text-gray-300">Cash value</th>
              <th className="px-4 py-3 text-left font-semibold text-gray-300">Asignación</th>
            </tr>
          </thead>
          <tbody>
            {visibleAccounts.map(account => {
              const isConnected = account.connectionStatus === 'Connected';
              const assignedAccount = state.activeAccounts.find(
                activeAccount => activeAccount.nt_display_name === account.accountName,
              );
              const assignmentOptions = assignableAccounts.filter(
                activeAccount => activeAccount.ref !== assignedAccount?.ref,
              );
              const canAssign = isConnected && !account.isSimulated;

              return (
                <tr
                  key={account.id}
                  title={account.unavailableValues.length > 0
                    ? `Valores no disponibles: ${account.unavailableValues.join(', ')}`
                    : undefined}
                  className="border-b border-gray-700 hover:bg-gray-800"
                >
                  <td className="px-4 py-3">
                    <div className="text-gray-300">{account.connectionName || 'Sin conexión'}</div>
                    <div className={`text-xs ${isConnected ? 'text-green-400' : 'text-red-400'}`}>
                      {account.connectionStatus}
                      {account.priceStatus !== account.connectionStatus && ` · Precio: ${account.priceStatus}`}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-200">{account.accountName}</td>
                  <td className="px-4 py-3 text-right text-gray-300">
                    {account.unrealizedPnl === null ? 'No disponible' : formatCurrency(account.unrealizedPnl)}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-300">
                    {account.realizedPnl === null ? 'No disponible' : formatCurrency(account.realizedPnl)}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-300">
                    {account.cashValue === null ? 'No disponible' : formatCurrency(account.cashValue)}
                  </td>
                  <td className="px-4 py-3">
                    {account.isSimulated ? (
                      <span className={`text-xs ${assignedAccount ? 'text-gray-300' : 'text-gray-500'}`}>
                        {assignedAccount ? 'Asignada' : 'Sim'}
                      </span>
                    ) : assigningAccountId === account.id ? (
                      <select
                        autoFocus
                        aria-label={`Asignar ${account.accountName} a una cuenta activa`}
                        disabled={savingAccountId === account.id}
                        value={assignedAccount?.ref ?? ''}
                        onChange={event => {
                          if (event.target.value === UNASSIGN_ACCOUNT) {
                            void handleAssignmentChange(account, UNASSIGN_ACCOUNT);
                          } else if (event.target.value) {
                            void handleAssignmentChange(account, event.target.value);
                          }
                        }}
                        className="max-w-64 rounded bg-gray-800 px-2 py-1 text-sm text-gray-200 disabled:opacity-60"
                      >
                        <option value="" disabled>Selecciona cuenta activa</option>
                        {assignedAccount && (
                          <option value={assignedAccount.ref}>
                            {assignableAccounts.find(item => item.ref === assignedAccount.ref)?.label ?? assignedAccount.ref}
                          </option>
                        )}
                        {canAssign && assignmentOptions.map(activeAccount => (
                          <option key={activeAccount.ref} value={activeAccount.ref}>{activeAccount.label}</option>
                        ))}
                        {assignedAccount && (
                          <option value={UNASSIGN_ACCOUNT}>Quitar asignación</option>
                        )}
                      </select>
                    ) : (
                      <button
                        type="button"
                        disabled={!canAssign && !assignedAccount}
                        onClick={() => {
                          setAssignmentError(null);
                          setAssigningAccountId(account.id);
                        }}
                        className={`rounded px-2 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                          assignedAccount
                            ? 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                            : 'bg-blue-700 text-white hover:bg-blue-600'
                        }`}
                      >
                        {assignedAccount ? 'Cambiar' : 'Asignar'}
                      </button>
                    )}
                    {assignmentError && assigningAccountId === account.id && (
                      <p role="alert" className="mt-1 text-xs text-red-400">{assignmentError}</p>
                    )}
                  </td>
                </tr>
              );
            })}
            {visibleAccounts.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-gray-500">
                  {accounts.length === 0
                    ? bridgeError
                      ? 'Inicia el AddOn puente de NinjaTrader para consultar las cuentas.'
                      : 'Esperando cuentas de NinjaTrader...'
                    : 'No hay cuentas seleccionadas para mostrar.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-gray-500">
        Solo lectura. PnL y Cash value se consultan en USD desde NinjaTrader; Realized PnL corresponde a la sesión actual.
      </p>
    </section>
  );
};

export default NinjaTraderAccountsTable;

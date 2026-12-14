import { useEffect, useMemo, useState } from 'react';
import { fetchNinjaTraderAccounts, type NinjaTraderAccountSnapshot } from '../lib/ninjaTraderBridge';
import { formatCurrency } from '../utils/formatters';

const REFRESH_INTERVAL_MS = 5000;

const NinjaTraderAccountsTable = () => {
  const [accounts, setAccounts] = useState<NinjaTraderAccountSnapshot[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[] | null>(null);
  const [showSimulatedAccounts, setShowSimulatedAccounts] = useState(true);
  const [onlyConnectedAccounts, setOnlyConnectedAccounts] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>('Conectando con NinjaTrader...');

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
          setLastUpdated(new Date());
          setBridgeError(null);
        }
      } catch (error) {
        if (!disposed && !(error instanceof DOMException && error.name === 'AbortError')) {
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
  }, []);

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
            </tr>
          </thead>
          <tbody>
            {visibleAccounts.map(account => {
              const isConnected = account.connectionStatus === 'Connected';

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
                </tr>
              );
            })}
            {visibleAccounts.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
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

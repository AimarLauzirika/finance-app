export interface NinjaTraderAccountSnapshot {
  id: string;
  accountName: string;
  connectionName: string;
  connectionStatus: string;
  priceStatus: string;
  isSimulated: boolean;
  unrealizedPnl: number | null;
  realizedPnl: number | null;
  grossRealizedPnl: number | null;
  cashValue: number | null;
  unavailableValues: string[];
}

interface NinjaTraderAccountsResponse {
  accounts: NinjaTraderAccountSnapshot[];
}

const bridgeUrl = 'http://127.0.0.1:18765';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isAccountSnapshot = (value: unknown): value is NinjaTraderAccountSnapshot =>
  isRecord(value)
  && typeof value.id === 'string'
  && typeof value.accountName === 'string'
  && typeof value.connectionName === 'string'
  && typeof value.connectionStatus === 'string'
  && typeof value.priceStatus === 'string'
  && typeof value.isSimulated === 'boolean'
  && (typeof value.unrealizedPnl === 'number' || value.unrealizedPnl === null)
  && (typeof value.realizedPnl === 'number' || value.realizedPnl === null)
  && (typeof value.grossRealizedPnl === 'number' || value.grossRealizedPnl === null)
  && (typeof value.cashValue === 'number' || value.cashValue === null)
  && Array.isArray(value.unavailableValues)
  && value.unavailableValues.every(item => typeof item === 'string');

export const fetchNinjaTraderAccounts = async (signal: AbortSignal): Promise<NinjaTraderAccountsResponse> => {
  const response = await fetch(`${bridgeUrl}/accounts`, {
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`El puente respondió con HTTP ${response.status}.`);
  }

  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.accounts) || !payload.accounts.every(isAccountSnapshot)) {
    throw new Error('El puente devolvió datos de cuentas con un formato no válido.');
  }

  return { accounts: payload.accounts };
};

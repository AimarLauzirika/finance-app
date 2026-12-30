import React, { useCallback, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BadgeCheck, Banknote, Pencil, PlusCircle, RefreshCw, Save, X, Trash2 } from 'lucide-react';
import { useFinance } from '../hooks/useFinance';
import type { ActiveAccount, AccountTable, Company, MddConfiguration, MyAccount } from '../types';
import { formatCurrency } from '../utils/formatters';
import { isToday, format, isFuture, subDays } from 'date-fns';
import NinjaTraderAccountsTable from './NinjaTraderAccountsTable';
import type { NinjaTraderAccountSnapshot } from '../lib/ninjaTraderBridge';
import { supabase } from '../lib/supabase';

const getThirdFriday = (year: number, month: number): Date => {
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const firstFriday = 1 + ((5 - firstDayOfWeek + 7) % 7);
  return new Date(year, month, firstFriday + 14);
};

const getCurrentNqContract = (today: Date): string => {
  const quarterlyMonths = [2, 5, 8, 11];
  const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  for (let year = today.getFullYear(); year <= today.getFullYear() + 1; year += 1) {
    for (const month of quarterlyMonths) {
      const expirationDate = getThirdFriday(year, month);
      const rollDate = new Date(year, month, expirationDate.getDate() - 8);
      if (todayDate < rollDate) {
        return `${String(month + 1).padStart(2, '0')}-${String(year).slice(-2)}`;
      }
    }
  }

  throw new Error('No se pudo determinar el contrato trimestral vigente de NQ.');
};

// Convert event time from database format (HH:mm:ss±offset) to local timezone
const convertEventTimeToLocal = (timeStr: string): string => {
  // Parse format like '08:30:00-04' or '14:30:00+02'
  const match = timeStr.match(/^(\d{1,2}):(\d{2}):(\d{2})([+-])(\d{1,2})$/);
  if (!match) {
    // Fallback for old format without offset
    const [hours, minutes] = timeStr.split(':').map(Number);
    const today = new Date();
    const utcDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hours, minutes, 0));
    return format(utcDate, 'HH:mm');
  }

  const [, hoursStr, minutesStr, , sign, offsetStr] = match;
  const hours = parseInt(hoursStr, 10);
  const minutes = parseInt(minutesStr, 10);
  const offset = parseInt(offsetStr, 10);
  const offsetHours = sign === '+' ? offset : -offset;

  // Create date in UTC by adjusting for the event's timezone offset
  const today = new Date();
  const utcHours = hours - offsetHours; // Convert to UTC
  const utcDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), utcHours, minutes, 0));

  return format(utcDate, 'HH:mm');
};

const ActiveAccounts: React.FC = () => {
  const {
    state,
    addTransaction,
    addActiveAccount,
    updateMyAccount,
    updateActiveAccount,
    closeAccount,
  } = useFinance();

  const [mode, setMode] = useState<'estado' | 'operativa'>('estado');
  const [editingRef, setEditingRef] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Partial<ActiveAccount>>({});
  const [entryDirection, setEntryDirection] = useState<'Largo' | 'Corto' | null>(null);
  const [isGeneratingEntry, setIsGeneratingEntry] = useState(false);
  const [ninjaTraderAccounts, setNinjaTraderAccounts] = useState<NinjaTraderAccountSnapshot[]>([]);
  const [syncingAccountRefs, setSyncingAccountRefs] = useState<Set<string>>(new Set());
  const [passingEvalRefs, setPassingEvalRefs] = useState<Set<string>>(new Set());
  const [syncErrorsByRef, setSyncErrorsByRef] = useState<Record<string, string>>({});
  const [payoutAccount, setPayoutAccount] = useState<MyAccount | null>(null);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutDate, setPayoutDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [payoutInfo, setPayoutInfo] = useState('');
  const [payoutError, setPayoutError] = useState('');
  const [isSavingPayout, setIsSavingPayout] = useState(false);
  const currentNqContract = getCurrentNqContract(new Date());

  const handleNinjaTraderSnapshot = useCallback((accounts: NinjaTraderAccountSnapshot[]) => {
    setNinjaTraderAccounts(previous => {
      if (
        previous.length === accounts.length
        && accounts.every(account => {
          const previousAccount = previous.find(item => item.id === account.id);
          return previousAccount
            && previousAccount.connectionStatus === account.connectionStatus
            && previousAccount.unrealizedPnl === account.unrealizedPnl
            && previousAccount.realizedPnl === account.realizedPnl
            && previousAccount.grossRealizedPnl === account.grossRealizedPnl
            && previousAccount.cashValue === account.cashValue;
        })
      ) {
        return previous;
      }
      return accounts;
    });
  }, []);

  const renderNinjaTraderIndicator = (activeAccount?: ActiveAccount) => {
    if (!activeAccount?.nt_display_name) {
      return null;
    }

    const matchingAccounts = ninjaTraderAccounts.filter(
      account => account.accountName === activeAccount.nt_display_name,
    );
    const isConnected = matchingAccounts.length > 0
      && matchingAccounts.every(account => account.connectionStatus === 'Connected');
    return (
      <span
        aria-label={`Cuenta NinjaTrader ${activeAccount.nt_display_name}: ${isConnected ? 'conectada' : 'desconectada'}`}
        title={`NinjaTrader: ${activeAccount.nt_display_name} (${isConnected ? 'conectada' : 'desconectada'})`}
        className={`h-2.5 w-2.5 flex-shrink-0 rounded-full ${isConnected ? 'bg-green-400 shadow-[0_0_8px_2px_rgba(74,222,128,0.65)]' : 'bg-green-950'}`}
      />
    );
  };

  const getSyncableNinjaTraderAccount = (activeAccount: ActiveAccount) => {
    if (!activeAccount.nt_display_name) {
      return undefined;
    }

    const matchingAccounts = ninjaTraderAccounts.filter(
      account => account.accountName === activeAccount.nt_display_name,
    );
    if (matchingAccounts.length !== 1) {
      return undefined;
    }

    const [ninjaTraderAccount] = matchingAccounts;
    if (
      ninjaTraderAccount.connectionStatus !== 'Connected'
      || ninjaTraderAccount.unrealizedPnl !== 0
      || ninjaTraderAccount.grossRealizedPnl === null
      || ninjaTraderAccount.grossRealizedPnl === 0
      || ninjaTraderAccount.cashValue === null
      || ninjaTraderAccount.cashValue === activeAccount.balance
    ) {
      return undefined;
    }

    return ninjaTraderAccount;
  };

  const getMddConfiguration = async (
    activeAccount: ActiveAccount,
    account: AccountTable | undefined,
  ): Promise<{ config?: MddConfiguration; error?: string }> => {
    if (!account) {
      return { config: undefined, error: 'No se encontró la cuenta para calcular el MDD.' };
    }

    if (activeAccount.stage === 'e1' && account.eval1_id != null) {
      const { data, error } = await supabase
        .from('evals')
        .select('id, e_mdd_type, e_mdd_usd, e_highest_mdd_account')
        .eq('id', account.eval1_id)
        .maybeSingle();

      if (error) {
        return { config: undefined, error: `Error consultando evals.id=${account.eval1_id}: ${error.message}` };
      }
      if (!data) {
        return {
          config: undefined,
          error: `Supabase no devolvió evals.id=${account.eval1_id}. Comprueba que la fila sea visible con la sesión actual (RLS) y que la app use el proyecto correcto.`,
        };
      }

      return {
        config: {
          id: data.id,
          mdd_type: data.e_mdd_type,
          mdd_usd: data.e_mdd_usd,
          highest_mdd_account: data.e_highest_mdd_account,
        },
        error: undefined,
      };
    }

    if (activeAccount.stage === 'f' && account.funded_id != null) {
      const { data, error } = await supabase
        .from('funded')
        .select('id, f_mdd_type, f_mdd_usd, f_highest_mdd_account')
        .eq('id', account.funded_id)
        .maybeSingle();

      if (error) {
        return { config: undefined, error: `Error consultando funded.id=${account.funded_id}: ${error.message}` };
      }
      if (!data) {
        return {
          config: undefined,
          error: `Supabase no devolvió funded.id=${account.funded_id}. Comprueba que la fila sea visible con la sesión actual (RLS) y que la app use el proyecto correcto.`,
        };
      }

      return {
        config: {
          id: data.id,
          mdd_type: data.f_mdd_type,
          mdd_usd: data.f_mdd_usd,
          highest_mdd_account: data.f_highest_mdd_account,
        },
        error: undefined,
      };
    }

    return { config: undefined, error: undefined };
  };

  const syncAccountFromNinjaTrader = async (
    activeAccount: ActiveAccount,
    ninjaTraderAccount: NinjaTraderAccountSnapshot,
    account: AccountTable | undefined,
    profitDayTarget: number | null,
  ) => {
    if (ninjaTraderAccount.cashValue === null || ninjaTraderAccount.realizedPnl === null) {
      return;
    }

    setSyncingAccountRefs(previous => new Set(previous).add(activeAccount.ref));
    setSyncErrorsByRef(previous => {
      const remainingErrors = { ...previous };
      delete remainingErrors[activeAccount.ref];
      return remainingErrors;
    });

    const earnedProfitDay = profitDayTarget !== null
      && ninjaTraderAccount.realizedPnl >= profitDayTarget;
    const updates: Partial<Omit<ActiveAccount, 'ref'>> = {
      last_trade: format(new Date(), 'yyyy-MM-dd'),
      balance: ninjaTraderAccount.cashValue,
      profit_days: (activeAccount.profit_days ?? 0) + (earnedProfitDay ? 1 : 0),
    };

    let mddNotice: string | undefined;
    if (ninjaTraderAccount.realizedPnl > 0) {
      try {
        const { config, error } = await getMddConfiguration(activeAccount, account);
        if (error) {
          mddNotice = error;
        } else if (!config) {
          mddNotice = activeAccount.stage === 'f'
            ? `No hay configuración MDD disponible para la fase f (accounts.id=${account?.id ?? 'desconocido'}, accounts.funded_id=${account?.funded_id ?? 'NULL'}); se conservó el MDD actual.`
            : `No hay configuración MDD disponible para la fase ${activeAccount.stage}; se conservó el MDD actual.`;
        } else if (config.mdd_type !== 'static') {
          const highestMddAccount = config.highest_mdd_account ?? account?.initial_balance ?? null;
          if (
            config.mdd_type === null
            || config.mdd_usd === null
            || highestMddAccount === null
            || !Number.isFinite(config.mdd_usd)
            || !Number.isFinite(highestMddAccount)
          ) {
            mddNotice = `La configuración MDD de la fase ${activeAccount.stage} no tiene valores válidos; se conservó el MDD actual.`;
          } else {
            const calculatedMdd = Math.min(
              ninjaTraderAccount.cashValue - config.mdd_usd,
              highestMddAccount,
            );
            updates.current_mdd = Math.max(
              activeAccount.current_mdd ?? calculatedMdd,
              calculatedMdd,
            );
          }
        }
      } catch (error) {
        mddNotice = error instanceof Error
          ? `Error consultando configuración MDD: ${error.message}`
          : 'Error consultando configuración MDD.';
      }
    }

    try {
      const saved = await updateActiveAccount(activeAccount.ref, updates);
      if (!saved) {
        setSyncErrorsByRef(previous => ({
          ...previous,
          [activeAccount.ref]: 'No se pudieron guardar los cambios en Supabase.',
        }));
      } else if (mddNotice) {
        setSyncErrorsByRef(previous => ({
          ...previous,
          [activeAccount.ref]: mddNotice,
        }));
      }
    } catch (error) {
      setSyncErrorsByRef(previous => ({
        ...previous,
        [activeAccount.ref]: error instanceof Error ? error.message : 'No se pudo sincronizar la cuenta.',
      }));
    } finally {
      setSyncingAccountRefs(previous => {
        const remainingRefs = new Set(previous);
        remainingRefs.delete(activeAccount.ref);
        return remainingRefs;
      });
    }
  };

  const markEvaluationAsPassed = async (
    myAccount: MyAccount,
    activeAccount: ActiveAccount,
    account: AccountTable | undefined,
  ) => {
    setPassingEvalRefs(previous => new Set(previous).add(activeAccount.ref));
    setSyncErrorsByRef(previous => {
      const remainingErrors = { ...previous };
      delete remainingErrors[activeAccount.ref];
      return remainingErrors;
    });

    try {
      if (!['e1', 'e2', 'e3'].includes(activeAccount.stage)) {
        throw new Error('La cuenta ya no está en una fase de evaluación.');
      }
      if (!account || account.initial_balance == null || !Number.isFinite(account.initial_balance)) {
        throw new Error('La cuenta no tiene un initial_balance válido.');
      }
      if (account.funded_id == null) {
        throw new Error(`No hay funded_id asignado a accounts.id=${account.id}.`);
      }

      const { data: funded, error: fundedError } = await supabase
        .from('funded')
        .select('id, f_mdd_usd')
        .eq('id', account.funded_id)
        .maybeSingle();

      if (fundedError) {
        throw new Error(`No se pudo consultar funded.id=${account.funded_id}: ${fundedError.message}`);
      }
      if (!funded) {
        throw new Error(`Supabase no devolvió funded.id=${account.funded_id}; comprueba RLS y el proyecto configurado.`);
      }
      if (funded.f_mdd_usd == null || !Number.isFinite(funded.f_mdd_usd)) {
        throw new Error(`funded.id=${account.funded_id} no tiene un f_mdd_usd válido.`);
      }

      const calculatedMdd = account.initial_balance - funded.f_mdd_usd;
      if (!Number.isFinite(calculatedMdd)) {
        throw new Error('El MDD calculado no es un número válido.');
      }

      const evalPassSaved = await updateMyAccount(myAccount.id, { eval_pass: true });
      if (!evalPassSaved) {
        throw new Error('No se pudo guardar eval_pass en my_accounts.');
      }

      const saved = await updateActiveAccount(activeAccount.ref, {
        stage: 'f',
        last_trade: format(subDays(new Date(), 1), 'yyyy-MM-dd'),
        current_mdd: calculatedMdd,
        balance: account.initial_balance,
        target_account: 0,
      });
      if (!saved) {
        throw new Error('eval_pass quedó guardado, pero no se pudieron guardar los cambios en my_active_accounts. Puedes volver a pulsar el botón.');
      }
    } catch (error) {
      setSyncErrorsByRef(previous => ({
        ...previous,
        [activeAccount.ref]: error instanceof Error ? error.message : 'No se pudo marcar la evaluación como superada.',
      }));
    } finally {
      setPassingEvalRefs(previous => {
        const remainingRefs = new Set(previous);
        remainingRefs.delete(activeAccount.ref);
        return remainingRefs;
      });
    }
  };

  const openPayoutForm = (myAccount: MyAccount) => {
    setPayoutAccount(myAccount);
    setPayoutAmount('');
    setPayoutDate(format(new Date(), 'yyyy-MM-dd'));
    setPayoutInfo('');
    setPayoutError('');
  };

  const savePayout = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!payoutAccount || isSavingPayout) return;

    const parsedAmount = Number(payoutAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !/^\d+(\.\d{1,2})?$/.test(payoutAmount)) {
      setPayoutError('Introduce una cantidad mayor que cero y con un máximo de dos decimales.');
      return;
    }
    if (!payoutDate) {
      setPayoutError('La fecha es obligatoria.');
      return;
    }

    setIsSavingPayout(true);
    setPayoutError('');
    try {
      const transaction = await addTransaction({
        type: 'payout',
        amount: parsedAmount,
        date: payoutDate,
        my_account_id: payoutAccount.id,
        info: payoutInfo.trim() || undefined,
      });

      if (!transaction) {
        setPayoutError('No se pudo guardar la transacción. Revisa la conexión y vuelve a intentarlo.');
        return;
      }

      setPayoutAccount(null);
    } catch (error) {
      setPayoutError(error instanceof Error ? error.message : 'No se pudo guardar la transacción.');
    } finally {
      setIsSavingPayout(false);
    }
  };

  const generateEntry = () => {
    const [randomValue] = crypto.getRandomValues(new Uint8Array(1));
    const newEntryDirection = (randomValue & 1) === 0 ? 'Largo' : 'Corto';
    setIsGeneratingEntry(true);
    window.setTimeout(() => {
      setEntryDirection(newEntryDirection);
      setIsGeneratingEntry(false);
    }, 500);
  };

  const activeMyAccounts = useMemo(() => {
    const filtered = state.myAccounts.filter(a => a.state === 'active');
    
    return filtered.sort((a, b) => {
      const stageA = state.activeAccounts.find(aa => aa.ref === a.ref)?.stage ?? '';
      const stageB = state.activeAccounts.find(aa => aa.ref === b.ref)?.stage ?? '';
      
      const accountA = state.accounts.find(acc => acc.id === a.account_id);
      const accountB = state.accounts.find(acc => acc.id === b.account_id);
      const companyIdA = accountA?.company_id ?? 0;
      const companyIdB = accountB?.company_id ?? 0;
      
      if (stageA !== stageB) {
        return stageB.localeCompare(stageA);
      }
      
      if (companyIdA !== companyIdB) {
        return companyIdA - companyIdB;
      }
      
      return a.ref.localeCompare(b.ref);
    });
  }, [state.myAccounts, state.activeAccounts, state.accounts]);

  const activeAccountMap = useMemo(() => {
    const map: Record<string, ActiveAccount> = {};
    state.activeAccounts.forEach((a) => {
      map[a.ref] = a;
    });
    return map;
  }, [state.activeAccounts]);

  const payoutCountsByAccountId = useMemo(() => {
    const counts: Record<string, number> = {};
    state.transactions.forEach((transaction) => {
      if (transaction.type === 'payout' && transaction.my_account_id) {
        counts[transaction.my_account_id] = (counts[transaction.my_account_id] ?? 0) + 1;
      }
    });
    return counts;
  }, [state.transactions]);

  const companiesById = useMemo(() => {
    const map: Record<number, string> = {};
    state.companies.forEach((c) => {
      map[c.id] = c.short_name;
    });
    return map;
  }, [state.companies]);

  const companiesByIdLong = useMemo(() => {
    const map: Record<number, string> = {};
    state.companies.forEach((c) => {
      map[c.id] = c.long_name;
    });
    return map;
  }, [state.companies]);

  const companiesById2 = useMemo(() => {
    const map: Record<number, Company> = {};
    state.companies.forEach((c) => {
      map[c.id] = c;
    });
    return map;
  }, [state.companies]);

  // Get economic events for today
  const todaysEvents = useMemo(() => {
    const today = format(new Date(), 'yyyy-MM-dd');
    return state.economicEvents.filter(e => e.date === today);
  }, [state.economicEvents]);

  // Group events by time (converting from database format to local timezone)
  const eventsByTime = useMemo(() => {
    const grouped: Record<string, { titles: string[]; isPending: boolean }> = {};
    const now = new Date();
    const currentTime = format(now, 'HH:mm');

    todaysEvents.forEach(event => {
      const localTime = convertEventTimeToLocal(event.time);
      const isPending = localTime > currentTime;
      if (!grouped[localTime]) {
        grouped[localTime] = { titles: [], isPending };
      }
      grouped[localTime].titles.push(event.title);
      grouped[localTime].isPending = grouped[localTime].isPending || isPending;
    });

    return Object.entries(grouped)
      .map(([time, obj]) => ({ time, titles: obj.titles, isPending: obj.isPending }))
      .sort((a, b) => a.time.localeCompare(b.time));
  }, [todaysEvents]);

  // Check if there are pending events today
  const hasPendingEvents = useMemo(() => {
    return eventsByTime.some(event => event.isPending);
  }, [eventsByTime]);

  const startEditing = (ref: string) => {
    setEditingRef(ref);
    setEditValues(activeAccountMap[ref] ?? {});
  };

  const cancelEditing = () => {
    setEditingRef(null);
    setEditValues({});
  };

  const getFundedProfitDayConfiguration = (account: AccountTable | undefined) => {
    if (account?.funded_id == null) return undefined;
    return state.fundedProfitDayConfigurations.find(
      configuration => String(configuration.id) === String(account.funded_id),
    );
  };

  const getMinDaysInfo = (
    account: AccountTable | undefined,
    stage: string,
    fundedConfiguration: ReturnType<typeof getFundedProfitDayConfiguration>,
  ) => {
    if (!account) return { threshold: 0, profitTarget: false, profitTargetUsd: null };

    if (stage?.startsWith('e')) {
      const profitDays = account.e_min_profit_days ?? 0;
      if (profitDays > 0) {
        return {
          threshold: profitDays,
          profitTarget: true,
          profitTargetUsd: account.a_profit_day_usd ?? null,
        };
      }
      return { threshold: account.e_min_days ?? 0, profitTarget: false, profitTargetUsd: null };
    }

    const fundProfitDays = fundedConfiguration?.f_min_profit_days ?? 0;
    if (fundProfitDays > 0) {
      return {
        threshold: fundProfitDays,
        profitTarget: true,
        profitTargetUsd: fundedConfiguration?.f_profit_day_usd ?? null,
      };
    }
    const fMinDays = (account as AccountTable & { f_min_days?: number }).f_min_days ?? 0;
    return { threshold: fMinDays, profitTarget: false, profitTargetUsd: null };
  };

  // Helper to check if a row should show the pulse indicator
  const shouldShowPulseIndicator = (myAccount: MyAccount) => {
    const account = state.accounts.find(a => a.id === myAccount.account_id);
    const hasNewsColumn = (account?.news_minutes ?? 0) > 0;
    return hasNewsColumn && hasPendingEvents;
  };

  const saveEdits = async () => {
    if (!editingRef) return;
    const saved = await updateActiveAccount(editingRef, editValues);
    if (!saved) return;
    setEditingRef(null);
    setEditValues({});
  };

  const createActiveRecord = async (ref: string) => {
    const now = new Date().toISOString().slice(0, 10);
    const newActive: ActiveAccount = {
      ref,
      stage: 'e1',
      last_trade: now,
      withdrawal_date: now,
      balance: 0,
      current_mdd: 0,
      target_account: 0,
    };
    await addActiveAccount(newActive);
  };

  const renderEstadoRow = (myAccount: MyAccount) => {
    const activeAccount = activeAccountMap[myAccount.ref];
    const account = state.accounts.find(a => a.id === myAccount.account_id);
    const company = companiesById2[account?.company_id ?? 0];
    const accountName = account?.name ?? 'Desconocida';
    const companyShortName = account ? companiesById[account.company_id] ?? 'Unknown' : 'Unknown';
    const companyName = account ? companiesByIdLong[account.company_id] ?? 'Unknown' : 'Unknown';
    const payoutCount = payoutCountsByAccountId[myAccount.id] ?? 0;

    const progress = activeAccount?.target_account
      ? (activeAccount.balance - (activeAccount.current_mdd ?? 0)) / (activeAccount.target_account - (activeAccount.current_mdd ?? 0))
      : 0;
    const isMddBreached = activeAccount
      ? activeAccount.balance < (activeAccount.current_mdd ?? 0)
      : false;

    if (!activeAccount) {
      return (
        <tr key={myAccount.id} className="border-b border-gray-700 hover:bg-gray-800">
          <td colSpan={11} className="px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                {renderNinjaTraderIndicator(activeAccount)}
                {shouldShowPulseIndicator(myAccount) && (
                  <div className="relative flex-shrink-0">
                    <div className="w-2 h-2 bg-red-500 rounded-full pulse-indicator"></div>
                  </div>
                )}
                {account && account.company_id && (
                  <img
                    src={`/logos/${companyShortName}.png`}
                    alt={companyName}
                    className="w-6 h-6 flex-shrink-0"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                )}
                <div>
                  <p className="text-gray-200">{accountName}</p>
                  <p className={company?.algorithmic_allowed ? 'text-xs text-orange-400' : 'text-xs text-gray-500'}>{companyName}</p>
                </div>
              </div>
              <button
                onClick={() => createActiveRecord(myAccount.ref)}
                className="inline-flex items-center gap-2 rounded bg-emerald-600 px-3 py-1 text-sm font-medium hover:bg-emerald-500"
              >
                <PlusCircle size={16} />
                <span>Crear</span>
              </button>
            </div>
          </td>
        </tr>
      );
    }

    let stage = activeAccount.stage;
    if (activeAccount.stage === null) {
      stage = '';
    }

    const fundedProfitDayConfiguration = getFundedProfitDayConfiguration(account);
    const {
      threshold: minDaysThreshold,
      profitTarget: minDaysUsesProfit,
      profitTargetUsd,
    } = getMinDaysInfo(account, stage, fundedProfitDayConfiguration);
    const minDaysProfitTarget = minDaysUsesProfit ? profitTargetUsd : null;
    const minDaysMet = (activeAccount.profit_days ?? 0) >= minDaysThreshold;
    const ninjaTraderAccountToSync = getSyncableNinjaTraderAccount(activeAccount);

    // Determine progress bar color based on balance and minimum days
    let progressBarColor = isMddBreached ? 'bg-red-500' : 'bg-gray-600'; // Default: balance < target
    if (!isMddBreached && progress >= 1) {
      progressBarColor = minDaysMet ? 'bg-green-500' : 'bg-blue-500';
    }

    return (
      <tr key={myAccount.id} className={`border-b border-gray-600 ${isToday(activeAccount.last_trade) || (progress >= 1 && minDaysMet) ? 'bg-gray-700' : 'bg-transparent'} hover:bg-gray-800`}>
        <td className="px-4 py-3">
          <div className="flex items-center gap-3">
            {renderNinjaTraderIndicator(activeAccount)}
            {shouldShowPulseIndicator(myAccount) && (
              <div className="relative flex-shrink-0">
                <div className="w-2 h-2 bg-red-500 rounded-full pulse-indicator"></div>
              </div>
            )}
            {account && account.company_id && (
              <img
                src={`/src/assets/logos/${companyShortName}.png`}
                alt={companyName}
                className="w-6 h-6 flex-shrink-0"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            )}
            <div>
              <p className="text-gray-200 font-medium">{accountName}</p>
              <p className={company?.algorithmic_allowed ? 'text-xs text-orange-400' : 'text-xs text-gray-500'}>{companyName}</p>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-gray-300">
          {editingRef === myAccount.ref ? (
            <select name="" id="" value={editValues.stage ?? activeAccount.stage}
              onChange={(e) => setEditValues(prev => ({ ...prev, stage: e.target.value }))}
              className='bg-gray-800'
            >
              <option value="">Elige una opción</option>
              <option value="e1">e1</option>
              <option value="e2">e2</option>
              <option value="e3">e3</option>
              <option value="f">f</option>
            </select>
          ) : (
            <div className={`rounded text-center ${stage[0] === 'e' ? 'bg-amber-600 text-gray-900' : 'bg-indigo-700'}`}>{activeAccount.stage}</div>
          )}
        </td>
        <td className="px-4 py-3">
          <div className="text-gray-300">{myAccount.ref}</div>
          {activeAccount.nt_display_name && (
            <div className="text-xs text-gray-500">{activeAccount.nt_display_name}</div>
          )}
        </td>
        <td className="px-4 py-3">
          {editingRef === myAccount.ref ? (
            <input
              type="date"
              value={editValues.last_trade ?? activeAccount.last_trade}
              onChange={(e) => setEditValues(prev => ({ ...prev, last_trade: e.target.value }))}
              className="rounded bg-gray-900 px-2 py-1 text-gray-200"
            />
          ) : (
            <span className="text-gray-300">{activeAccount.last_trade}</span>
          )}
        </td>
        <td className="px-4 py-3">
          <span className="text-gray-300">{payoutCount}</span>
        </td>
        <td className="px-4 py-3 text-right">
          {editingRef === myAccount.ref ? (
            <input
              type="number"
              step="0.01"
              value={editValues.current_mdd ?? activeAccount.current_mdd}
              onChange={(e) => setEditValues(prev => ({ ...prev, current_mdd: parseFloat(e.target.value) || 0 }))}
              className="w-full rounded bg-gray-900 px-2 py-1 text-gray-200"
            />
          ) : (
            <span className="text-gray-300">{formatCurrency(activeAccount.current_mdd ?? 0)}</span>
          )}
        </td>
        <td className="px-4 py-3 text-right">
          {editingRef === myAccount.ref ? (
            <input
              type="number"
              step="0.01"
              value={editValues.balance ?? activeAccount.balance}
              onChange={(e) => setEditValues(prev => ({ ...prev, balance: parseFloat(e.target.value) || 0 }))}
              className="w-full rounded bg-gray-900 px-2 py-1 text-gray-200"
            />
          ) : (
            <span className="text-gray-300">{formatCurrency(activeAccount.balance)}</span>
          )}
        </td>
        <td className="px-4 py-3 text-right">
          {editingRef === myAccount.ref ? (
            <input
              type="number"
              step="0.01"
              value={editValues.target_account ?? activeAccount.target_account}
              onChange={(e) => setEditValues(prev => ({ ...prev, target_account: parseFloat(e.target.value) || 0 }))}
              className="w-full rounded bg-gray-900 px-2 py-1 text-gray-200"
            />
          ) : (
            <span className="text-gray-300">{formatCurrency(activeAccount.target_account ?? 0)}</span>
          )}
        </td>
        <td className="px-4 py-3 text-center">
          {minDaysThreshold > 0 ? (
            editingRef === myAccount.ref ? (
              <div className="flex items-center justify-center gap-2">
                <input
                  type="number"
                  step="1"
                  value={editValues.profit_days ?? activeAccount.profit_days ?? 0}
                  onChange={(e) => setEditValues(prev => ({ ...prev, profit_days: parseInt(e.target.value) || 0 }))}
                  className="w-16 rounded bg-gray-900 px-2 py-1 text-gray-200 text-center"
                />
                <span className="text-gray-300">/ {minDaysThreshold}</span>
              </div>
            ) : (
              <span className="text-gray-300">
                {activeAccount.profit_days ?? 0} / {minDaysThreshold}
                {minDaysUsesProfit && profitTargetUsd !== null && ` de $${Math.round(profitTargetUsd)}`}
              </span>
            )
          ) : (
            <span className="text-gray-500">-</span>
          )}
        </td>
        <td className="px-4 py-3">
          <div className="w-full bg-gray-800 rounded-full h-2">
            <div
              className={`h-full rounded-full ${progressBarColor}`}
              style={{ width: isMddBreached ? '100%' : `${Math.min(progress * 100, 100)}%` }}
            />
          </div>
          <p className="text-xs text-gray-400 mt-1">{Math.round(progress * 100)}% - {formatCurrency(activeAccount.balance - (activeAccount.current_mdd ?? 0))} / {formatCurrency((activeAccount.target_account ?? 0) - activeAccount.balance)}</p>
        </td>
        <td className="px-4 py-3">
          <div className="flex items-center justify-center gap-2">
            {editingRef === myAccount.ref ? (
              <>
                <button
                  onClick={saveEdits}
                  className="rounded bg-blue-600 px-2 py-1 text-sm font-medium hover:bg-blue-500"
                  title="Guardar cambios"
                >
                  <Save size={16} />
                </button>
                <button
                  onClick={cancelEditing}
                  className="rounded bg-gray-700 px-2 py-1 text-sm font-medium hover:bg-gray-600"
                  title="Cancelar"
                >
                  <X size={16} />
                </button>
              </>
            ) : (
              <>
                {activeAccount.stage === 'f' && (
                  <button
                    type="button"
                    onClick={() => openPayoutForm(myAccount)}
                    className="rounded bg-green-700 px-2 py-1 text-sm font-medium text-green-100 hover:bg-green-600"
                    title="Crear transacción de retiro"
                    aria-label={`Crear transacción de retiro para ${accountName}`}
                  >
                    <Banknote size={16} />
                  </button>
                )}
                {['e1', 'e2', 'e3'].includes(activeAccount.stage) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('¿Confirmas que esta cuenta ha superado la evaluación? Se actualizarán la fase, el MDD, el balance, la fecha del último trade y eval_pass.')) {
                        void markEvaluationAsPassed(myAccount, activeAccount, account);
                      }
                    }}
                    disabled={passingEvalRefs.has(activeAccount.ref) || syncingAccountRefs.has(activeAccount.ref)}
                    className="rounded bg-amber-500 px-2 py-1 text-sm font-medium text-gray-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                    title="Marcar evaluación como superada"
                    aria-label={`Marcar evaluación como superada para ${accountName}`}
                  >
                    <BadgeCheck
                      size={16}
                      className={passingEvalRefs.has(activeAccount.ref) ? 'animate-pulse' : ''}
                    />
                  </button>
                )}
                {ninjaTraderAccountToSync && (
                  <button
                    type="button"
                    onClick={() => void syncAccountFromNinjaTrader(
                      activeAccount,
                      ninjaTraderAccountToSync,
                      account,
                      minDaysProfitTarget,
                    )}
                    disabled={syncingAccountRefs.has(activeAccount.ref) || passingEvalRefs.has(activeAccount.ref)}
                    className="rounded bg-violet-800 px-2 py-1 text-sm font-medium text-violet-100 hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
                    title="Actualizar balance, último trade y días mínimos desde NinjaTrader"
                    aria-label={`Sincronizar ${accountName} con NinjaTrader`}
                  >
                    <RefreshCw
                      size={16}
                      className={syncingAccountRefs.has(activeAccount.ref) ? 'animate-spin' : ''}
                    />
                  </button>
                )}
                <button
                  onClick={() => startEditing(myAccount.ref)}
                  className="rounded bg-blue-600 px-2 py-1 text-sm font-medium hover:bg-blue-500"
                  title="Editar"
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => {
                    if (window.confirm('¿Estás seguro de que quieres cerrar esta cuenta? Esta acción no se puede deshacer.')) {
                      closeAccount(myAccount.ref);
                    }
                  }}
                  className="rounded bg-red-900 px-2 py-1 text-sm font-medium hover:bg-red-700 text-red-300"
                  title="Cerrar cuenta"
                >
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </div>
          {syncErrorsByRef[myAccount.ref] && (
            <p role="alert" className="mt-1 text-xs text-red-400">{syncErrorsByRef[myAccount.ref]}</p>
          )}
        </td>
      </tr>
    );
  };

  const renderOperativaRow = (myAccount: MyAccount) => {
    const activeAccount = activeAccountMap[myAccount.ref];
    const account = state.accounts.find(a => a.id === myAccount.account_id);
    const accountName = account?.name ?? 'Desconocida';
    const companyShortName = account ? companiesById[account.company_id] ?? 'Unknown' : 'Unknown';
    const companyName = account ? companiesByIdLong[account.company_id] ?? 'Unknown' : 'Unknown';
    const company = companiesById2[account?.company_id ?? 0];

    const progress = activeAccount?.target_account
      ? (activeAccount.balance - (activeAccount.current_mdd ?? 0)) / (activeAccount.target_account - (activeAccount.current_mdd ?? 0))
      : 0;
    const isMddBreached = activeAccount
      ? activeAccount.balance < (activeAccount.current_mdd ?? 0)
      : false;

    if (!activeAccount) {
      return (
        <tr key={myAccount.id} className="border-b border-gray-700 hover:bg-gray-800">
          <td colSpan={10} className="px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                {renderNinjaTraderIndicator(activeAccount)}
                {account && account.company_id && (
                  <img
                    src={`/logos/${companyShortName}.png`}
                    alt={companyName}
                    className="w-6 h-6 flex-shrink-0"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                )}
                <div>
                  <p className="text-gray-200">{accountName}</p>
                  <p className={company?.algorithmic_allowed ? 'text-xs text-orange-400' : 'text-xs text-gray-500'}>{companyName}</p>
                </div>
              </div>
              <button
                onClick={() => createActiveRecord(myAccount.ref)}
                className="inline-flex items-center gap-2 rounded bg-emerald-600 px-3 py-1 text-sm font-medium hover:bg-emerald-500"
              >
                <PlusCircle size={16} />
                <span>Crear</span>
              </button>
            </div>
          </td>
        </tr>
      );
    }

    let stage = activeAccount.stage;
    if (activeAccount.stage === null) {
      stage = '';
    }

    const evaluationId = stage === 'e1'
      ? account?.eval1_id
      : stage === 'e2'
        ? account?.eval2_id
        : stage === 'e3'
          ? account?.eval3_id
          : undefined;
    const evaluation = evaluationId == null
      ? undefined
      : state.evaluationConfigurations.find(config => config.id === evaluationId);
    const isEvaluationStage = ['e1', 'e2', 'e3'].includes(stage);
    const contractCount = account?.initial_balance === 100000 ? 3 : 2;
    const targetProfit = activeAccount.target_account != null
      ? activeAccount.target_account - activeAccount.balance + 20
      : null;
    let takeProfit: number | null = null;
    if (targetProfit != null && evaluation) {
      if (evaluation.e_consistency_pct == null) {
        takeProfit = targetProfit;
      } else if (
        evaluation.e_target_usd != null
        && Number.isFinite(evaluation.e_consistency_pct)
        && Number.isFinite(evaluation.e_target_usd)
      ) {
        takeProfit = Math.min(
          targetProfit,
          evaluation.e_target_usd * (evaluation.e_consistency_pct / 100),
        );
      }
    }
    const stopLoss = evaluation?.e_ddd_usd != null
      ? evaluation.e_ddd_soft_breach === true
        ? evaluation.e_ddd_usd
        : evaluation.e_ddd_usd - (100 * contractCount)
      : activeAccount.current_mdd != null
        ? activeAccount.balance - activeAccount.current_mdd + 500
        : null;

    // Get DDD value based on stage
    let dddValue = 0;
    if (stage[0] === 'e') {
      dddValue = account?.e_ddd_usd ?? 0;
    } else if (stage === 'f') {
      dddValue = account?.f_ddd_usd ?? 0;
    }

    const hasNews = (account?.news_minutes ?? 0) !== 0;
    const autoClose = company?.auto_close !== false;
    const dddSoftBreach = company?.ddd_soft_breach === true;

    const fundedProfitDayConfiguration = getFundedProfitDayConfiguration(account);
    const {
      threshold: minDaysThreshold,
      profitTarget: minDaysUsesProfit,
      profitTargetUsd,
    } = getMinDaysInfo(account, stage, fundedProfitDayConfiguration);
    const minDaysMet = (activeAccount.profit_days ?? 0) >= minDaysThreshold;

    // Determine progress bar color based on balance and minimum days
    let progressBarColor = isMddBreached ? 'bg-red-500' : 'bg-gray-600'; // Default: balance < target
    if (!isMddBreached && progress >= 1) {
      progressBarColor = minDaysMet ? 'bg-green-500' : 'bg-blue-500';
    }

    return (
      <tr key={myAccount.id} className={`border-b border-gray-600 ${isToday(activeAccount.last_trade) || isFuture(activeAccount.last_trade) || (progress >= 1 && minDaysMet) ? 'bg-gray-700' : 'bg-transparent'} hover:bg-gray-800`}>
        <td className="px-4 py-3">
          <div className="flex items-center gap-3">
            {renderNinjaTraderIndicator(activeAccount)}
            {shouldShowPulseIndicator(myAccount) && (
              <div className="relative flex-shrink-0">
                <div className="w-2 h-2 bg-red-500 rounded-full pulse-indicator"></div>
              </div>
            )}
            {account && account.company_id && (
              <img
                src={`/src/assets/logos/${companyShortName}.png`}
                alt={companyName}
                className="w-6 h-6 flex-shrink-0"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            )}
            <div>
              <p className="text-gray-200 font-medium">{accountName}</p>
              <p className={company?.algorithmic_allowed ? 'text-xs text-orange-400' : 'text-xs text-gray-500'}>{companyName}</p>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-gray-300">
          <div className={`rounded text-center ${stage[0] === 'e' ? 'bg-amber-600 text-gray-900' : 'bg-indigo-700'}`}>{activeAccount.stage}</div>
        </td>
        <td className="px-4 py-3">
          <div className="text-gray-300">{myAccount.ref}</div>
          {activeAccount.nt_display_name && (
            <div className="text-xs text-gray-500">{activeAccount.nt_display_name}</div>
          )}
        </td>
        <td className="px-4 py-3 text-gray-300">{activeAccount.criteria ?? '-'}</td>
        <td className="px-4 py-3 text-center">
          {isEvaluationStage ? (
            <div className="space-y-0.5 text-xs text-gray-300">
              <p>NQ {currentNqContract} · {contractCount} contratos</p>
              {evaluationId == null || !evaluation ? (
                <p className="text-amber-300">Configuración de evaluación no disponible</p>
              ) : (
                <>
                  <p>TP: {takeProfit == null ? 'No disponible' : formatCurrency(takeProfit)}</p>
                  <p>SL: {stopLoss == null ? 'No disponible' : formatCurrency(stopLoss)}</p>
                </>
              )}
            </div>
          ) : (
            <span className="text-gray-500">-</span>
          )}
        </td>
        <td className={`px-4 py-3 text-center ${hasNews ? 'text-red-400' : 'text-gray-300'}`}>
          {hasNews ? `${account?.news_minutes} min` : '-'}
        </td>
        <td className={`px-4 py-3 text-center ${!autoClose ? 'text-red-400' : 'text-gray-300'}`}>
          {company?.close_time ?? '-'}
        </td>
        <td className={`px-4 py-3 text-center ${dddSoftBreach ? 'text-gray-300' : 'text-red-400'}`}>
          ${Math.round(dddValue)}
        </td>
        <td className="px-4 py-3 text-center">
          {minDaysThreshold > 0 ? (
            <span className="text-gray-300">
              {activeAccount.profit_days ?? 0} / {minDaysThreshold}
              {minDaysUsesProfit && profitTargetUsd !== null && ` de $${Math.round(profitTargetUsd)}`}
            </span>
          ) : (
            <span className="text-gray-500">-</span>
          )}
        </td>
        <td className="px-4 py-3">
          <div className="w-full bg-gray-800 rounded-full h-2">
            <div
              className={`h-full rounded-full ${progressBarColor}`}
              style={{ width: isMddBreached ? '100%' : `${Math.min(progress * 100, 100)}%` }}
            />
          </div>
          <p className="text-xs text-gray-400 mt-1">{Math.round(progress * 100)}% - {formatCurrency(activeAccount.balance - (activeAccount.current_mdd ?? 0))} / {formatCurrency((activeAccount.target_account ?? 0) - activeAccount.balance)}</p>
        </td>
      </tr>
    );
  };

  return (
    <div className="flex h-full flex-col gap-6">
      <div className="bg-gray-900 p-6 rounded-lg shadow-md">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl text-gray-400 font-semibold mb-2">Cuentas Activas</h2>
            <p className="text-sm text-gray-500">
              Vista de tabla de cuentas activas. Gestiona y monitorea el progreso de tus cuentas.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setMode('estado')}
              className={`px-4 py-2 rounded font-medium transition-colors ${
                mode === 'estado'
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              Estado
            </button>
            <button
              onClick={() => setMode('operativa')}
              className={`px-4 py-2 rounded font-medium transition-colors ${
                mode === 'operativa'
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              Operativa
            </button>
          </div>
        </div>
      </div>

      {/* Three info sections */}
      <div className="grid grid-cols-3 gap-4">
        {/* Left section - Accounts to buy */}
        <div className="bg-gray-900 p-4 rounded-lg shadow-md">
          <h3 className="text-sm text-gray-400 font-semibold mb-3">Cuentas a Comprar</h3>
          <p className="text-gray-500">Por definir</p>
        </div>

        {/* Middle section - Entry signal */}
        <div className="bg-gray-900 p-4 rounded-lg shadow-md">
          <h3 className="text-sm text-gray-400 font-semibold mb-3">Entrada</h3>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={generateEntry}
              disabled={isGeneratingEntry}
              className="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Generar
            </button>
            {isGeneratingEntry ? (
              <span aria-live="polite" className="text-gray-300">Generando</span>
            ) : entryDirection && (
              <span aria-live="polite" className={`flex items-center gap-2 font-semibold ${entryDirection === 'Largo' ? 'text-green-400' : 'text-red-400'}`}>
                {entryDirection}
                {entryDirection === 'Largo' ? <ArrowUp size={18} /> : <ArrowDown size={18} />}
              </span>
            )}
          </div>
        </div>

        {/* Right section - Economic events */}
        <div className="bg-gray-900 p-4 rounded-lg shadow-md">
          <h3 className="text-sm text-gray-400 font-semibold mb-3">Noticias del Día</h3>
          {eventsByTime.length === 0 ? (
            <p className="text-gray-500 text-sm">Sin noticias hoy</p>
          ) : (
            <div className="space-y-2">
              {eventsByTime.map((event, idx) => {
                const title = event.titles.length > 1 ? 'Vários' : event.titles[0];

                return (
                  <div
                    key={idx}
                    className={`text-sm p-2 ${event.isPending ? 'text-gray-300 bg-red-600 bg-opacity-15 rounded border border-red-900' : 'text-gray-600'}`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {event.isPending && (
                        <span className="w-2 h-2 bg-red-500 rounded-full pulse-indicator flex-shrink-0" />
                      )}
                      <span className={`font-small ${event.isPending ? 'text-gray-400' : ''}`}>
                        {event.time}
                      </span>
                    </span>
                    {' - '}
                      <span>{title}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {activeMyAccounts.length === 0 ? (
          <div className="bg-gray-900 p-6 rounded-lg shadow-md">
            <p className="text-gray-400">No hay cuentas activas. Marca una cuenta como activa para comenzar.</p>
          </div>
        ) : (
          <>
            {mode === 'estado' ? (
              <table className="w-full border-collapse bg-gray-900 text-sm">
                <thead>
                  <tr className="border-b border-gray-700 bg-gray-800">
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Cuenta</th>
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Fase</th>
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Ref</th>
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Último Trade</th>
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Retiros</th>
                    <th className="px-4 py-3 text-right text-gray-300 font-semibold">MDD</th>
                    <th className="px-4 py-3 text-right text-gray-300 font-semibold">Balance</th>
                    <th className="px-4 py-3 text-right text-gray-300 font-semibold">Target</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Días Mín.</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Progreso</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {activeMyAccounts.map((myAccount) => renderEstadoRow(myAccount))}
                </tbody>
              </table>
            ) : (
              <table className="w-full border-collapse bg-gray-900 text-sm">
                <thead>
                  <tr className="border-b border-gray-700 bg-gray-800">
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Cuenta</th>
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Fase</th>
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Ref</th>
                    <th className="px-4 py-3 text-left text-gray-300 font-semibold">Criterio</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Parámetros</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Noticias</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Cierre</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">DDD</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Días Mín.</th>
                    <th className="px-4 py-3 text-center text-gray-300 font-semibold">Progreso</th>
                  </tr>
                </thead>
                <tbody>
                  {activeMyAccounts.map((myAccount) => renderOperativaRow(myAccount))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>

      {payoutAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !isSavingPayout) {
              setPayoutAccount(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="payout-form-title"
            className="w-full max-w-md rounded-lg bg-gray-900 p-6 shadow-xl"
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 id="payout-form-title" className="text-lg font-semibold text-gray-200">
                  Crear retiro
                </h3>
                <p className="text-sm text-gray-400">Cuenta {payoutAccount.ref}</p>
              </div>
              <button
                type="button"
                onClick={() => setPayoutAccount(null)}
                disabled={isSavingPayout}
                className="text-gray-400 hover:text-gray-200 disabled:opacity-50"
                aria-label="Cancelar y cerrar"
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={savePayout} className="space-y-4">
              <div>
                <label htmlFor="payout-amount" className="mb-1 block text-sm text-gray-300">
                  Cantidad (USD)
                </label>
                <input
                  id="payout-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  autoFocus
                  value={payoutAmount}
                  onChange={event => setPayoutAmount(event.target.value)}
                  className="w-full rounded bg-gray-800 px-3 py-2 text-gray-100"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label htmlFor="payout-date" className="mb-1 block text-sm text-gray-300">
                  Fecha
                </label>
                <input
                  id="payout-date"
                  type="date"
                  required
                  value={payoutDate}
                  onChange={event => setPayoutDate(event.target.value)}
                  className="w-full rounded bg-gray-800 px-3 py-2 text-gray-100"
                />
              </div>
              <div>
                <label htmlFor="payout-info" className="mb-1 block text-sm text-gray-300">
                  Información adicional (opcional)
                </label>
                <textarea
                  id="payout-info"
                  rows={3}
                  value={payoutInfo}
                  onChange={event => setPayoutInfo(event.target.value)}
                  className="w-full resize-none rounded bg-gray-800 px-3 py-2 text-gray-100"
                />
              </div>
              {payoutError && (
                <p role="alert" className="text-sm text-red-400">{payoutError}</p>
              )}
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPayoutAccount(null)}
                  disabled={isSavingPayout}
                  className="rounded bg-gray-700 px-4 py-2 text-gray-200 hover:bg-gray-600 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingPayout}
                  className="rounded bg-green-700 px-4 py-2 font-medium text-white hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingPayout ? 'Guardando...' : 'Guardar retiro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <NinjaTraderAccountsTable onAccountsSnapshot={handleNinjaTraderSnapshot} />
    </div>
  );
};

// Add CSS for pulse animation
const styles = `
  .pulse-indicator {
    animation: pulse-red 2s infinite;
  }

  @keyframes pulse-red {
    0%, 100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.2;
      transform: scale(1.2);
    }
  }
`;

// Inject styles
if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

export default ActiveAccounts;

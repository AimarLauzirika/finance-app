import React, { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { useFinance } from '../hooks/useFinance';
import { formatCurrency } from '../utils/formatters';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, startOfWeek, endOfWeek, isSameMonth, getMonth, getYear, getWeek } from 'date-fns';
import { es } from 'date-fns/locale';

const Calendar: React.FC = () => {
  const { state } = useFinance();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);

  const monthStart = useMemo(() => startOfMonth(currentDate), [currentDate]);
  const monthEnd = useMemo(() => endOfMonth(currentDate), [currentDate]);
  const calendarStart = useMemo(() => startOfWeek(monthStart, { weekStartsOn: 1 }), [monthStart]);
  const calendarEnd = useMemo(() => endOfWeek(monthEnd, { weekStartsOn: 1 }), [monthEnd]);

  const calendarDays = useMemo(() => eachDayOfInterval({ start: calendarStart, end: calendarEnd }), [calendarStart, calendarEnd]);

  // Calculate results by day
  const resultsByDay = useMemo(() => {
    const map: Record<string, number> = {};
    
    state.transactions.forEach(tx => {
      const dateKey = tx.date;
      if (!map[dateKey]) {
        map[dateKey] = 0;
      }
      
      if (tx.type === 'payout' || tx.type === 'dividends') {
        map[dateKey] += tx.amount;
      } else if (tx.type === 'buy_account' || tx.type === 'reset_account' || tx.type === 'activation_fee' || tx.type === 'renew_subscription' || tx.type === 'VPS' || tx.type === 'income_tax' || tx.type === 'data') {
        map[dateKey] -= tx.amount;
      }
    });
    
    return map;
  }, [state.transactions]);

  const getDayResult = (day: Date): number => {
    const dateKey = format(day, 'yyyy-MM-dd');
    return resultsByDay[dateKey] ?? 0;
  };

  // Count transactions by day
  const transactionsByDay = useMemo(() => {
    const map: Record<string, typeof state.transactions> = {};
    
    state.transactions.forEach(tx => {
      const dateKey = tx.date;
      if (!map[dateKey]) {
        map[dateKey] = [];
      }
      map[dateKey].push(tx);
    });
    
    return map;
  }, [state.transactions]);

  const getDayTransactions = (day: Date) => {
    const dateKey = format(day, 'yyyy-MM-dd');
    return transactionsByDay[dateKey] ?? [];
  };

  const getDayTransactionCount = (day: Date): number => {
    return getDayTransactions(day).length;
  };

  const getWeekResult = (weekStart: Date): number => {
    let total = 0;
    for (let i = 0; i < 7; i++) {
      const date = new Date(weekStart);
      date.setDate(date.getDate() + i);
      total += getDayResult(date);
    }
    return total;
  };

  const monthResult = useMemo(() => {
    let total = 0;
    calendarDays.forEach(day => {
      if (isSameMonth(day, currentDate)) {
        total += getDayResult(day);
      }
    });
    return total;
  }, [calendarDays, currentDate, getDayResult]);

  const monthlyIncomeAndExpenses = useMemo(() => {
    const monthKey = format(currentDate, 'yyyy-MM');
    let income = 0;
    let expenses = 0;

    state.transactions.forEach(tx => {
      if (!tx.date.startsWith(monthKey)) return;

      if (tx.type === 'payout' || tx.type === 'dividends') {
        income += tx.amount;
      } else if (
        tx.type === 'buy_account'
        || tx.type === 'reset_account'
        || tx.type === 'activation_fee'
        || tx.type === 'renew_subscription'
        || tx.type === 'VPS'
        || tx.type === 'income_tax'
        || tx.type === 'data'
      ) {
        expenses += tx.amount;
      }
    });

    return { income, expenses };
  }, [currentDate, state.transactions]);

  // Yearly / quarterly / monthly aggregates for Year view
  const yearAggregates = useMemo(() => {
    const currentYear = currentDate.getFullYear();
    const previousYear = currentYear - 1;

    // YTD: sum of all transactions in current year
    let ytd = 0;
    const monthlyTotals: number[] = Array(12).fill(0);
    const quarterlyTotals: number[] = [0, 0, 0, 0];
    const previousYearQuarterlyTotals: number[] = [0, 0, 0, 0];

    // Historical maps to compute best/worst across all years
    const histMonthly: Record<string, number> = {}; // 'YYYY-MM' -> total
    const histQuarterly: Record<string, number> = {}; // 'YYYY-Q#' -> total

    state.transactions.forEach(tx => {
      const dt = new Date(tx.date);
      const y = getYear(dt);
      const m = getMonth(dt);
      const amount = (tx.type === 'payout' || tx.type === 'dividends') ? tx.amount : 
                    (tx.type === 'buy_account' || tx.type === 'reset_account' || tx.type === 'activation_fee' || tx.type === 'renew_subscription' || tx.type === 'VPS' || tx.type === 'income_tax' || tx.type === 'data') ? -tx.amount : 0;

      if (y === currentYear) {
        ytd += amount;
        monthlyTotals[m] += amount;
        const q = Math.floor(m / 3);
        quarterlyTotals[q] += amount;
      } else if (y === previousYear) {
        const q = Math.floor(m / 3);
        previousYearQuarterlyTotals[q] += amount;
      }

      // accumulate historical month key
      const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
      histMonthly[monthKey] = (histMonthly[monthKey] ?? 0) + amount;

      // accumulate historical quarter key
      const qIndex = Math.floor(m / 3) + 1; // 1-based quarter
      const quarterKey = `${y}-Q${qIndex}`;
      histQuarterly[quarterKey] = (histQuarterly[quarterKey] ?? 0) + amount;
    });

    // Best/worst historical quarter
    let bestQuarterLabel = '';
    let worstQuarterLabel = '';
    let bestQuarterValue = Number.NEGATIVE_INFINITY;
    let worstQuarterValue = Number.POSITIVE_INFINITY;
    Object.entries(histQuarterly).forEach(([key, val]) => {
      if (val > bestQuarterValue) { bestQuarterValue = val; bestQuarterLabel = key; }
      if (val < worstQuarterValue) { worstQuarterValue = val; worstQuarterLabel = key; }
    });

    // Best/worst historical month
    let bestMonthLabel = '';
    let worstMonthLabel = '';
    let bestMonthValue = Number.NEGATIVE_INFINITY;
    let worstMonthValue = Number.POSITIVE_INFINITY;
    Object.entries(histMonthly).forEach(([key, val]) => {
      if (val > bestMonthValue) { bestMonthValue = val; bestMonthLabel = key; }
      if (val < worstMonthValue) { worstMonthValue = val; worstMonthLabel = key; }
    });

    return {
      ytd,
      quarterlyTotals,
      previousYearQuarterlyTotals,
      monthlyTotals,
      bestQuarter: { label: bestQuarterLabel, value: isFinite(bestQuarterValue) ? bestQuarterValue : 0 },
      worstQuarter: { label: worstQuarterLabel, value: isFinite(worstQuarterValue) ? worstQuarterValue : 0 },
      bestMonth: { label: bestMonthLabel, value: isFinite(bestMonthValue) ? bestMonthValue : 0 },
      worstMonth: { label: worstMonthLabel, value: isFinite(worstMonthValue) ? worstMonthValue : 0 },
    };
  }, [currentDate, state.transactions]);

  const QUARTER_MONTH_TARGET = 6000; // objetivo a mostrar

  // Calculate monthly results by company
  const monthlyResultsByCompany = useMemo(() => {
    const results: Record<string, number> = {};
    const currentMonth = getMonth(currentDate);
    const currentYear = getYear(currentDate);

    state.transactions.forEach(tx => {
      const txYear = getYear(new Date(tx.date));
      const txMonth = getMonth(new Date(tx.date));
      
      if (txMonth === currentMonth && txYear === currentYear) {
        // Get company from transaction: my_account_id -> account_id -> company_id
        let companyName = 'Sin compañía';
        if (tx.my_account_id) {
          const myAccount = state.myAccounts.find(ma => ma.id === tx.my_account_id);
          if (myAccount) {
            const account = state.accounts.find(a => a.id === myAccount.account_id);
            if (account) {
              const company = state.companies.find(c => c.id === account.company_id);
              companyName = company?.short_name ?? 'Sin compañía';
            }
          }
        }
        
        const amount = (tx.type === 'payout' || tx.type === 'dividends') ? tx.amount :
                      (tx.type === 'buy_account' || tx.type === 'reset_account' || tx.type === 'activation_fee' || tx.type === 'renew_subscription' || tx.type === 'VPS' || tx.type === 'income_tax' || tx.type === 'data') ? -tx.amount : 0;
        
        if (!results[companyName]) {
          results[companyName] = 0;
        }
        results[companyName] += amount;
      }
    });

    return Object.entries(results)
      .map(([company, total]) => ({ company, total }))
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  }, [currentDate, state.transactions, state.companies]);

  // Calculate monthly results for current and previous year
  const monthlyData = useMemo(() => {
    const currentYear = currentDate.getFullYear();
    const previousYear = currentYear - 1;
    const data = [];
    const currentYearStr = currentYear.toString();
    const previousYearStr = previousYear.toString();

    for (let month = 0; month < 12; month++) {
      const monthName = format(new Date(currentYear, month, 1), 'MMM', { locale: es });
      let currentYearResult = 0;
      let previousYearResult = 0;

      state.transactions.forEach(tx => {
        const txYear = getYear(new Date(tx.date));
        const txMonth = getMonth(new Date(tx.date));
        const amount = (tx.type === 'payout' || tx.type === 'dividends') ? tx.amount : 
                      (tx.type === 'buy_account' || tx.type === 'reset_account' || tx.type === 'activation_fee' || tx.type === 'renew_subscription' || tx.type === 'VPS' || tx.type === 'income_tax' || tx.type === 'data') ? -tx.amount : 0;

        if (txMonth === month && txYear === currentYear) {
          currentYearResult += amount;
        } else if (txMonth === month && txYear === previousYear) {
          previousYearResult += amount;
        }
      });

      data.push({
        month: monthName,
        [currentYearStr]: currentYearResult,
        [previousYearStr]: previousYearResult,
      });
    }

    return data;
  }, [currentDate, state.transactions]);

  // Calculate quarterly results
  const quarterlyData = useMemo(() => {
    const currentYear = currentDate.getFullYear();
    const previousYear = currentYear - 1;

    return Array.from({ length: 4 }, (_, q) => ({
      quarter: `Q${q + 1}`,
      [currentYear.toString()]: yearAggregates.quarterlyTotals[q] ?? 0,
      [previousYear.toString()]: yearAggregates.previousYearQuarterlyTotals[q] ?? 0,
    }));
  }, [currentDate, yearAggregates]);

  const weeks = useMemo(() => {
    const w: Date[][] = [];
    for (let i = 0; i < calendarDays.length; i += 7) {
      w.push(calendarDays.slice(i, i + 7));
    }
    return w;
  }, [calendarDays]);

  const goToPreviousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1));
  };

  const goToNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1));
  };

  const goToToday = () => {
    setCurrentDate(new Date());
  };

  const getColorClass = (value: number) => {
    if (value > 0) return 'text-green-400';
    if (value < 0) return 'text-red-400';
    return 'text-gray-400';
  };

  const getDayBgClass = (value: number) => {
    if (value > 0) return 'bg-green-900 bg-opacity-20';
    if (value < 0) return 'bg-red-900 bg-opacity-20';
    return '';
  };

  const getFixedQuarterIndex = (date: Date) => Math.floor(getMonth(date) / 3);
  const getFixedQuarterLabel = (quarterIndex: number) => `Q${quarterIndex + 1}`;
  const currentFixedQuarter = getFixedQuarterIndex(currentDate);

  return (
    <div className="bg-gray-900 p-6 rounded-lg shadow-md h-full flex flex-col">
      <div className="mb-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-2xl text-gray-400 font-semibold">
              {format(currentDate, 'MMMM yyyy', { locale: es })}
            </h2>
          </div>
          <div className="flex gap-2">
            <button
              onClick={goToPreviousMonth}
              className="p-2 bg-gray-800 hover:bg-gray-700 rounded"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              onClick={goToToday}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-sm"
            >
              Hoy
            </button>
            <button
              onClick={goToNextMonth}
              className="p-2 bg-gray-800 hover:bg-gray-700 rounded"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setViewMode('month')}
            className={`px-4 py-2 rounded text-sm ${
              viewMode === 'month' ? 'bg-blue-600' : 'bg-gray-800 hover:bg-gray-700'
            }`}
          >
            Mes
          </button>
          <button
            onClick={() => setViewMode('year')}
            className={`px-4 py-2 rounded text-sm ${
              viewMode === 'year' ? 'bg-blue-600' : 'bg-gray-800 hover:bg-gray-700'
            }`}
          >
            Anual
          </button>
        </div>
      </div>

      {/* Stats */}
      {viewMode === 'month' ? (
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="bg-gray-800 p-4 rounded-lg text-center">
            <p className="text-xs text-gray-400 mb-1">Beneficios</p>
            <p className={`text-lg font-bold ${getColorClass(monthResult)}`}>
              {formatCurrency(monthResult)}
            </p>
          </div>
          <div className="bg-gray-800 p-4 rounded-lg text-center">
            <p className="text-xs text-gray-400 mb-1">Ingresos</p>
            <p className={`text-lg font-bold ${getColorClass(monthlyIncomeAndExpenses.income)}`}>
              {formatCurrency(monthlyIncomeAndExpenses.income)}
            </p>
          </div>
          <div className="bg-gray-800 p-4 rounded-lg text-center">
            <p className="text-xs text-gray-400 mb-1">Gastos</p>
            <p className={`text-lg font-bold ${getColorClass(-monthlyIncomeAndExpenses.expenses)}`}>
              {formatCurrency(monthlyIncomeAndExpenses.expenses)}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-4 mb-6">
          <div className="bg-gray-800 p-4 rounded-lg text-center">
            <p className="text-sm font-bold text-gray-400 mb-2">YTD</p>
            <p className={`text-lg font-bold ${getColorClass(yearAggregates.ytd)}`}>
              {formatCurrency(yearAggregates.ytd)}
            </p>
            <p className="text-xs text-gray-400 mt-1">Total acumulado año actual</p>
          </div>

          <div className="bg-gray-800 p-4 rounded-lg text-center">
            <p className="text-sm font-bold text-gray-400 mb-2">{getFixedQuarterLabel(currentFixedQuarter)}</p>
            <p className={`text-lg font-bold ${getColorClass(yearAggregates.quarterlyTotals[currentFixedQuarter] ?? 0)}`}>
              {formatCurrency(yearAggregates.quarterlyTotals[currentFixedQuarter] ?? 0)}
            </p>
            <p className="text-xs text-gray-400 mt-1">Objetivo: {formatCurrency(QUARTER_MONTH_TARGET)}</p>
          </div>

          <div className="bg-gray-800 p-4 rounded-lg text-center">
            <p className="text-sm font-bold text-gray-400 mb-2">Mejor / Peor Trimestre</p>
            <p className={`text-sm text-gray-400 ${yearAggregates.bestQuarter.value}`}>
              Mejor: <span className={`${getColorClass(yearAggregates.bestQuarter.value)}`}>{formatCurrency(yearAggregates.bestQuarter.value)}</span> ({yearAggregates.bestQuarter.label.replace('-', ' ')})
            </p>
            <p className={`text-sm text-gray-400 ${yearAggregates.worstQuarter.value}`}>
              Peor: <span className={`${getColorClass(yearAggregates.worstQuarter.value)}`}>{formatCurrency(yearAggregates.worstQuarter.value)}</span> ({yearAggregates.worstQuarter.label.replace('-', ' ')})
            </p>
          </div>

          <div className="bg-gray-800 p-4 rounded-lg text-center">
            <p className="text-sm font-bold text-gray-400 mb-2">Mejor / Peor Mes</p>
            <p className={`text-sm text-gray-400 ${yearAggregates.bestMonth.value}`}>
              Mejor: <span className={`${getColorClass(yearAggregates.bestMonth.value)}`}>{formatCurrency(yearAggregates.bestMonth.value)}</span> ({(() => { const [y, m] = yearAggregates.bestMonth.label.split('-'); return format(new Date(parseInt(y,10), parseInt(m,10)-1, 1), 'MMM yyyy'); })()})
            </p>
            <p className={`text-sm text-gray-400 ${yearAggregates.worstMonth.value}`}>
              Peor: <span className={`${getColorClass(yearAggregates.worstMonth.value)}`}>{formatCurrency(yearAggregates.worstMonth.value)}</span> ({(() => { const [y, m] = yearAggregates.worstMonth.label.split('-'); return format(new Date(parseInt(y,10), parseInt(m,10)-1, 1), 'MMM yyyy'); })()})
            </p>
          </div>
        </div>
      )}

      {/* Calendar Grid */}
      <div className="flex-1 overflow-auto">
        {viewMode === 'month' ? (
          <div>
            {/* Day headers */}
            <div className="grid grid-cols-8 gap-2 mb-2">
              {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sab', 'Dom', 'Total'].map(day => (
                <div key={day} className="text-center text-xs text-gray-500 font-semibold py-2">
                  {day}
                </div>
              ))}
            </div>

            {/* Weeks */}
            <div className="space-y-2">
              {weeks.map((week, weekIdx) => (
                <div key={weekIdx} className="bg-gray-800 p-4 rounded-lg">
                  <div className="grid grid-cols-8 gap-2">
                    {/* Week days */}
                    {week.map((day, dayIdx) => {
                      const dayResult = getDayResult(day);
                      const isCurrentMonth = isSameMonth(day, currentDate);
                      const transactionCount = getDayTransactionCount(day);
                      return (
                        <div
                          key={dayIdx}
                          onClick={() => isCurrentMonth && transactionCount > 0 && setSelectedDay(day)}
                          className={`p-3 rounded text-center text-sm cursor-pointer transition-all ${
                            isCurrentMonth
                              ? transactionCount > 0
                                ? `bg-gray-700 ${getDayBgClass(dayResult)} hover:bg-opacity-80 hover:shadow-md`
                                : 'bg-gray-700'
                              : 'bg-gray-900 opacity-50'
                          }`}
                        >
                          <p className="text-xs text-gray-400 mb-1">{format(day, 'd')}</p>
                          {transactionCount > 0 ? (
                            <p className="font-bold text-xs text-blue-400 mb-2">
                              {transactionCount} {transactionCount > 1 ? 'transacciones' : 'transacción'}
                            </p>
                          ) : (
                            <p className="font-bold text-xs text-gray-500 mb-2">-</p>
                          )}
                          <p className={`font-bold text-xs ${getColorClass(dayResult)}`}>
                            {dayResult !== 0 ? formatCurrency(dayResult) : '-'}
                          </p>
                        </div>
                      );
                    })}
                    
                    {/* Week total */}
                    <div className="bg-gray-750 border-l-2 border-blue-500 p-3 rounded text-center">
                      <p className="text-xs text-blue-400 mb-1">Semana {getWeek(week[0])}</p>
                      <p className={`font-bold text-sm ${getColorClass(getWeekResult(week[0]))}`}>
                        {formatCurrency(getWeekResult(week[0]))}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          // Year view
          <div className="space-y-6">
            {/* Monthly comparison chart */}
            <div className="bg-gray-800 p-4 rounded-lg">
              <h3 className="text-lg text-gray-300 font-semibold mb-4">Comparación Mensual (Año Actual vs Anterior)</h3>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={monthlyData}>
                  <CartesianGrid strokeDasharray="10 10 1 10" stroke="rgba(255, 255, 255, 0.1)" />
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip
                    formatter={(value) => typeof value === 'number' ? formatCurrency(value) : value}
                    contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151', borderRadius: '8px' }}
                  />
                  <Legend />
                  <Bar dataKey={currentDate.getFullYear().toString()} fill="#3b82f6" />
                  <Bar dataKey={(currentDate.getFullYear() - 1).toString()} fill="#60a5fa" opacity={0.6} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Quarterly comparison */}
            <div className="bg-gray-800 p-4 rounded-lg">
              <h3 className="text-lg text-gray-300 font-semibold mb-4">Resultados por Trimestre</h3>
              <div className="grid grid-cols-4 gap-4">
                {quarterlyData.map((quarter, idx) => (
                  <div key={idx} className="bg-gray-700 p-4 rounded-lg">
                    <p className="text-sm text-gray-400 mb-2">{quarter.quarter}</p>
                    <div className="space-y-2">
                      <div>
                        <p className="text-xs text-gray-500">Año Actual</p>
                        <p className={`font-bold ${getColorClass(quarter[currentDate.getFullYear().toString()] as number)}`}>
                          {formatCurrency(quarter[currentDate.getFullYear().toString()] as number)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">Año Anterior</p>
                        <p className={`font-bold text-sm opacity-70 ${getColorClass(quarter[(currentDate.getFullYear() - 1).toString()] as number)}`}>
                          {formatCurrency(quarter[(currentDate.getFullYear() - 1).toString()] as number)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal de transacciones del día */}
      {selectedDay && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
          onClick={() => setSelectedDay(null)}
        >
          <div 
            className="bg-gray-800 rounded-lg shadow-lg w-full max-w-2xl max-h-96 overflow-auto m-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-gray-800 flex items-center justify-between p-4 border-b border-gray-700">
              <h3 className="text-lg font-semibold text-gray-200">
                Transacciones - {format(selectedDay, 'd MMMM yyyy', { locale: es })}
              </h3>
              <button
                onClick={() => setSelectedDay(null)}
                className="p-1 hover:bg-gray-700 rounded"
              >
                <X size={20} className="text-gray-400" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {getDayTransactions(selectedDay).map((tx, idx) => {
                const myAccount = state.myAccounts.find(ma => ma.id === tx.my_account_id);
                const account = myAccount ? state.accounts.find(a => a.id === myAccount.account_id) : null;
                const company = account ? state.companies.find(c => c.id === account.company_id) : null;
                const amount = tx.type === 'payout' || tx.type === 'dividends' ? tx.amount : -tx.amount;
                return (
                  <div key={idx} className="bg-gray-700 p-3 rounded-lg">
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        {company && <p className="text-xs text-gray-300 font-semibold">{company.short_name || company.long_name}</p>}
                        {account && <p className="text-xs text-gray-400">{account.name}</p>}
                        <p className="text-sm font-semibold text-gray-200 mt-1">{tx.type}</p>
                        {tx.info && <p className="text-xs text-gray-500 mt-1">{tx.info}</p>}
                      </div>
                      <p className={`font-bold text-sm ${
                        amount > 0 ? 'text-green-400' : 'text-red-400'
                      }`}>
                        {formatCurrency(amount)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Calendar;

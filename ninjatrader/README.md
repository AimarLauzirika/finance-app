# NinjaTrader 8 monitor bridge

This AddOn exposes a **read-only** local HTTP API for the NinjaTrader accounts visible to the running platform. It does not submit, change, or cancel orders and does not send account data to Supabase. The app stores only the display-name assignment you choose in Supabase.

## Install

1. In Supabase SQL Editor, run `supabase-assignment.sql` once. This adds `nt_display_name` and a database function/index to keep account assignments one-to-one.
2. Copy `FinanceAppMonitorBridge.cs` to:
   `%USERPROFILE%\Documents\NinjaTrader 8\bin\Custom\AddOns\FinanceAppMonitorBridge.cs`
3. In NinjaTrader, open **New > NinjaScript Editor** and compile (F5). Resolve any NinjaScript compile errors before continuing.
4. In the Control Center, open **New > Finance App Monitor Bridge (Iniciar)**. The menu item is registered by the AddOn when the Control Center opens. The NinjaTrader Output window should report that it is listening on `127.0.0.1:18765`; the menu label changes to **(Activo)**. Click it again to stop the listener.
5. Start finance-app locally (`npm run dev`) and open its **ActiveAccounts** page. The NinjaTrader table refreshes every five seconds.

## Verify or stop

- Open `http://127.0.0.1:18765/health`; a running bridge returns `{"status":"ok","readOnly":true}`.
- `http://127.0.0.1:18765/accounts` returns account names, connection/price-feed status, and USD account values.
- The listener stops when you click the active menu item again, close the Control Center, or shut down NinjaTrader.

The service binds only to IPv4 loopback, accepts only read-only `GET` requests to `/health` and `/accounts` (plus CORS preflight), and allows browser origins on localhost/127.0.0.1/::1 only. Do not expose this port through a router or reverse proxy.

## Values

- `Unrealized PnL`: NinjaTrader `AccountItem.UnrealizedProfitLoss`, USD.
- `Realized PnL`: NinjaTrader `AccountItem.RealizedProfitLoss`, USD (current session).
- `Gross Realized PnL`: NinjaTrader `AccountItem.GrossRealizedProfitLoss`, USD (current session).
- `Cash value`: NinjaTrader `AccountItem.CashValue`, USD.
- Simulation classification is inferred from an account name beginning with `Sim` or a connection name containing `sim`; review this classification for your provider.
- Assignments are stored in `my_active_accounts.nt_display_name`. This intentionally uses NinjaTrader's display name; if two connections expose the same display name, they cannot be distinguished by this field.

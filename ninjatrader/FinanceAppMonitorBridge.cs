using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using NinjaTrader.Cbi;
using NinjaTrader.Gui;
using NinjaTrader.Gui.Tools;
using NinjaTrader.NinjaScript;

namespace NinjaTrader.NinjaScript.AddOns
{
    public class FinanceAppMonitorBridge : AddOnBase
    {
        private const int Port = 18765;
        private const int MaxHeaderLength = 8192;

        private TcpListener listener;
        private Thread listenerThread;
        private volatile bool isRunning;
        private NTMenuItem controlCenterNewMenu;
        private NTMenuItem bridgeMenuItem;

        protected override void OnStateChange()
        {
            if (State == State.SetDefaults)
            {
                Name = "Finance App Monitor Bridge";
            }
            else if (State == State.Terminated)
            {
                StopServer();
            }
        }

        protected override void OnWindowCreated(Window window)
        {
            ControlCenter controlCenter = window as ControlCenter;
            if (controlCenter == null)
                return;

            controlCenterNewMenu = controlCenter.FindFirst("ControlCenterMenuItemNew") as NTMenuItem;
            if (controlCenterNewMenu == null)
                return;

            bridgeMenuItem = new NTMenuItem
            {
                Header = "Finance App Monitor Bridge (Iniciar)",
                Style = Application.Current.TryFindResource("MainMenuItem") as Style
            };
            bridgeMenuItem.Click += OnBridgeMenuItemClick;
            controlCenterNewMenu.Items.Add(bridgeMenuItem);
        }

        protected override void OnWindowDestroyed(Window window)
        {
            if (!(window is ControlCenter))
                return;

            if (bridgeMenuItem != null)
            {
                bridgeMenuItem.Click -= OnBridgeMenuItemClick;
                if (controlCenterNewMenu != null)
                    controlCenterNewMenu.Items.Remove(bridgeMenuItem);
            }

            bridgeMenuItem = null;
            controlCenterNewMenu = null;
            StopServer();
        }

        private void OnBridgeMenuItemClick(object sender, RoutedEventArgs e)
        {
            if (isRunning)
            {
                StopServer();
                NinjaTrader.Code.Output.Process("Finance App Monitor Bridge stopped.", PrintTo.OutputTab1);
            }
            else
            {
                StartServer();
            }

            if (bridgeMenuItem != null)
                bridgeMenuItem.Header = isRunning
                    ? "Finance App Monitor Bridge (Activo)"
                    : "Finance App Monitor Bridge (Iniciar)";
        }

        private bool StartServer()
        {
            if (isRunning)
                return true;

            try
            {
                listener = new TcpListener(IPAddress.Loopback, Port);
                listener.Start();
                isRunning = true;
                listenerThread = new Thread(ListenForRequests);
                listenerThread.IsBackground = true;
                listenerThread.Name = "FinanceAppMonitorBridge";
                listenerThread.Start();
                NinjaTrader.Code.Output.Process(
                    "Finance App Monitor Bridge listening on http://127.0.0.1:" + Port,
                    PrintTo.OutputTab1);
                return true;
            }
            catch (Exception exception)
            {
                isRunning = false;
                NinjaTrader.Code.Output.Process(
                    "Finance App Monitor Bridge could not start: " + exception.Message,
                    PrintTo.OutputTab1);
                return false;
            }
        }

        private void StopServer()
        {
            isRunning = false;

            if (listener != null)
                listener.Stop();

            if (listenerThread != null && listenerThread.IsAlive)
                listenerThread.Join(1000);

            listener = null;
            listenerThread = null;
        }

        private void ListenForRequests()
        {
            while (isRunning)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    HandleClient(client);
                }
                catch (SocketException exception)
                {
                    if (isRunning)
                    {
                        NinjaTrader.Code.Output.Process(
                            "Finance App Monitor Bridge listener stopped: " + exception.Message,
                            PrintTo.OutputTab1);
                    }
                    break;
                }
                catch (Exception exception)
                {
                    if (isRunning)
                    {
                        NinjaTrader.Code.Output.Process(
                            "Finance App Monitor Bridge request failed: " + exception.Message,
                            PrintTo.OutputTab1);
                    }
                }
            }
        }

        private void HandleClient(TcpClient client)
        {
            using (client)
            using (NetworkStream stream = client.GetStream())
            using (System.IO.StreamReader reader = new System.IO.StreamReader(stream, Encoding.ASCII, false, 1024, true))
            {
                client.ReceiveTimeout = 3000;
                string requestLine = reader.ReadLine();
                if (string.IsNullOrEmpty(requestLine))
                    return;

                int headerLength = requestLine.Length;
                string[] requestParts = requestLine.Split(' ');
                if (requestParts.Length < 2)
                {
                    WriteResponse(stream, 400, "Bad Request", JsonError("Invalid request."), null);
                    return;
                }

                Dictionary<string, string> headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                string header;
                while (!string.IsNullOrEmpty(header = reader.ReadLine()))
                {
                    headerLength += header.Length;
                    if (headerLength > MaxHeaderLength)
                    {
                        WriteResponse(stream, 431, "Request Header Fields Too Large", JsonError("Headers too large."), null);
                        return;
                    }

                    int separator = header.IndexOf(':');
                    if (separator > 0)
                        headers[header.Substring(0, separator).Trim()] = header.Substring(separator + 1).Trim();
                }

                string host;
                if (!headers.TryGetValue("Host", out host)
                    || !(string.Equals(host, "127.0.0.1:" + Port, StringComparison.OrdinalIgnoreCase)
                        || string.Equals(host, "localhost:" + Port, StringComparison.OrdinalIgnoreCase)))
                {
                    WriteResponse(stream, 403, "Forbidden", JsonError("Host not allowed."), null);
                    return;
                }

                string origin;
                headers.TryGetValue("Origin", out origin);
                if (!IsAllowedOrigin(origin))
                {
                    WriteResponse(stream, 403, "Forbidden", JsonError("Origin not allowed."), null);
                    return;
                }

                if (string.Equals(requestParts[0], "OPTIONS", StringComparison.OrdinalIgnoreCase))
                {
                    WriteResponse(stream, 204, "No Content", string.Empty, origin);
                    return;
                }

                if (!string.Equals(requestParts[0], "GET", StringComparison.OrdinalIgnoreCase))
                {
                    WriteResponse(stream, 405, "Method Not Allowed", JsonError("Only GET is supported."), origin);
                    return;
                }

                string path = requestParts[1].Split('?')[0];
                if (path == "/health")
                {
                    WriteResponse(stream, 200, "OK", Serialize(new Dictionary<string, object>
                    {
                        { "status", "ok" },
                        { "readOnly", true }
                    }), origin);
                }
                else if (path == "/accounts")
                {
                    WriteResponse(stream, 200, "OK", Serialize(new Dictionary<string, object>
                    {
                        { "updatedAt", DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture) },
                        { "readOnly", true },
                        { "accounts", CaptureAccounts() }
                    }), origin);
                }
                else
                {
                    WriteResponse(stream, 404, "Not Found", JsonError("Endpoint not found."), origin);
                }
            }
        }

        private static bool IsAllowedOrigin(string origin)
        {
            if (string.IsNullOrEmpty(origin))
                return true;

            Uri parsedOrigin;
            if (!Uri.TryCreate(origin, UriKind.Absolute, out parsedOrigin))
                return false;

            bool loopbackHost = string.Equals(parsedOrigin.Host, "localhost", StringComparison.OrdinalIgnoreCase)
                || string.Equals(parsedOrigin.Host, "127.0.0.1", StringComparison.OrdinalIgnoreCase)
                || string.Equals(parsedOrigin.Host, "::1", StringComparison.OrdinalIgnoreCase);

            return loopbackHost
                && (parsedOrigin.Scheme == Uri.UriSchemeHttp || parsedOrigin.Scheme == Uri.UriSchemeHttps);
        }

        private static List<Dictionary<string, object>> CaptureAccounts()
        {
            Account[] accounts;
            lock (Account.All)
                accounts = Account.All.ToArray();

            return accounts.Select(CreateAccountSnapshot).ToList();
        }

        private static Dictionary<string, object> CreateAccountSnapshot(Account account)
        {
            Connection connection = account.Connection;
            string connectionName = connection == null || connection.Options == null
                ? string.Empty
                : connection.Options.Name ?? string.Empty;
            string connectionStatus = connection == null ? "Disconnected" : connection.Status.ToString();
            string priceStatus = connection == null ? "Disconnected" : connection.PriceStatus.ToString();
            List<string> unavailableValues = new List<string>();

            return new Dictionary<string, object>
            {
                { "id", connectionName + "::" + account.Name },
                { "accountName", account.Name },
                { "connectionName", connectionName },
                { "connectionStatus", connectionStatus },
                { "priceStatus", priceStatus },
                {
                    "isSimulated",
                    account.Name.StartsWith("Sim", StringComparison.OrdinalIgnoreCase)
                        || connectionName.IndexOf("sim", StringComparison.OrdinalIgnoreCase) >= 0
                },
                { "unrealizedPnl", ReadMetric(account, AccountItem.UnrealizedProfitLoss, unavailableValues) },
                { "realizedPnl", ReadMetric(account, AccountItem.RealizedProfitLoss, unavailableValues) },
                { "grossRealizedPnl", ReadMetric(account, AccountItem.GrossRealizedProfitLoss, unavailableValues) },
                { "cashValue", ReadMetric(account, AccountItem.CashValue, unavailableValues) },
                { "unavailableValues", unavailableValues }
            };
        }

        private static double? ReadMetric(Account account, AccountItem item, List<string> unavailableValues)
        {
            try
            {
                double value = Convert.ToDouble(account.Get(item, Currency.UsDollar), CultureInfo.InvariantCulture);
                if (double.IsNaN(value) || double.IsInfinity(value))
                {
                    unavailableValues.Add(item.ToString());
                    return null;
                }

                return value;
            }
            catch (Exception exception)
            {
                unavailableValues.Add(item.ToString());
                NinjaTrader.Code.Output.Process(
                    "Finance App Monitor Bridge could not read " + item + " for " + account.Name + ": " + exception.Message,
                    PrintTo.OutputTab1);
                return null;
            }
        }

        private static string Serialize(object value)
        {
            return new JavaScriptSerializer().Serialize(value);
        }

        private static string JsonError(string message)
        {
            return Serialize(new Dictionary<string, string> { { "error", message } });
        }

        private static void WriteResponse(NetworkStream stream, int statusCode, string reason, string body, string origin)
        {
            byte[] bodyBytes = Encoding.UTF8.GetBytes(body ?? string.Empty);
            StringBuilder headers = new StringBuilder();
            headers.Append("HTTP/1.1 ").Append(statusCode).Append(' ').Append(reason).Append("\r\n");
            headers.Append("Content-Type: application/json; charset=utf-8\r\n");
            headers.Append("Content-Length: ").Append(bodyBytes.Length).Append("\r\n");
            headers.Append("Cache-Control: no-store\r\n");
            headers.Append("Connection: close\r\n");

            if (!string.IsNullOrEmpty(origin))
            {
                headers.Append("Access-Control-Allow-Origin: ").Append(origin).Append("\r\n");
                headers.Append("Access-Control-Allow-Methods: GET, OPTIONS\r\n");
                headers.Append("Access-Control-Allow-Headers: Accept\r\n");
                headers.Append("Access-Control-Max-Age: 600\r\n");
                headers.Append("Vary: Origin\r\n");
            }

            headers.Append("\r\n");
            byte[] headerBytes = Encoding.ASCII.GetBytes(headers.ToString());
            stream.Write(headerBytes, 0, headerBytes.Length);
            if (bodyBytes.Length > 0)
                stream.Write(bodyBytes, 0, bodyBytes.Length);
            stream.Flush();
        }
    }
}

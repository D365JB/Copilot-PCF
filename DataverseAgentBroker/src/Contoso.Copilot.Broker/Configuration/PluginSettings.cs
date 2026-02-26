using System;
using System.Collections.Generic;
using System.Text.Json;

namespace Contoso.Copilot.Broker.Configuration
{
    public class PluginSettings
    {
        public string CopilotRuntimeUrl { get; set; }
        public string CopilotScope { get; set; }
        public string TenantId { get; set; }
        public string ClientId { get; set; }
        public string ClientSecret { get; set; }
        public HashSet<string> AllowedUpdateColumns { get; set; }

        public bool UseClientCredentialAuth =>
            !string.IsNullOrWhiteSpace(TenantId) &&
            !string.IsNullOrWhiteSpace(ClientId) &&
            !string.IsNullOrWhiteSpace(ClientSecret);

        public static PluginSettings From(string unsecure, string secure)
        {
            var settings = new PluginSettings
            {
                AllowedUpdateColumns = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            };

            if (!string.IsNullOrWhiteSpace(unsecure))
            {
                Merge(settings, unsecure);
            }

            if (!string.IsNullOrWhiteSpace(secure))
            {
                Merge(settings, secure);
            }

            return settings;
        }

        public void ValidateForInvoke()
        {
            if (string.IsNullOrWhiteSpace(CopilotRuntimeUrl))
            {
                throw new InvalidOperationException("Plugin setting CopilotRuntimeUrl is required.");
            }

            var hasAnyAuthSetting =
                !string.IsNullOrWhiteSpace(TenantId) ||
                !string.IsNullOrWhiteSpace(ClientId) ||
                !string.IsNullOrWhiteSpace(ClientSecret);

            if (hasAnyAuthSetting && !UseClientCredentialAuth)
            {
                throw new InvalidOperationException("If using secure auth, provide all of TenantId, ClientId, and ClientSecret.");
            }

            if (UseClientCredentialAuth && string.IsNullOrWhiteSpace(CopilotScope))
            {
                throw new InvalidOperationException("Plugin setting CopilotScope is required when secure auth is enabled.");
            }
        }

        private static void Merge(PluginSettings settings, string json)
        {
            using (var doc = JsonDocument.Parse(json))
            {
                var root = doc.RootElement;

                if (root.TryGetProperty("CopilotRuntimeUrl", out var runtimeUrl))
                {
                    settings.CopilotRuntimeUrl = runtimeUrl.GetString();
                }

                if (root.TryGetProperty("CopilotScope", out var scope))
                {
                    settings.CopilotScope = scope.GetString();
                }

                if (root.TryGetProperty("TenantId", out var tenantId))
                {
                    settings.TenantId = tenantId.GetString();
                }

                if (root.TryGetProperty("ClientId", out var clientId))
                {
                    settings.ClientId = clientId.GetString();
                }

                if (root.TryGetProperty("ClientSecret", out var clientSecret))
                {
                    settings.ClientSecret = clientSecret.GetString();
                }

                if (root.TryGetProperty("AllowedUpdateColumns", out var allowedColumns) && allowedColumns.ValueKind == JsonValueKind.Array)
                {
                    foreach (var column in allowedColumns.EnumerateArray())
                    {
                        var name = column.GetString();
                        if (!string.IsNullOrWhiteSpace(name))
                        {
                            settings.AllowedUpdateColumns.Add(name);
                        }
                    }
                }
            }
        }
    }
}

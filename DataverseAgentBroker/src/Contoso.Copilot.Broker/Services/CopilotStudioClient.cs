using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Contoso.Copilot.Broker.Configuration;
using Contoso.Copilot.Broker.Models;

namespace Contoso.Copilot.Broker.Services
{
    public class CopilotStudioClient
    {
        private readonly PluginSettings _settings;

        public CopilotStudioClient(PluginSettings settings)
        {
            _settings = settings;
        }

        public AgentResponse InvokeAgent(InvokeAgentRequest request)
        {
            var token = AcquireToken();
            var payload = new
            {
                agentKey = request.AgentKey,
                scenario = request.Scenario,
                locale = request.Locale,
                record = new
                {
                    id = request.RecordId,
                    entityLogicalName = request.EntityLogicalName
                },
                agentConfigJson = request.AgentConfigJson,
                userMessage = request.UserMessage,
                conversationId = request.ConversationId
            };

            using (var http = new HttpClient())
            {
                if (!string.IsNullOrWhiteSpace(token))
                {
                    http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
                }

                var json = JsonSerializer.Serialize(payload);
                var content = new StringContent(json, Encoding.UTF8, "application/json");
                var response = http.PostAsync(_settings.CopilotRuntimeUrl, content).GetAwaiter().GetResult();
                var body = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();

                if (!response.IsSuccessStatusCode)
                {
                    throw new InvalidOperationException($"Copilot runtime call failed ({(int)response.StatusCode}): {body}");
                }

                return ParseAgentResponse(body);
            }
        }

        private string AcquireToken()
        {
            if (!_settings.UseClientCredentialAuth)
            {
                return null;
            }

            var tokenUrl = $"https://login.microsoftonline.com/{_settings.TenantId}/oauth2/v2.0/token";
            using (var http = new HttpClient())
            {
                var body = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    { "grant_type", "client_credentials" },
                    { "client_id", _settings.ClientId },
                    { "client_secret", _settings.ClientSecret },
                    { "scope", _settings.CopilotScope }
                });

                var response = http.PostAsync(tokenUrl, body).GetAwaiter().GetResult();
                var json = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();

                if (!response.IsSuccessStatusCode)
                {
                    throw new InvalidOperationException($"Token request failed ({(int)response.StatusCode}): {json}");
                }

                using (var doc = JsonDocument.Parse(json))
                {
                    if (!doc.RootElement.TryGetProperty("access_token", out var token))
                    {
                        throw new InvalidOperationException("Token response did not contain access_token.");
                    }

                    return token.GetString();
                }
            }
        }

        private static AgentResponse ParseAgentResponse(string body)
        {
            if (string.IsNullOrWhiteSpace(body))
            {
                return new AgentResponse
                {
                    Summary = "No content returned.",
                    SuggestedActions = new SuggestedAction[0],
                    AdaptiveCards = new AdaptiveCardPayload[0],
                    TraceId = null
                };
            }

            using (var doc = JsonDocument.Parse(body))
            {
                var root = doc.RootElement;

                return new AgentResponse
                {
                    Summary = TryGetString(root, "summary") ?? TryGetString(root, "message"),
                    SuggestedActions = ParseSuggestedActions(root),
                    AdaptiveCards = ParseAdaptiveCards(root),
                    TraceId = TryGetString(root, "traceId"),
                    ConversationId = TryGetString(root, "conversationId")
                };
            }
        }

        private static SuggestedAction[] ParseSuggestedActions(JsonElement root)
        {
            if (!root.TryGetProperty("suggestedActions", out var actions) || actions.ValueKind != JsonValueKind.Array)
            {
                return new SuggestedAction[0];
            }

            var list = new List<SuggestedAction>();
            foreach (var item in actions.EnumerateArray())
            {
                list.Add(new SuggestedAction
                {
                    Id = TryGetString(item, "id") ?? string.Empty,
                    Label = TryGetString(item, "label") ?? TryGetString(item, "title") ?? "Action",
                    Payload = ParsePayload(item, "payload")
                });
            }

            return list.ToArray();
        }

        private static AdaptiveCardPayload[] ParseAdaptiveCards(JsonElement root)
        {
            if (!root.TryGetProperty("adaptiveCards", out var cards) || cards.ValueKind != JsonValueKind.Array)
            {
                return new AdaptiveCardPayload[0];
            }

            var list = new List<AdaptiveCardPayload>();
            foreach (var item in cards.EnumerateArray())
            {
                list.Add(new AdaptiveCardPayload
                {
                    Id = TryGetString(item, "id") ?? Guid.NewGuid().ToString("D"),
                    CardJson = ParsePayload(item, "cardJson")
                });
            }

            return list.ToArray();
        }

        private static object ParsePayload(JsonElement element, string propertyName)
        {
            if (!element.TryGetProperty(propertyName, out var payload))
            {
                return null;
            }

            var raw = payload.GetRawText();
            return JsonSerializer.Deserialize<object>(raw);
        }

        private static string TryGetString(JsonElement element, string propertyName)
        {
            if (!element.TryGetProperty(propertyName, out var prop) || prop.ValueKind == JsonValueKind.Null)
            {
                return null;
            }

            if (prop.ValueKind == JsonValueKind.String)
            {
                return prop.GetString();
            }

            return prop.GetRawText();
        }
    }
}

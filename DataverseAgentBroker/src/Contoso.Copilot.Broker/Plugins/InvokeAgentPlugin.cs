using System;
using System.Text.Json;
using Contoso.Copilot.Broker.Configuration;
using Contoso.Copilot.Broker.Models;
using Contoso.Copilot.Broker.Security;
using Contoso.Copilot.Broker.Services;
using Microsoft.Xrm.Sdk;

namespace Contoso.Copilot.Broker.Plugins
{
    public class InvokeAgentPlugin : IPlugin
    {
        private readonly PluginSettings _settings;

        public InvokeAgentPlugin(string unsecureConfig, string secureConfig)
        {
            _settings = PluginSettings.From(unsecureConfig, secureConfig);
            _settings.ValidateForInvoke();
        }

        public void Execute(IServiceProvider serviceProvider)
        {
            var tracing = (ITracingService)serviceProvider.GetService(typeof(ITracingService));
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var serviceFactory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));

            var callerService = serviceFactory.CreateOrganizationService(context.UserId);
            var systemService = serviceFactory.CreateOrganizationService(null);

            var request = new InvokeAgentRequest
            {
                RecordId = ReadInput(context, "RecordId"),
                EntityLogicalName = ReadInput(context, "EntityLogicalName"),
                AgentKey = ReadInput(context, "AgentKey"),
                Scenario = ReadInput(context, "Scenario"),
                Locale = ReadInput(context, "Locale"),
                AgentConfigJson = ReadInput(context, "AgentConfigJson"),
                UserMessage = ReadInput(context, "UserMessage"),
                ConversationId = ReadInput(context, "ConversationId")
            };

            var recordId = ParseGuid(request.RecordId, "RecordId");
            DataverseSecurity.EnsureReadAccess(callerService, context.UserId, request.EntityLogicalName, recordId);

            tracing.Trace("InvokeAgentPlugin: security check passed for user {0} record {1}", context.UserId, recordId);

            var client = new CopilotStudioClient(_settings);
            var response = client.InvokeAgent(request);

            var resultJson = JsonSerializer.Serialize(new
            {
                summary = response.Summary,
                suggestedActions = response.SuggestedActions,
                adaptiveCards = response.AdaptiveCards,
                traceId = response.TraceId,
                conversationId = response.ConversationId
            });

            context.OutputParameters["ResultJson"] = resultJson;
            context.OutputParameters["ConversationId"] = response.ConversationId ?? string.Empty;

            tracing.Trace("InvokeAgentPlugin: completed for agentKey {0}, traceId {1}", request.AgentKey, response.TraceId);
        }

        private static Guid ParseGuid(string value, string fieldName)
        {
            if (!Guid.TryParse(value, out var parsed))
            {
                throw new InvalidPluginExecutionException($"{fieldName} must be a valid GUID.");
            }

            return parsed;
        }

        private static string ReadInput(IPluginExecutionContext context, string name)
        {
            return context.InputParameters.Contains(name)
                ? context.InputParameters[name]?.ToString() ?? string.Empty
                : string.Empty;
        }
    }
}

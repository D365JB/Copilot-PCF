using System;
using System.Text.Json;
using Contoso.Copilot.Broker.Configuration;
using Contoso.Copilot.Broker.Security;
using Microsoft.Xrm.Sdk;

namespace Contoso.Copilot.Broker.Plugins
{
    public class RunAgentActionPlugin : IPlugin
    {
        private readonly PluginSettings _settings;

        public RunAgentActionPlugin(string unsecureConfig, string secureConfig)
        {
            _settings = PluginSettings.From(unsecureConfig, secureConfig);
        }

        public void Execute(IServiceProvider serviceProvider)
        {
            var tracing = (ITracingService)serviceProvider.GetService(typeof(ITracingService));
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var serviceFactory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));

            var callerService = serviceFactory.CreateOrganizationService(context.UserId);

            var recordIdText = ReadInput(context, "RecordId");
            var actionId = ReadInput(context, "ActionId");
            var actionPayloadJson = ReadInput(context, "ActionPayloadJson");

            var recordId = ParseGuid(recordIdText, "RecordId");
            var entityLogicalName = TryGetPayloadValue(actionPayloadJson, "entityLogicalName") ?? "";

            if (!string.IsNullOrWhiteSpace(entityLogicalName))
            {
                DataverseSecurity.EnsureReadAccess(callerService, context.UserId, entityLogicalName, recordId);
            }

            object result;
            switch ((actionId ?? string.Empty).Trim().ToLowerInvariant())
            {
                case "createtask":
                    result = CreateTask(callerService, recordId, entityLogicalName, actionPayloadJson);
                    break;
                case "draftemail":
                    result = DraftEmail(callerService, recordId, entityLogicalName, actionPayloadJson);
                    break;
                case "updatefield":
                    result = UpdateField(callerService, context.UserId, recordId, entityLogicalName, actionPayloadJson);
                    break;
                default:
                    throw new InvalidPluginExecutionException($"Unsupported action id '{actionId}'.");
            }

            var resultJson = JsonSerializer.Serialize(result);
            context.OutputParameters["ResultJson"] = resultJson;
            tracing.Trace("RunAgentActionPlugin: completed action {0}", actionId);
        }

        private object CreateTask(IOrganizationService service, Guid regardingId, string regardingEntity, string payloadJson)
        {
            var subject = TryGetPayloadValue(payloadJson, "subject") ?? "Follow-up task";
            var description = TryGetPayloadValue(payloadJson, "description") ?? string.Empty;

            var task = new Entity("task");
            task["subject"] = subject;
            task["description"] = description;

            if (!string.IsNullOrWhiteSpace(regardingEntity))
            {
                task["regardingobjectid"] = new EntityReference(regardingEntity, regardingId);
            }

            var id = service.Create(task);
            return new { success = true, action = "createTask", id = id.ToString("D") };
        }

        private object DraftEmail(IOrganizationService service, Guid regardingId, string regardingEntity, string payloadJson)
        {
            var subject = TryGetPayloadValue(payloadJson, "subject") ?? "Draft email";
            var description = TryGetPayloadValue(payloadJson, "body") ?? string.Empty;

            var email = new Entity("email");
            email["subject"] = subject;
            email["description"] = description;

            if (!string.IsNullOrWhiteSpace(regardingEntity))
            {
                email["regardingobjectid"] = new EntityReference(regardingEntity, regardingId);
            }

            var id = service.Create(email);
            return new { success = true, action = "draftEmail", id = id.ToString("D") };
        }

        private object UpdateField(IOrganizationService service, Guid userId, Guid recordId, string entityLogicalName, string payloadJson)
        {
            if (string.IsNullOrWhiteSpace(entityLogicalName))
            {
                throw new InvalidPluginExecutionException("updateField requires payload.entityLogicalName.");
            }

            DataverseSecurity.EnsureWriteAccess(service, userId, entityLogicalName, recordId);

            var fieldName = TryGetPayloadValue(payloadJson, "fieldName");
            var value = TryGetPayloadValue(payloadJson, "value");

            if (string.IsNullOrWhiteSpace(fieldName))
            {
                throw new InvalidPluginExecutionException("updateField requires payload.fieldName.");
            }

            if (_settings.AllowedUpdateColumns.Count > 0 && !_settings.AllowedUpdateColumns.Contains(fieldName))
            {
                throw new InvalidPluginExecutionException($"Field '{fieldName}' is not allowlisted.");
            }

            var update = new Entity(entityLogicalName, recordId);
            update[fieldName] = value;
            service.Update(update);

            return new { success = true, action = "updateField", fieldName };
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

        private static string TryGetPayloadValue(string payloadJson, string key)
        {
            if (string.IsNullOrWhiteSpace(payloadJson))
            {
                return null;
            }

            using (var doc = JsonDocument.Parse(payloadJson))
            {
                if (!doc.RootElement.TryGetProperty(key, out var prop) || prop.ValueKind == JsonValueKind.Null)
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
}

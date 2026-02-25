namespace Contoso.Copilot.Broker.Models
{
    public class InvokeAgentRequest
    {
        public string RecordId { get; set; }
        public string EntityLogicalName { get; set; }
        public string AgentKey { get; set; }
        public string Scenario { get; set; }
        public string Locale { get; set; }
        public string AgentConfigJson { get; set; }
        /// <summary>User's typed chat message. Empty string triggers a context-summary turn.</summary>
        public string UserMessage { get; set; }
        /// <summary>Copilot Studio conversation ID returned by a previous turn. Empty for the first turn.</summary>
        public string ConversationId { get; set; }
    }

    public class SuggestedAction
    {
        public string Id { get; set; }
        public string Label { get; set; }
        public object Payload { get; set; }
    }

    public class AdaptiveCardPayload
    {
        public string Id { get; set; }
        public object CardJson { get; set; }
    }

    public class AgentResponse
    {
        public string Summary { get; set; }
        public SuggestedAction[] SuggestedActions { get; set; }
        public AdaptiveCardPayload[] AdaptiveCards { get; set; }
        public string TraceId { get; set; }
        /// <summary>Conversation ID to pass back on subsequent turns for multi-turn chat.</summary>
        public string ConversationId { get; set; }
    }
}

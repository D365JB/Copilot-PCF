using System;
using Microsoft.Crm.Sdk.Messages;
using Microsoft.Xrm.Sdk;

namespace Contoso.Copilot.Broker.Security
{
    public static class DataverseSecurity
    {
        public static void EnsureReadAccess(IOrganizationService orgService, Guid userId, string entityLogicalName, Guid recordId)
        {
            EnsureAccess(orgService, userId, entityLogicalName, recordId, AccessRights.ReadAccess, "read");
        }

        public static void EnsureWriteAccess(IOrganizationService orgService, Guid userId, string entityLogicalName, Guid recordId)
        {
            EnsureAccess(orgService, userId, entityLogicalName, recordId, AccessRights.WriteAccess, "write");
        }

        private static void EnsureAccess(
            IOrganizationService orgService,
            Guid userId,
            string entityLogicalName,
            Guid recordId,
            AccessRights requiredRights,
            string operation)
        {
            var accessRequest = new RetrievePrincipalAccessRequest
            {
                Principal = new EntityReference("systemuser", userId),
                Target = new EntityReference(entityLogicalName, recordId)
            };

            var accessResponse = (RetrievePrincipalAccessResponse)orgService.Execute(accessRequest);
            if ((accessResponse.AccessRights & requiredRights) != requiredRights)
            {
                throw new InvalidPluginExecutionException($"User does not have {operation} access to {entityLogicalName} record {recordId}.");
            }
        }
    }
}

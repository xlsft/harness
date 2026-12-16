import { ApiError } from "../../lib/errors.ts";
import { invalidateProviderDiscovery } from "../../services/discovery.ts";
import { deleteProvider, getProvider, providerConnectionChanged, updateProvider, type ProviderInput } from "../../services/providers.ts";
import { api, param, readJson, requireCapability } from "../util.ts";

export default api(async (event) => {
  await requireCapability(event, "providers.write");
  const id = param(event, "id");
  switch (event.req.method) {
    case "GET":
      return getProvider(id);
    case "PATCH": {
      const input = await readJson<ProviderInput>(event);
      const updated = await updateProvider(id, input);
      if (providerConnectionChanged(input)) await invalidateProviderDiscovery(id);
      return updated;
    }
    case "DELETE":
      await deleteProvider(id);
      await invalidateProviderDiscovery(id);
      return { deleted: true };
    default:
      throw new ApiError("invalid_request", "Method not allowed", { status: 405 });
  }
});

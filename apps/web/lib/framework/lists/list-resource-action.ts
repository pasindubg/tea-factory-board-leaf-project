"use server";

import type { ListRefreshResult } from "@/lib/framework/lists/list-mutations";
import type { ListResourceKey, ListResourceRequest, ListResourceRow, ListResourceSearch } from "@/lib/list-resources";
import { loadListResource } from "@/lib/list-resource-registry";

/** The only framework-list refresh action exposed to client components. */
export async function refreshListResource<Key extends ListResourceKey>(
  request: ListResourceRequest<Key>,
  search?: ListResourceSearch,
): Promise<ListRefreshResult<ListResourceRow<Key>>> {
  return loadListResource(request, search);
}

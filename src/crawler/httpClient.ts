import { FetchHttpClient, type CustomFetchOptions } from "@crawlee/http-client";
import { DEFAULT_USER_AGENT } from "./defaults.js";

/**
 * Crawlee's default client imitates a random browser. Flightcheck identifies itself instead,
 * so site owners can recognize, allow or block it.
 */
export class IdentifiedHttpClient extends FetchHttpClient {
  protected override async fetch(request: Request, options?: RequestInit & CustomFetchOptions): Promise<Response> {
    request.headers.set("user-agent", DEFAULT_USER_AGENT);
    return super.fetch(request, options);
  }
}

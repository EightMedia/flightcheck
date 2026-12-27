import { FetchHttpClient } from "@crawlee/http-client";
import { DEFAULT_USER_AGENT } from "./defaults.js";
/**
 * Crawlee's default client imitates a random browser. Flightcheck identifies itself instead,
 * so site owners can recognize, allow or block it.
 */
export class IdentifiedHttpClient extends FetchHttpClient {
    async fetch(request, options) {
        request.headers.set("user-agent", DEFAULT_USER_AGENT);
        return super.fetch(request, options);
    }
}

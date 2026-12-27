import { FetchHttpClient, type CustomFetchOptions } from "@crawlee/http-client";
/**
 * Crawlee's default client imitates a random browser. Flightcheck identifies itself instead,
 * so site owners can recognize, allow or block it.
 */
export declare class IdentifiedHttpClient extends FetchHttpClient {
    protected fetch(request: Request, options?: RequestInit & CustomFetchOptions): Promise<Response>;
}
//# sourceMappingURL=httpClient.d.ts.map
import { type NextFunction, type Request, type Response } from 'express';
import { Adapter, type AdapterOptions } from '@iobroker/adapter-core';
import { type WsConfig } from '@iobroker/ws-server-library';
/** The adapter's `native` configuration: the shape from the library plus what this adapter adds itself. */
export interface WsAdapterConfig extends WsConfig {
    /**
     * Speak HTTP/2, with HTTP/1.1 as fallback for clients that do not offer it. Has an effect only with
     * {@link WsConfig.secure}: browsers use HTTP/2 over TLS only. Enabled by default; switch it off to
     * stay with HTTP/1.1.
     */
    http2: boolean;
    /**
     * Addresses of web pages on other servers that get an access token after the login. Undefined for an instance
     * that was created before this setting existed.
     */
    loginOrigins?: string[];
}
export declare class WsAdapter extends Adapter {
    config: WsAdapterConfig;
    private server;
    private readonly socketIoFile;
    private store;
    private secret;
    /** Pages on other servers that get an access token after the login */
    private loginOrigins;
    private certificates;
    /** Model of the OAuth2 server, only with authentication */
    private oauth2Model;
    private fileCache;
    constructor(options?: Partial<AdapterOptions>);
    onUnload(callback: () => void): void;
    onMessage(obj: ioBroker.Message): void;
    private readCached;
    private getContentType;
    /**
     * Check the user and the password of a socket (`?user=…&pass=…` or basic authentication) and of `detectUser`.
     *
     * Uses the check of the OAuth2 server, so wrong passwords are counted together with the login page, and a
     * user with two-factor authentication cannot log in with the password alone.
     *
     * @param username name or ID of the user
     * @param password the password
     * @param cb gets the user without `system.user.` if the login was successful
     */
    checkUser: (username: string, password: string, cb: (error: null | Error, result?: {
        logged_in: boolean;
        user?: string;
    }) => void) => void;
    detectUser: (req: Request, res: Response, next: NextFunction) => void;
    serveStaticFile: (req: Request, res: Response, next: NextFunction) => void;
    initWebServer(): void;
    main(): Promise<void>;
}

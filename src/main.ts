import { randomBytes } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

import * as session from 'express-session';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import * as bodyParser from 'body-parser';
import cookieParser from 'cookie-parser';

import { Adapter, type AdapterOptions, commonTools, EXIT_CODES } from '@iobroker/adapter-core'; // Get common adapter utils
import { WebServer, createOAuth2Server, type OAuth2Model } from '@iobroker/webserver';
import { SocketIO } from '@iobroker/ws-server';
import type { SocketSettings, Store } from '@iobroker/socket-classes';
import { SocketWS, type WsConfig } from '@iobroker/ws-server-library';
import { parseLoginOrigins } from './lib/loginOrigins';

type Server = HttpServer | HttpsServer;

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

export class WsAdapter extends Adapter {
    declare public config: WsAdapterConfig;
    private server: {
        server: null | Server;
        io: null | SocketWS;
        app: Express | null;
    } = {
        server: null,
        io: null,
        app: null,
    };
    private readonly socketIoFile: string;
    private store: Store | null = null;
    private secret = 'Zgfr56gFe87jJOM';
    /** Pages on other servers that get an access token after the login */
    private loginOrigins: string[] = [];
    private certificates: ioBroker.Certificates | undefined;

    /** Model of the OAuth2 server, only with authentication */
    private oauth2Model: OAuth2Model | null = null;
    private fileCache: Map<string, Buffer> = new Map();

    public constructor(options: Partial<AdapterOptions> = {}) {
        super({
            ...options,
            name: 'ws',
            unload: callback => this.onUnload(callback),
            message: obj => this.onMessage(obj),
            stateChange: (id, state) => {
                this.server?.io?.publishAll('stateChange', id, state);
            },
            ready: () => this.main(),
            objectChange: (id: string, obj: ioBroker.Object | null | undefined): void => {
                this.server?.io?.publishAll('objectChange', id, obj);
            },
            fileChange: (id: string, fileName: string, size: number | null): void => {
                this.server?.io?.publishFileAll(id, fileName, size);
            },
        });

        this.socketIoFile = readFileSync(require.resolve('@iobroker/ws-server-library/socket.io.js')).toString('utf-8');
        this.on('log', (obj: ioBroker.LogMessage): void => this.server?.io?.sendLog(obj));
    }

    onUnload(callback: () => void): void {
        try {
            void this.setState('info.connected', '', true);
            void this.setState('info.connection', false, true);
            this.log.info(`terminating http${this.config.secure ? 's' : ''} server on port ${this.config.port}`);
            this.server.io?.close();
            this.server.server?.close();

            callback();
        } catch {
            callback();
        }
    }

    onMessage(obj: ioBroker.Message): void {
        if (obj?.command !== 'im') {
            // if not instance message
            return;
        }

        // to make messages shorter, we code the answer as:
        // m - message type
        // s - socket ID
        // d - data
        this.server?.io?.publishInstanceMessageAll(obj.from, obj.message.m, obj.message.s, obj.message.d);
    }

    private readCached(filePath: string): Buffer {
        const resolved = path.resolve(filePath);
        let content = this.fileCache.get(resolved);
        if (!content) {
            content = readFileSync(resolved);
            this.fileCache.set(resolved, content);
        }
        return content;
    }

    private getContentType(filePath: string): string {
        const ext = path.extname(filePath).toLowerCase();
        switch (ext) {
            case '.html':
                return 'text/html';
            case '.js':
                return 'application/javascript';
            case '.css':
                return 'text/css';
            case '.json':
                return 'application/json';
            case '.png':
                return 'image/png';
            case '.jpg':
            case '.jpeg':
                return 'image/jpeg';
            case '.svg':
                return 'image/svg+xml';
            case '.ico':
                return 'image/x-icon';
            default:
                return 'application/octet-stream';
        }
    }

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
    checkUser = (
        username: string,
        password: string,
        cb: (
            error: null | Error,
            result?: {
                logged_in: boolean;
                user?: string;
            },
        ) => void,
    ): void => {
        username = (username || '')
            .toString()
            .replace(this.FORBIDDEN_CHARS, '_')
            .replace(/\s/g, '_')
            .replace(/\./g, '_')
            .toLowerCase();

        if (!this.oauth2Model) {
            cb(null, { logged_in: false });
            return;
        }

        this.oauth2Model.checkLogin(username, password || '').then(
            result => cb(null, 'error' in result ? { logged_in: false } : { logged_in: true, user: result.user }),
            (error: unknown) => {
                this.log.error(`Cannot check the password of "${username}": ${error as Error}`);
                cb(error instanceof Error ? error : new Error(String(error)));
            },
        );
    };

    detectUser = (req: Request, res: Response, next: NextFunction): void => {
        if (this.config.auth) {
            // Try to extract user from query parameters
            if (req.query?.user && req.query.pass) {
                // Check user and password
                this.checkUser(req.query.user as string, req.query.pass as string, (_error, result): void => {
                    if (result?.logged_in && result.user) {
                        req.user = `system.user.${result.user}`;
                    }
                    next();
                });
                return;
            }

            // Try Bearer token from query or Authorization header
            if (req.query?.token || req.headers.authorization?.startsWith('Bearer ')) {
                const accessToken = (req.query?.token as string) || req.headers.authorization?.split(' ')[1];
                void this.getSession(`a:${accessToken}`, obj => {
                    if (obj?.user) {
                        req.user = obj.user.startsWith(`system.adapter.`) ? obj.user : `system.adapter.${obj.user}`;
                    }
                    next();
                });
                return;
            }

            // Try access_token from cookies
            if (req.headers.cookie) {
                const cookies = req.headers.cookie.split(/;\s*/);
                for (const cookie of cookies) {
                    const eqIndex = cookie.indexOf('=');
                    if (eqIndex === -1) {
                        continue;
                    }
                    const name = cookie.substring(0, eqIndex).trim();
                    if (name === 'access_token') {
                        const token = cookie.substring(eqIndex + 1).trim();
                        void this.getSession(`a:${token}`, obj => {
                            if (obj?.user) {
                                req.user = obj.user.startsWith(`system.adapter.`)
                                    ? obj.user
                                    : `system.adapter.${obj.user}`;
                            }
                            next();
                        });
                        return;
                    }
                }
            }

            // Try Basic auth
            if (req.headers.authorization?.startsWith('Basic ')) {
                const parts = Buffer.from(req.headers.authorization.split(' ')[1], 'base64')
                    .toString('utf8')
                    .split(':');
                const user = parts.shift();
                const pass = parts.join(':');
                if (user && pass) {
                    this.checkUser(user, pass, (_error, result): void => {
                        if (result?.logged_in && result.user) {
                            req.user = `system.user.${result.user}`;
                        }
                        next();
                    });
                    return;
                }
            }
        } else {
            req.user = this.config.defaultUser || 'system.user.admin';
        }
        next();
    };

    serveStaticFile = (req: Request, res: Response, next: NextFunction): void => {
        let url: string;
        try {
            url = decodeURIComponent(req.url.split('?')[0]);
        } catch {
            next();
            return;
        }

        // Normalize URL path to prevent traversal via encoded sequences
        url = path.posix.normalize(url);

        if (this.config.auth && (!url || url === '/' || url === '/index.html')) {
            if (!req.user) {
                res.setHeader('Content-Type', 'text/html');
                res.send(this.readCached(`${__dirname}/../public/index.html`));
                return;
            }

            if (existsSync(`${__dirname}/../example/index.html`)) {
                res.setHeader('Content-Type', 'text/html');
                res.send(this.readCached(`${__dirname}/../example/index.html`));
                return;
            }
        } else {
            // Serve files from example directory with path traversal protection
            const requestedFile = url === '/' ? '/index.html' : url;
            const fullPath = path.resolve(`${__dirname}/../example`, requestedFile.slice(1));
            const exampleDir = path.resolve(`${__dirname}/../example`);

            if ((fullPath.startsWith(exampleDir + path.sep) || fullPath === exampleDir) && existsSync(fullPath)) {
                res.setHeader('Content-Type', this.getContentType(requestedFile));
                res.send(this.readCached(fullPath));
                return;
            }
        }

        // Special endpoints
        if (url === '/name') {
            res.setHeader('Content-Type', 'text/plain');
            res.send(this.namespace);
        } else if (url === '/auth') {
            res.setHeader('Content-Type', 'application/json');
            res.json(
                // the login page needs the allowed addresses
                this.config.auth ? { auth: true, loginOrigins: this.loginOrigins } : { auth: this.config.auth },
            );
        } else if (this.config.auth && (!url || url === '/' || url === '/login.html' || url === '/login')) {
            res.setHeader('Content-Type', 'text/html');
            res.send(this.readCached(`${__dirname}/../public/index.html`));
        } else if (url === '/manifest.json') {
            res.setHeader('Content-Type', 'application/json');
            res.send(this.readCached(`${__dirname}/../public/manifest.json`));
        } else if (url === '/favicon.ico') {
            res.setHeader('Content-Type', 'image/x-icon');
            res.send(this.readCached(`${__dirname}/../public/favicon.ico`));
        } else if (url?.includes('socket.io.js')) {
            res.setHeader('Content-Type', 'application/javascript');
            res.send(this.socketIoFile);
        } else {
            next();
        }
    };

    initWebServer(): void {
        this.config.port = parseInt(this.config.port as string, 10) || 0;

        if (this.config.port) {
            if (this.config.secure && !this.certificates) {
                return;
            }

            this.config.ttl = this.config.ttl || 3600;

            if (this.config.auth) {
                const AdapterStore = commonTools.session(session, this.config.ttl);
                // Authentication checked by server itself
                this.store = new AdapterStore({ adapter: this });
            }

            this.getPort(
                this.config.port,
                !this.config.bind || this.config.bind === '0.0.0.0' ? undefined : this.config.bind || undefined,
                async (port: number): Promise<void> => {
                    if (parseInt(port as unknown as string, 10) !== this.config.port) {
                        this.log.error(`port ${this.config.port} already in use`);
                        return this.terminate(EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
                    }

                    this.server.app = express();

                    // Detect user
                    this.server.app.use(this.detectUser);
                    // Deliver example and socket.io.js file
                    this.server.app.use(this.serveStaticFile);

                    try {
                        const webserver = new WebServer({
                            adapter: this,
                            secure: this.config.secure,
                            app: this.server.app,
                            // HTTP/2 with HTTP/1.1 fallback, only if secure. Instances created before this option
                            // existed have no value, and it is on by default, so only an explicit `false` switches it off
                            http2: this.config.http2 !== false,
                        });

                        // An HTTP/2 server is created with `allowHTTP1: true`, so it serves HTTP/1.1 clients
                        // through the same `request`/`upgrade` events - and a browser opens the WebSocket on a
                        // separate HTTP/1.1 connection anyway. @iobroker/ws-server and @iobroker/socket-classes
                        // still type their server as http/https only, hence the cast.
                        this.server.server = (await webserver.init()) as Server;

                        if (this.config.auth) {
                            this.server.app.use(cookieParser());
                            this.server.app.use(bodyParser.urlencoded({ extended: true }));
                            this.server.app.use(bodyParser.json());

                            // Activate OAuth2 server
                            this.oauth2Model = createOAuth2Server(this, {
                                app: this.server.app,
                                secure: this.config.secure,
                                accessLifetime: parseInt(this.config.ttl as string, 10) || 3600,
                                refreshLifetime: 60 * 60 * 24 * 7, // 1 week (Maybe adjustable?)
                                loginPage: '/login',
                            });
                        }
                    } catch (err) {
                        this.log.error(`Cannot create server: ${err}`);
                        this.terminate(EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
                        return;
                    }
                    if (!this.server.server) {
                        this.log.error(`Cannot create server`);
                        this.terminate(EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
                        return;
                    }

                    this.server.app.use((req: Request, res: Response): void => {
                        res.status(404);
                        res.send('Not found');
                    });

                    let serverListening = false;
                    this.server.server.on('error', e => {
                        if (e.toString().includes('EACCES') && port <= 1024) {
                            this.log.error(
                                `node.js process has no rights to start server on the port ${port}.\n` +
                                    'Do you know that on linux you need special permissions for ports under 1024?\n' +
                                    'You can call in shell following scrip to allow it for node.js: "iobroker fix"',
                            );
                        } else {
                            this.log.error(`Cannot start server on ${this.config.bind || '0.0.0.0'}:${port}: ${e}`);
                        }
                        if (!serverListening) {
                            this.terminate(EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
                        }
                    });

                    // Start the web server
                    this.server.server.listen(
                        this.config.port,
                        !this.config.bind || this.config.bind === '0.0.0.0' ? undefined : this.config.bind || undefined,
                        () => {
                            void this.setState('info.connection', true, true);
                            serverListening = true;
                        },
                    );

                    const settings: SocketSettings = {
                        ttl: this.config.ttl as number,
                        port: this.config.port,
                        secure: this.config.secure,
                        auth: this.config.auth,
                        crossDomain: true,
                        forceWebSockets: true, // this is irrelevant for ws
                        defaultUser: this.config.defaultUser,
                        language: this.config.language,
                        secret: this.secret,
                    };

                    this.server.io = new SocketWS(settings, this);
                    this.server.io.start(this.server.server, SocketIO, {
                        checkUser: this.checkUser,
                        store: this.store as Store,
                        secret: this.secret,
                    });
                },
            );
        } else {
            this.log.error('port missing');
            this.terminate(EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
        }
    }

    async main(): Promise<void> {
        // On the slave of a redundant pair everything is loaded, but the server starts when its host is the master
        await (this as { redundancy?: { whenActive?: () => Promise<void> } }).redundancy?.whenActive?.();

        if (this.config.auth) {
            const { origins, invalid } = parseLoginOrigins(this.config.loginOrigins);
            this.loginOrigins = origins;
            if (invalid.length) {
                this.log.warn(
                    `Allowed addresses for the login: ${invalid.join(', ')} ignored. An address looks like https://visu.example.com`,
                );
            }

            const systemConfig = await this.getForeignObjectAsync('system.config');
            // Generate secret for session manager
            if (systemConfig) {
                if (!systemConfig.native?.secret) {
                    systemConfig.native = systemConfig.native || {};
                    await new Promise<void>(resolve =>
                        randomBytes(24, (err: Error | null, buf: Buffer): void => {
                            if (err) {
                                this.log.error(`Cannot generate secret: ${err.message}`);
                                resolve();
                                return;
                            }
                            this.secret = buf.toString('hex');
                            void this.extendForeignObject('system.config', { native: { secret: this.secret } })
                                .catch(e => this.log.error(`Cannot save secret to system.config: ${e}`))
                                .then(() => resolve());
                        }),
                    );
                } else {
                    this.secret = systemConfig.native.secret;
                }
            } else {
                this.log.error('Cannot find object system.config');
            }
        }

        if (this.config.secure) {
            // Load certificates
            await new Promise<void>(resolve =>
                this.getCertificates(
                    undefined,
                    undefined,
                    undefined,
                    (_err: Error | null | undefined, certificates: ioBroker.Certificates | undefined): void => {
                        this.certificates = certificates;
                        resolve();
                    },
                ),
            );
        }

        this.initWebServer();
    }
}

if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<AdapterOptions> | undefined) => new WsAdapter(options);
} else {
    // otherwise start the instance directly
    (() => new WsAdapter())();
}

/* jshint -W097 */
/* jshint strict: false */
/* jslint node: true */
const assert = require('node:assert');
const setup = require('@iobroker/legacy-testing');

let objects = null;
let states = null;
let onStateChanged = null;

const adapterShortName = setup.adapterName.substring(setup.adapterName.indexOf('.') + 1);
const runningMode = require('../io-package.json').common.mode;
const { readFileSync } = require('node:fs');

const PORT = require('../io-package.json').native.port;
/** js-controller creates the user admin with this password */
const ADMIN_PASSWORD = 'iobroker';
const EXAMPLE_PAGE = readFileSync(`${__dirname}/../example/index.html`, 'utf8');
const LOGIN_PAGE = readFileSync(`${__dirname}/../public/index.html`, 'utf8');

/** Wait until the adapter answers on its port */
async function waitForServer() {
    for (let i = 0; i < 30; i++) {
        try {
            await fetch(`http://127.0.0.1:${PORT}/auth`);
            return;
        } catch {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }
    throw new Error(`Nothing answers on port ${PORT}`);
}

/**
 * Connect a WebSocket with user and password in the URL, as a client of `@iobroker/ws` can do
 *
 * @returns 'ready' if the server accepted the login, 'refused' if it asks to authenticate again
 */
function socketLogin(user, pass) {
    return new Promise((resolve, reject) => {
        const query = new URLSearchParams({ sid: Date.now().toString(), user, pass });
        const ws = new WebSocket(`ws://127.0.0.1:${PORT}/?${query}`);
        const timer = setTimeout(() => {
            ws.close();
            reject(new Error('No answer of the server'));
        }, 5000);
        const done = result => {
            clearTimeout(timer);
            ws.close();
            resolve(result);
        };
        ws.onmessage = event => {
            const text = String(event.data);
            if (text.includes('___ready___')) {
                done('ready');
            } else if (text.includes('reauthenticate')) {
                done('refused');
            }
        };
        ws.onerror = () => {
            clearTimeout(timer);
            reject(new Error('WebSocket error'));
        };
    });
}

/** The start page, requested with user and password in the URL */
async function getPage(user, pass) {
    const res = await fetch(`http://127.0.0.1:${PORT}/?${new URLSearchParams({ user, pass })}`);
    return res.text();
}

function checkConnectionOfAdapter(cb, counter) {
    counter = counter || 0;
    console.log(`Try check #${counter}`);
    if (counter > 30) {
        return cb && cb('Cannot check connection');
    }

    states.getState(`system.adapter.${adapterShortName}.0.alive`, (err, state) => {
        err && console.error(err);
        if (state && state.val) {
            cb && cb();
        } else {
            setTimeout(() => checkConnectionOfAdapter(cb, counter + 1), 1000);
        }
    });
}

describe(`Test ${adapterShortName} adapter`, function () {
    before(`Test ${adapterShortName} adapter: Start js-controller`, function (_done) {
        this.timeout(600000); // because of the first installation from npm

        setup.setupController(async () => {
            const config = await setup.getAdapterConfig();
            // enable adapter
            config.common.enabled = true;
            config.common.loglevel = 'debug';

            //config.native.dbtype   = 'sqlite';
            config.native.auth = true;
            config.native.loginOrigins = ['https://Visu.example.com/page', 'visu.example.com'];

            await setup.setAdapterConfig(config.common, config.native);

            setup.startController(
                true,
                (id, obj) => {},
                (id, state) => onStateChanged && onStateChanged(id, state),
                (_objects, _states) => {
                    objects = _objects;
                    states = _states;
                    _done();
                },
            );
        });
    });

    it(`Test ${adapterShortName} instance object: it must exists`, function (done) {
        objects.getObject(`system.adapter.${adapterShortName}.0`, (err, obj) => {
            assert.strictEqual(err, null);
            assert.strictEqual(typeof obj, 'object');
            assert.notStrictEqual(obj, null);
            done();
        });
    });

    it(`Test ${adapterShortName} adapter: Check if adapter started`, function (done) {
        this.timeout(60000);
        checkConnectionOfAdapter(res => {
            if (res) {
                console.log(res);
            }
            if (runningMode === 'daemon') {
                assert.notStrictEqual(res, 'Cannot check connection');
            } else {
                // ??
            }
            done();
        });
    });
    /**/

    it(`Test ${adapterShortName} adapter: socket login with user and password`, async function () {
        this.timeout(20000);
        await waitForServer();
        assert.strictEqual(await socketLogin('admin', ADMIN_PASSWORD), 'ready');
        assert.strictEqual(await socketLogin('admin', 'wrong'), 'refused');
    });

    it(`Test ${adapterShortName} adapter: page with user and password`, async function () {
        this.timeout(10000);
        assert.strictEqual(await getPage('admin', ADMIN_PASSWORD), EXAMPLE_PAGE);
        assert.strictEqual(await getPage('admin', 'wrong'), LOGIN_PAGE);
    });

    it(`Test ${adapterShortName} adapter: no login with the password alone if the user has two-factor authentication`, async function () {
        this.timeout(20000);
        const obj = await objects.getObjectAsync('system.user.admin');
        const original = JSON.parse(JSON.stringify(obj));
        obj.common.externalAuthentication = { ...obj.common.externalAuthentication, totp: { secret: 'test' } };
        await objects.setObjectAsync(obj._id, obj);
        try {
            assert.strictEqual(await socketLogin('admin', ADMIN_PASSWORD), 'refused');
            assert.strictEqual(await getPage('admin', ADMIN_PASSWORD), LOGIN_PAGE);
        } finally {
            await objects.setObjectAsync(original._id, original);
        }
        // the right password is no failed attempt, so the login works again without the second factor
        assert.strictEqual(await socketLogin('admin', ADMIN_PASSWORD), 'ready');
    });

    it(`Test ${adapterShortName} adapter: tells the login page the allowed addresses`, async function () {
        this.timeout(20000);
        await waitForServer();
        const res = await fetch(`http://127.0.0.1:${PORT}/auth`);
        assert.deepStrictEqual(await res.json(), { auth: true, loginOrigins: ['https://visu.example.com'] });
    });

    /*
    PUT YOUR OWN TESTS HERE USING
    it('Testname', function ( done) {
        ...
    });

    You can also use "sendTo" method to send messages to the started adapter
*/

    after(`Test ${adapterShortName} adapter: Stop js-controller`, function (done) {
        this.timeout(10000);

        setup.stopController(normalTerminated => {
            console.log(`Adapter normal terminated: ${normalTerminated}`);
            done();
        });
    });
});

# Older changes
## 5.1.4 (2026-11-15)
* (@GermanBluefox) Removed the `process.exit()` fallback: `terminate()` always exists with js-controller 6, and `process.exit()` would end the whole host process in compact mode
* (@GermanBluefox) Added the license section to the README
* (@GermanBluefox) Removed news entries of versions that were not published to npm (#201)

## 5.1.3 (2026-10-14)
* (@GermanBluefox) Updated packages

## 5.1.2 (2026-10-04)
* (@GermanBluefox) The copy of the browser client under `build/lib/socket.io.js` is refreshed by the build instead of staying behind. It had stopped at the version of April and still carried the query string of the page into the WebSocket address without encoding it again, so a page whose address contains an encoded `#` - a colour of a chart, for example - produced an address with a fragment, which a browser refuses to open a WebSocket to. Only web 8.x reads this copy; web 9.x takes the client from `@iobroker/ws-server-library` and was never affected

## 5.1.1 (2026-09-24)
* (@GermanBluefox) Added the HTTP/2 option (enabled by default, with HTTP/1.1 fallback, only used with HTTPS)
* (@GermanBluefox) Updated packages

## 5.0.2 (2026-08-31)
* (@GermanBluefox) Updated packages

## 5.0.1 (2026-08-28)
* (@GermanBluefox) Updated packages

## 5.0.0 (2026-06-20)
* (@GermanBluefox) Updated packages
* (@GermanBluefox) Migrated to TypeScript 6.0
* (@GermanBluefox) Used a common server library for WebSockets

## 4.1.0 (2026-04-13)
* (@GermanBluefox) Updated packages
* (@GermanBluefox) Fixed possible bugs

## 4.0.0 (2026-02-17)
* (@GermanBluefox) Updated packages
* (@GermanBluefox) Removed support for node.js 18

## 3.0.19 (2025-03-04)
* (@GermanBluefox) Removed the frequent debug output

## 3.0.18 (2025-03-03)
* (@GermanBluefox) Corrected the problem with the user rights

[Older changelogs can be found there](CHANGELOG_OLD.md)## License
The MIT License (MIT)

Copyright (c) 2014-2026 @GermanBluefox <dogafox@gmail.com>

## 3.0.17 (2025-02-28)
* (@GermanBluefox) Added OAuth2 authentication

## 3.0.5 (2025-02-11)
* (@GermanBluefox) Corrected address detection
* (@GermanBluefox) Corrected language settings

## 3.0.4 (2025-02-11)
* (@GermanBluefox) Adapter was rewritten in TypeScript

## 2.7.0 (2024-11-17)
* (@GermanBluefox) Update ws-server library

## 2.6.2 (2024-06-26)
* (@GermanBluefox) Corrected call of getObjectView with null parameter

## 2.6.1 (2024-04-22)
* (foxriver76) fixed require of webserver

## 2.6.0 (2024-04-21)
* (foxriver76) use `@iobroker/webserver`

## 2.5.11 (2024-02-22)
* (@GermanBluefox) Some packages were updated

## 2.5.10 (2023-12-17)
* (foxriver76) updated ws-server to increase the file limit to 500 MB

## 2.5.9 (2023-12-14)
* (joltcoke) Corrected the crash if authentication is enabled

## 2.5.8 (2023-10-11)
* (@GermanBluefox) Corrected adapter termination if the alias has no target

## 2.5.7 (2023-10-07)
* (foxriver76) upgraded socket-classes to fix vis problems

## 2.5.6 (2023-09-28)
* (@GermanBluefox) upgraded socket-classes to correct the error by unsubscribing on client disconnect

## 2.5.5 (2023-09-14)
* (foxriver76) upgraded socket-classes to fix crash cases

## 2.5.4 (2023-09-05)
* (mcm1957) added missing node16 requirement

## 2.5.3 (2023-08-01)
* (@GermanBluefox) Added the subscribing on the specific instance messages

## 2.4.0 (2023-07-07)
* (@GermanBluefox) extended the getObjects function with the possibility to read the list of IDs

## 2.3.6 (2023-03-03)
* (@GermanBluefox) Allowed deletion of fullcalendar objects

## 2.3.5 (2023-01-29)
* (@GermanBluefox) added `publishFileAll` method (for future use)

## 2.3.4 (2022-12-27)
* (@GermanBluefox) corrected connection string

## 2.3.3 (2022-12-22)
* (@GermanBluefox) used new socket-classes

## 2.3.1 (2022-11-27)
* (@GermanBluefox) Added `fileChange` event

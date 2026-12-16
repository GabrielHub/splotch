# Security

Only the latest commit on `main` is supported. That is what the production server runs.

## Reporting a vulnerability

Please do not open a public issue. Use [private vulnerability reporting](https://github.com/GabrielHub/splotch/security/advisories/new) so the report stays confidential until a fix is deployed.

Include what you found, how to reproduce it and what an attacker could do with it. Areas of particular interest are the room server (`server/rooms.ts`, the `/play` WebSocket and its message protocol) and the local Windows controller helper (`server/xinput.ts`).

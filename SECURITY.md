# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.3.x   | Current |
| < 0.3   | Not supported |

## Reporting a Vulnerability

Report security vulnerabilities via [GitHub Security Advisories](https://github.com/Dostam-07/To-Figma-Extension/security/advisories/new).

Do not open public issues for security vulnerabilities.

## Security Model

### Data Boundaries
- **No external services**: The extension and plugin make no network requests to external services by default
- **User-mediated clipboard**: Captures are copied to the system clipboard by explicit user action, then pasted into the Figma plugin
- **Local bridge (opt-in)**: Optional loopback server (`127.0.0.1:4179`) for automated URL capture. Uses short-lived session tokens. No external network exposure.

### Permissions
- **Chrome/Edge Extension**: `activeTab`, `scripting`, `storage`, `alarms` — narrow, user-initiated access only
- **Figma Plugin**: `documentAccess: dynamic-page`, `networkAccess: { allowedDomains: ["none"], devAllowedDomains: ["http://localhost:4179","http://localhost:4180"] }`

### What Captures Can Include
- Visible and offscreen DOM text, accessibility names, image pixels
- Form values are excluded by selector, but visible labels can be captured
- Explicit graphical capture can use the active tab's composited pixels. The worker checks the active capture session and tab, crops locally, discards the original screenshot, and masks intersecting private fields it can inspect. A visible cross-origin map embed is an opaque image that can include labels or other information inside the map.
- Never import sensitive content into unauthorized Figma files

### Threat Model
| Threat | Mitigation |
|--------|------------|
| Malicious website extracting data | Extension only runs on user click (`activeTab`); no background content scripts |
| Clipboard sniffing | User explicitly clicks "Copy to Figma"; payload is versioned JSON envelope |
| Bridge token theft | Short-lived tokens (15s default lease), loopback-only, user must manually pair |
| Figma plugin data exfiltration | `networkAccess.allowedDomains: ["none"]` — no outbound network in production |
| Large payload DoS | Configurable clipboard budget (24 MiB default), bundle file fallback, complexity guards |

## Safe Usage

- Only capture content you're authorized to reproduce
- Review plugin warnings for omitted/failed content before reusing designs
- Use the local bridge only on trusted networks (loopback only)
- Keep tokens private — clipboard history may sync across devices

## Dependency Security

- `npm audit` runs in CI
- Dependencies pinned in `package-lock.json`
- Zod schema validates all clipboard input before Figma node creation

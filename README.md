# 4F Custom Tuning

A public tuning homepage with a private, browser-based portal for Windows and Mac. This repository contains public application code. Keep vehicle files, credentials, and exported data out of GitHub.

## Railway setup

1. Connect this repository to a Railway service with source branch `main`, automatic deployments enabled, and the repository root as build context. Railway uses the Dockerfile and railway.json.
2. Attach one persistent volume at `/data`. Railway supplies RAILWAY_VOLUME_MOUNT_PATH automatically. Use one replica.
3. In service variables, create `INBOX_PASSWORD` with a nonempty password. A long, unique random password is recommended. Ten failed attempts within one minute temporarily pause sign-ins for the whole service, including valid credentials. Keep it in the password manager. If the password or writable volume is missing, the server starts in locked setup mode. Check deployment logs for SETUP REQUIRED, correct each listed setting, and redeploy.
4. Deploy staged changes. Enable a Railway HTTPS domain under Networking. Select Portal at the homepage and sign in using the saved password. The /health endpoint indicates process liveness and returns either ok or setup required. Check /ready for configuration readiness (HTTP 200 ready, HTTP 503 locked). A successful deployment alone does not establish inbox readiness. All data routes require authentication.
5. Upload a disposable test CSV from Windows and verify retrieval on the Mac before moving vehicle files. Keep independent backups. The inbox has no automatic deletion or overwrite. The password-only session expires after 12 hours or a service restart. Sign out on shared devices. Use trusted devices and HTTPS only.

## Workflow
 
The Dashboard shows saved uploads and the last explicitly confirmed installation. Latest refers to server upload time. My Truck stores hardware and alert limits. Tunes links revisions to uploaded drives. Drive Logs handles uploads and chart overlays. AI Advisor summarizes a selected log and optional reference (6 MiB each), checks scanner coverage and prepares a prompt for the connected ChatGPT plugin. Quick answers use rules. On-device AI appears only when a compatible browser model is already available. Tools contains table analysis, matched comparisons and calculators. No external model is called automatically.

Save VCM Scanner logs and export CSV with names, units and timestamps. Upload uniquely named files (up to 64 MiB each). Pick Load Stock, Load 5% file or Load 8% file on the Mac. Identical channel names and units are required for overlay. Check gear, load, pedal, speed and conditions before drawing conclusions. RPM sweep time is not a horsepower estimate. Example data is synthetic.

Supported numeric HPL layouts (0x0960 SS, one or six channels) have a preview. Export other logs to CSV in VCM Scanner. HPT supports file identification and download. Use VCM Editor for native tables and paste matching numeric blocks into Table changes. The app cannot write to a vehicle or certify a calibration.

## Tests

Run `npm ci --ignore-scripts` and `npm test` on Node 24. Tests use a temporary directory and synthetic CSV. No vehicle files or account credentials required.

The HTML embeds [Papa Parse 5.7.2](https://github.com/mholt/PapaParse/tree/5.7.2) under its included MIT license.

## Analysis and assistant access

Run Node 24 and install dependencies using `npm ci --ignore-scripts`. Run `npm test` for the complete suite. The Dockerfile builds from repository root. Only the server, analysis logic, guide and UI ship in the container. The inbox, Garage records, OAuth clients and grants persist on the same Railway volume. Keep it private and back it up. Garage stores an immutable journal of entries and displays the most recent 100 snapshots. Record a previous filename to track lineage. Rollback means retrieving a previously verified file from the inbox and reviewing it in VCM Editor. No automatic writes.

- Driving logs plots original channels and modeled shaft hp if compatible torque and RPM exist.
- Tools compares paired RPM and pedal bins, calculates tracking error and pulse duration in crank degrees, and exports a JSON report. Review [methods and limitations](docs/analysis.md). No built-in thermal threshold is assumed.
- My Truck holds vehicle details, alerts and the embedded field guide.
- Table changes renders an isometric difference plot for blocks up to 120 by 120. Export includes all changed cells as evidence for review, not a calibration.

For supported ChatGPT custom MCP connections choose OAuth and use https://custom-tuner.up.railway.app/mcp . Enter the app login only on the Railway origin. Authorize only your own ChatGPT connection. This single-user server accepts ChatGPT callbacks only. The OAuth issuer and consent origin are tied to this deployment. Access tokens expire after one hour and rotating refresh tokens after 30 days without use. Revoke all grants in Garage before changing owners or after losing a device. A password change by itself does not invalidate existing grants.

Read-only MCP tools: list_logs, list_tunes, get_vehicle_profile, get_history, analyze_log, compare_logs. Metadata lists show up to 200 newest matching files. Analyze supported HPL, CSV or TSV up to 6 MiB, 125000 lines and 4 million fields. Use the browser for larger inputs, shorten logs if necessary. No third-party tuning model or background upload runs in the service.

## Provenance

The JavaScript implementation uses Papa Parse and the Model Context Protocol SDK. See package-lock.json. The field guide lists diagnostic references. Research included akudlacek/cummins_tuning_calc, allantaylor8907/tuneassist, odinnmar/diesel-ecu-workbench, wexcomm/hp-tuners-ai-agent, sakudog/hptuners-antigravity-plugin and johnsontuning/CSV_Log_Viewer_Public_Releases. Their platform-specific calibration values, native-file support claims and software are not embedded in this service.

# Custom Tuner · Cummins Run Notebook

A private, browser-based inbox for Windows and Mac. This repository contains public application code. Keep vehicle files, credentials, and exported data out of GitHub.

## Railway setup

1. Connect this repository to a Railway service with source branch `main`, automatic deployments enabled, and the repository root as build context. Railway uses the Dockerfile and railway.json.
2. Attach one persistent volume at `/data`. Railway supplies RAILWAY_VOLUME_MOUNT_PATH automatically. Use one replica.
3. In service variables, create `INBOX_PASSWORD` with a nonempty password. A long, unique random password is recommended. Ten failed attempts within one minute temporarily pause sign-ins for the whole service, including valid credentials. Keep it in the password manager. If the password or writable volume is missing, the server starts in locked setup mode. Check deployment logs for SETUP REQUIRED, correct each listed setting, and redeploy.
4. Deploy staged changes. Enable a Railway HTTPS domain under Networking. Visit the URL and sign in as `truck` using the saved password. The /health endpoint indicates process liveness and returns either ok or setup required. Check /ready for configuration readiness (HTTP 200 ready, HTTP 503 locked). A successful deployment alone does not establish inbox readiness. All data routes require authentication.
5. Upload a disposable test CSV from Windows and verify retrieval on the Mac before moving vehicle files. Keep independent backups. The inbox has no automatic deletion or overwrite. HTTP Basic credentials may remain cached until you close the browser. Use trusted devices and HTTPS only.

## Workflow

Save VCM Scanner logs and export CSV with names, units and timestamps. Upload uniquely named files (up to 64 MiB each). Pick Load Stock, Load 5% file or Load 8% file on the Mac. Identical channel names and units are required for overlay. Check gear, load, pedal, speed and conditions before drawing conclusions. RPM sweep time is not a horsepower estimate. Example data is synthetic.

HPL files are for storage and download. HPT supports file identification and download. Use VCM Editor for native tables and paste matching numeric blocks into Table changes. The app cannot write to a vehicle or certify a calibration.

## Tests

Run `node --test smoke.test.mjs` on Node 24. Tests use a temporary directory and synthetic CSV. No vehicle files or account credentials required.

The HTML embeds [Papa Parse 5.5.3](https://github.com/mholt/PapaParse/tree/5.5.3) under its included MIT license.
